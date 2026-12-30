from fastapi import Depends, Request
from datetime import datetime, timezone
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import UnauthorizedException, ForbiddenException, NotFoundException
from app.core.security import decode_token
from app.db.session import get_db, set_rls_context
from app.models.user import User
from app.models.session import AuthSession
from app.services.user import get_user
from app.services.actor import current_actor

security = HTTPBearer(auto_error=False)
API_TOKEN_PREFIX = "rnw_"


async def _api_token_user(request: Request, token: str, db: AsyncSession) -> User:
    """Long-lived service tokens (MCP server, integrations). Acts as the owning user."""
    from hashlib import sha256
    from sqlalchemy import select
    from app.models.credentials import ApiToken
    row = (await db.execute(select(ApiToken).where(ApiToken.token_hash == sha256(token.encode()).hexdigest()))).scalar_one_or_none()
    if row is None or row.revoked_at is not None:
        raise UnauthorizedException("Invalid API token")
    try:
        user = await get_user(db, row.user_id)
    except NotFoundException:
        raise UnauthorizedException("Invalid API token")
    if not user.is_active:
        raise ForbiddenException("User account is deactivated")
    from app.services.plans import ensure_feature
    await ensure_feature(db, user.workspace_id, "api_tokens")
    now = datetime.now(timezone.utc)
    if row.last_used_at is None or (now - row.last_used_at).total_seconds() > 300:
        row.last_used_at = now
    if user.support_for_id is not None:
        raise UnauthorizedException("Invalid API token")
    request.state.session_id = None
    request.state.session_method = None
    request.state.api_token_id = row.id
    current_actor.set(user.id)
    await set_rls_context(db, user)
    await _ensure_workspace_open(request, db, user)
    return user


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    db: AsyncSession = Depends(get_db, scope="function"),
) -> User:
    token = None
    if credentials:
        token = credentials.credentials
    else:
        auth_header = request.headers.get("authorization", "")
        if auth_header.startswith("Bearer "):
            token = auth_header[7:]
    if not token:
        raise UnauthorizedException("Authentication required")
    if token.startswith(API_TOKEN_PREFIX):
        return await _api_token_user(request, token, db)
    payload = decode_token(token)
    if not payload or payload.get("type") != "access":
        raise UnauthorizedException("Invalid token")
    try:
        user_id = int(payload["sub"])
        session_id = str(payload["sid"])
    except (KeyError, ValueError, TypeError):
        raise UnauthorizedException("Invalid token")
    try:
        user = await get_user(db, user_id)
    except NotFoundException:
        raise UnauthorizedException("Session expired or revoked")
    session = await db.get(AuthSession, session_id)
    if (not session or session.user_id != user.id or session.revoked_at
            or session.expires_at <= datetime.now(timezone.utc)
            or session.version != user.session_version):
        raise UnauthorizedException("Session expired or revoked")
    if user.support_for_id is not None and session.method != "support":
        raise UnauthorizedException("Session expired or revoked")  # only the console opens support visits
    request.state.session_id = session_id
    request.state.session_method = session.method
    current_actor.set(user.id)
    if not user.is_active:
        raise ForbiddenException("User account is deactivated")
    await set_rls_context(db, user)
    await _ensure_workspace_open(request, db, user)
    # A dedicated version revokes sessions independently of incidental profile timestamps.
    return user


# Archived workspaces (Pro ended, over the Free limits) may still sign in, see
# their plan and pay (or close the workspace); suspended ones only sign in and switch. Keepit staff
# (platform admins and their support rows) are never locked out.
_ARCHIVED_OPEN = ("/api/v1/auth/", "/api/v1/billing", "/api/v1/workspace/plan", "/api/v1/branding", "/api/v1/users/me",
                  "/api/v1/settings/branding", "/api/v1/notifications/unread", "/api/v1/workspace/close",
                  "/api/v1/workspace/closure", "/api/v1/workspace/exports")
_SUSPENDED_OPEN = ("/api/v1/auth/", "/api/v1/branding", "/api/v1/workspace/plan")
# Closed by its owner: they may still reopen it or download an export until it is deleted.
_CLOSED_OPEN = ("/api/v1/auth/", "/api/v1/branding", "/api/v1/workspace/plan", "/api/v1/workspace/closure",
                "/api/v1/workspace/reopen", "/api/v1/workspace/exports", "/api/v1/users/me", "/api/v1/settings/branding")


async def _ensure_workspace_open(request: Request, db: AsyncSession, user: User) -> None:
    if user.is_platform_admin:
        return
    from app.models.workspace import Workspace
    status = (await db.execute(select(Workspace.status).where(Workspace.id == user.workspace_id))).scalar()
    if status in (None, "active"):
        return
    path = request.url.path
    if status == "archived":
        if path.startswith(_ARCHIVED_OPEN):
            return
        from app.core.exceptions import AppException
        raise AppException("WORKSPACE_ARCHIVED", "This workspace is archived because Keepit Pro ended. Renew to restore it.", 423)
    if status == "closed":
        if path.startswith(_CLOSED_OPEN):
            return
        from app.core.exceptions import AppException
        raise AppException("WORKSPACE_CLOSED", "This workspace is closed. Its owner can reopen it until it is deleted.", 423)
    if path.startswith(_SUSPENDED_OPEN):
        return
    from app.core.exceptions import AppException
    raise AppException("WORKSPACE_SUSPENDED", "This workspace is suspended. Contact Keepit support.", 423)


def require_permission(permission: str):
    def checker(user: User = Depends(get_current_user)) -> User:
        if user.is_superuser:
            return user
        if permission not in user.permissions:
            raise ForbiddenException(f"Missing permission: {permission}")
        return user
    return checker


def refuse_api_token(request: Request, user: User = Depends(get_current_user)) -> User:
    """For actions a script must never take on someone's behalf (creating more credentials, the console)."""
    if getattr(request.state, "api_token_id", None) is not None:
        raise ForbiddenException("API tokens cannot do this. Sign in to Keepit instead.")
    return user


def require_personal_session(request: Request, user: User = Depends(refuse_api_token)) -> User:
    """The person proved who they are with their own password or passkey. Microsoft sign-in is
    run by one company's admins: it opens that company's workspace, never the person's others."""
    if request.state.session_method not in ("password", "passkey"):
        from app.core.exceptions import AppException
        raise AppException("PERSONAL_SIGN_IN_REQUIRED",
                           "Sign out, then sign in with your Keepit password or passkey to do this.", 403)
    return user


def require_superuser(user: User = Depends(get_current_user)) -> User:
    """System-admin-only access (bypasses role permissions entirely)."""
    if not user.is_superuser:
        raise ForbiddenException("System admin access required")
    return user


def require_any_permission(*permissions: str):
    """Pass if the user holds at least one of the permissions (shared screens
    such as the employee directory serve both renewal and asset staff)."""
    def checker(user: User = Depends(get_current_user)) -> User:
        if user.is_superuser or any(p in user.permissions for p in permissions):
            return user
        raise ForbiddenException(f"Missing permission: one of {', '.join(permissions)}")
    return checker


def has_permission(user: User, permission: str) -> bool:
    return user.is_superuser or permission in user.permissions


async def staff_workspace_id(db: AsyncSession) -> int | None:
    """Keepit's own (internal) workspace: it holds the platform-wide settings
    (sign-in page branding, Keepit's email sender and staff alerts)."""
    from app.db.session import use_workspace
    from app.models.workspace import STAFF_WORKSPACE_SLUG, Workspace
    await use_workspace(db, None)
    return (await db.execute(select(Workspace.id).where(Workspace.slug == STAFF_WORKSPACE_SLUG))).scalar()


async def platform_db(db: AsyncSession = Depends(get_db, scope="function")) -> AsyncSession:
    """Session scoped to Keepit's own settings, for pages shown before sign-in."""
    from app.db.session import use_workspace
    # No staff workspace yet: workspace 0 holds nothing, so Keepit's defaults show.
    await use_workspace(db, await staff_workspace_id(db) or 0)
    return db


async def optional_user_db(request: Request, credentials: HTTPAuthorizationCredentials | None = Depends(security),
                           db: AsyncSession = Depends(get_db, scope="function")) -> AsyncSession:
    """Signed in: the user's workspace. Signed out (or an expired token): Keepit's own
    settings, so no customer's branding ever shows on the shared sign-in pages."""
    try:
        await get_current_user(request, credentials, db)
    except (UnauthorizedException, ForbiddenException):
        return await platform_db(db)
    return db


def ensure_can_manage(actor: User, target: User) -> None:
    """Only Keepit staff may change a platform admin's account or access, and only
    the owner (or Keepit staff) may change the owner's."""
    if target.is_platform_admin and not actor.is_platform_admin:
        raise ForbiddenException("This is a Keepit platform admin account; it can only be changed by Keepit staff")
    if target.is_owner and target.id != actor.id and not actor.is_owner and not actor.is_platform_admin:
        raise ForbiddenException("Only the workspace owner can change the owner's account")


def require_feature(feature: str):
    """Route dependency: the signed-in user's workspace plan must include ``feature``
    (app/services/plans.py); otherwise 402 with code UPGRADE_REQUIRED."""
    async def checker(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db, scope="function")) -> None:
        from app.services.plans import ensure_feature
        await ensure_feature(db, user.workspace_id, feature)
    return checker
