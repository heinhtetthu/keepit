"""One person in several workspaces: list, switch, create, and accept invitations.

See app/services/identity.py for how rows of one person are tied together.
"""
from datetime import datetime, timezone
from hashlib import sha256

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_personal_session
from app.api.v1.auth import _check_origin, _set_refresh_cookie
from app.core.client_ip import client_ip
from app.core.exceptions import NotFoundException, UnauthorizedException, ValidationException
from app.core.security import hash_password, verify_password
from app.db.session import get_db
from app.models.credentials import PasswordResetToken
from app.models.user import User
from app.models.workspace import Workspace
from app.schemas.auth import TokenResponse
from app.services import auth as auth_service
from app.services import identity
from app.services.audit import log_audit
from app.services.throttle import limit

router = APIRouter(prefix="/auth", tags=["auth"])
DB = Depends(get_db, scope="function")


def _tokens(request: Request, response: Response, tokens: dict) -> dict:
    _set_refresh_cookie(response, tokens["refresh_token"])
    if request.headers.get("x-renewly-client") == "browser":
        tokens.pop("refresh_token", None)
    return tokens


# ------------------------------------------------------------------ my workspaces
@router.get("/workspaces")
async def my_workspaces(db: AsyncSession = DB, user=Depends(get_current_user)):
    """Every workspace this person belongs to; ``current`` marks the one in use."""
    return await identity.memberships(db, user)


class SwitchIn(BaseModel):
    workspace_id: int


@router.post("/switch-workspace", response_model=TokenResponse, response_model_exclude_none=True)
async def switch_workspace(data: SwitchIn, request: Request, response: Response, db: AsyncSession = DB, user=Depends(require_personal_session)):
    """Sign into another of this person's workspaces (a new session there)."""
    _check_origin(request)
    target = await identity.row_in_workspace(db, user, data.workspace_id)
    if target is None:
        raise NotFoundException("You are not a member of that workspace")
    if request.state.session_method == "password" and not target.mfa_secret and await identity.admin_mfa_required(db, target):
        from app.core.exceptions import ForbiddenException
        raise ForbiddenException("That workspace asks its admins for an authenticator app. Set one up in Settings > Password & security first.")
    return _tokens(request, response, await auth_service.start_session(db, target, "switch workspace", proof=request.state.session_method))


class NewWorkspaceIn(BaseModel):
    company_name: str = Field(min_length=2, max_length=120)


@router.post("/workspaces", response_model=TokenResponse, response_model_exclude_none=True, status_code=201)
async def create_my_workspace(data: NewWorkspaceIn, request: Request, response: Response, db: AsyncSession = DB,
                              user=Depends(require_personal_session)):
    """Create another Free workspace with the signed-in person as its admin, and switch to it."""
    _check_origin(request)
    if user.is_platform_admin or user.support_for_id:
        from app.core.exceptions import ForbiddenException
        raise ForbiddenException("Keepit platform admins cannot have their own workspaces. Sign up with a different email to use Keepit as a customer.")
    from app.services.signup import create_workspace
    async with identity.system_scope(db):
        await limit(db, f"workspace-create:{user.email.lower()}", maximum=3, seconds=86400)
    new = await create_workspace(db, data.company_name.strip(), email=user.email.lower(), name=user.name,
                                 hashed_password=user.hashed_password, username=user.username,
                                 details=f"Workspace created by {user.email}", copy_from=user)
    return _tokens(request, response, await auth_service.start_session(db, new, "new workspace", proof=request.state.session_method))


# ------------------------------------------------------------------ invitations
async def _invite(db: AsyncSession, raw: str, *, lock: bool = False) -> tuple[PasswordResetToken, User]:
    q = select(PasswordResetToken).where(PasswordResetToken.token_hash == sha256(raw.encode()).hexdigest(),
                                         PasswordResetToken.purpose == "invite")
    row = (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()
    user = await db.get(User, row.user_id) if row else None
    if (row is None or row.used_at or row.expires_at < datetime.now(timezone.utc) or user is None
            or not user.invitation_pending or not user.is_active):
        raise ValidationException("This invitation link is invalid or has expired. Ask your admin to send it again.")
    return row, user


async def _existing_rows(db: AsyncSession, invited: User) -> list[User]:
    """The person's accepted, active rows in other workspaces (their own Keepit account)."""
    return [r for r in await identity.rows_for_email(db, invited.email)
            if r.id != invited.id and r.is_active and not r.invitation_pending and r.support_for_id is None]


@router.get("/invitations/{token}")
async def invitation(token: str, db: AsyncSession = DB):
    """What the accept page shows: which workspace, and whether they already have an account."""
    _, user = await _invite(db, token)
    ws = await db.get(Workspace, user.workspace_id)
    existing = await _existing_rows(db, user)
    return {"email": user.email, "name": user.name, "workspace_name": ws.name if ws else "",
            "existing_account": bool(existing), "mfa": any(r.mfa_secret for r in existing)}


class AcceptIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    password: str = Field(min_length=1, max_length=255)
    otp: str | None = Field(default=None, max_length=128)


@router.post("/invitations/accept", response_model=TokenResponse, response_model_exclude_none=True)
async def accept_invitation(data: AcceptIn, request: Request, response: Response, db: AsyncSession = DB):
    """Accept: new people choose a password; people who already use Keepit confirm
    theirs (and their authenticator), and keep it. Signs them into the workspace."""
    _check_origin(request)
    await limit(db, f"invite-accept-ip:{client_ip(request)}", maximum=30)
    row, user = await _invite(db, data.token, lock=True)
    # A platform admin's own invitation (to the staff workspace) is the one exception.
    if not user.is_platform_admin and await identity.is_staff_email(db, user.email):
        from app.core.exceptions import ConflictException
        raise ConflictException(identity.STAFF_EMAIL_MESSAGE)
    existing = await _existing_rows(db, user)
    if existing:
        mine, tried = None, set()
        for r in sorted(existing, key=lambda r: not r.mfa_secret):  # the one with an authenticator decides
            if r.hashed_password not in tried:
                tried.add(r.hashed_password)
                if verify_password(data.password, r.hashed_password):
                    mine = r
                    break
        if mine is None:
            raise UnauthorizedException("That is not your Keepit password. Use the password you already sign in with.")
        if mine.mfa_secret:
            from app.services.mfa import verify_limited
            await verify_limited(db, mine, data.otp)
            await identity.sync_identity(db, mine, old_hash=mine.hashed_password)
        for field in identity._SHARED:
            setattr(user, field, getattr(mine, field))
        user.must_change_password = mine.must_change_password
    else:
        if len(data.password) < 10:
            raise ValidationException("Choose a password of at least 10 characters.")
        user.hashed_password = hash_password(data.password)
        user.must_change_password = False
    user.invitation_pending = False
    row.used_at = datetime.now(timezone.utc)
    from app.db.session import use_workspace
    await use_workspace(db, user.workspace_id)
    await log_audit(db, "user.invite_accept", "user", user.id, user.email, user_id=user.id, details="Invitation accepted")
    return _tokens(request, response, await auth_service.start_session(db, user, "invitation"))
