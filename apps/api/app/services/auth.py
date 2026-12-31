from datetime import datetime, timezone, timedelta
from hashlib import sha256
from hmac import compare_digest
from secrets import token_urlsafe

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import ForbiddenException, UnauthorizedException
from app.core.security import verify_password, create_access_token, create_refresh_token, decode_token
from app.core.security import hash_password
from app.models.user import User, Role
from app.models.session import AuthSession
from app.core.config import get_settings
from app.schemas.auth import LoginRequest
from app.services.audit import log_audit

_DUMMY_HASH = hash_password('not-a-real-user-password')


async def _candidates(db: AsyncSession, identifier: str) -> list[User]:
    """Accepted user rows with this email (case-insensitive), most recently used
    first. One person may have a row in several workspaces; usernames are unique
    only within one, so they are not accepted here."""
    ident = identifier.strip().lower()
    if "@" not in ident:
        return []
    result = await db.execute(
        select(User).where(func.lower(User.email) == ident, User.invitation_pending.is_(False),
                           User.support_for_id.is_(None))
        .order_by(User.last_login.desc().nulls_last(), User.id)
        .with_for_update().options(selectinload(User.roles).selectinload(Role.permissions))
    )
    return list(result.scalars())


async def authenticate_user(db: AsyncSession, data: LoginRequest) -> User:
    rows = await _candidates(db, data.identifier)
    if data.workspace_id is not None:
        rows = [r for r in rows if r.workspace_id == data.workspace_id]
    # Prefer active rows; check each distinct password hash once (normally there is one).
    rows.sort(key=lambda r: not r.is_active)
    user, tried = None, set()
    for row in rows:
        if row.hashed_password in tried:
            continue
        tried.add(row.hashed_password)
        if verify_password(data.password, row.hashed_password):
            user = row
            break
    if not rows:
        verify_password(data.password, _DUMMY_HASH)  # same timing as a wrong password
    if not user:
        raise UnauthorizedException("Invalid email or password")
    if not user.is_active:
        raise ForbiddenException("User account is deactivated")
    if user.mfa_secret:
        from app.services.mfa import verify_limited
        await verify_limited(db, user, data.otp)
        # A used recovery code or time step is used up on the person's other rows too.
        from app.services.identity import sync_identity
        await sync_identity(db, user, old_hash=user.hashed_password)
    else:
        from app.services.identity import admin_mfa_required
        # The same person's workspaces can differ: open one that lets them in without an authenticator.
        mine = [user, *(r for r in rows if r is not user and r.is_active and not r.mfa_secret and r.hashed_password == user.hashed_password)]
        for user in mine:
            if not await admin_mfa_required(db, user):
                break
        else:
            raise ForbiddenException("This workspace asks its admins for an authenticator app, and yours is not set up yet. Contact Keepit support to get in.")
    return user


async def login(db: AsyncSession, data: LoginRequest) -> dict:
    user = await authenticate_user(db, data)
    return await start_session(db, user, "password")


async def start_session(db: AsyncSession, user: User, method: str = "password", lifetime: timedelta | None = None,
                        *, proof: str = "password") -> dict:
    """Issue a new refresh session + token pair. ``method`` is the wording for the activity log;
    ``proof`` is kept on the session: password or passkey (the person's own), sso (their company's
    Microsoft tenant vouched for them) or support (a Keepit support visit)."""
    # From here on the request works inside the user's workspace (set first: switching
    # workspace signs into a row the current scope cannot write).
    from app.db.session import set_rls_context
    await set_rls_context(db, user)
    user.last_login = datetime.now(timezone.utc)
    await db.flush()
    await log_audit(db, "login", "auth", user.id, user.email, user_id=user.id, details=f"User logged in ({method})")
    session = AuthSession(
        id=token_urlsafe(32), user_id=user.id, version=user.session_version, method=proof,
        expires_at=datetime.now(timezone.utc) + (lifetime or timedelta(days=get_settings().REFRESH_TOKEN_EXPIRE_DAYS)),
    )
    tokens = _session_tokens(user, session)
    db.add(session)
    await db.flush()
    return tokens


def _session_tokens(user: User, session: AuthSession, rotate: bool = True) -> dict:
    if rotate:
        session.previous_refresh_hash = session.refresh_hash
        session.refresh_nonce = token_urlsafe(32)
        session.refresh_issued_at = datetime.now(timezone.utc)
    refresh = create_refresh_token(user.id, {
        "sid": session.id, "jti": session.refresh_nonce, "exp": session.expires_at,
        "iat": session.refresh_issued_at.timestamp(),
    })
    session.refresh_hash = sha256(refresh.encode()).hexdigest()
    return {
        "access_token": create_access_token(user.id, {"sid": session.id}),
        "refresh_token": refresh,
        "token_type": "bearer",
    }


async def refresh_access_token(db: AsyncSession, refresh_token: str) -> dict:
    payload = decode_token(refresh_token)
    if not payload or payload.get("type") != "refresh":
        raise UnauthorizedException("Invalid refresh token")
    try:
        user_id = int(payload["sub"])
        session_id = str(payload["sid"])
    except (KeyError, ValueError, TypeError):
        raise UnauthorizedException("Invalid refresh token")
    # Use the same user -> session lock order as password changes/logout.
    result = await db.execute(
        select(User).where(User.id == user_id).with_for_update()
        .options(selectinload(User.roles).selectinload(Role.permissions))
    )
    user = result.scalar_one_or_none()
    if not user or not user.is_active:
        raise UnauthorizedException("Invalid refresh token")
    from app.db.session import set_rls_context
    await set_rls_context(db, user)
    session = (await db.execute(select(AuthSession).where(
        AuthSession.id == session_id, AuthSession.user_id == user_id,
    ).with_for_update())).scalar_one_or_none()
    if (not session or session.revoked_at or session.expires_at <= datetime.now(timezone.utc)
            or session.version != user.session_version):
        raise UnauthorizedException("Session expired or revoked")
    digest = sha256(refresh_token.encode()).hexdigest()
    # Return the same current credential during a short recovery window. A
    # browser may navigate after the server rotates but before it receives the
    # response. Never extend either this window or the absolute session expiry.
    recovering = bool(session.previous_refresh_hash and session.refresh_issued_at
                      and datetime.now(timezone.utc) < session.refresh_issued_at + timedelta(seconds=5))
    current = compare_digest(session.refresh_hash, digest)
    previous = compare_digest(session.previous_refresh_hash or "", digest)
    if not current and not (previous and recovering):
        session.revoked_at = datetime.now(timezone.utc)
        # Persist reuse detection even though the request returns 401.
        await db.commit()
        raise UnauthorizedException("Refresh token reuse detected; sign in again")
    tokens = _session_tokens(user, session, rotate=not recovering)
    await db.flush()
    return tokens
