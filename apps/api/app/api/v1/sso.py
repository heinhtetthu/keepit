from urllib.parse import quote

from fastapi import APIRouter, Depends, Request
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.api.deps import platform_db
from app.services import sso
from app.services.throttle import limit

router = APIRouter(prefix="/auth/sso", tags=["auth"])
# Before sign-in: each workspace sets up its own Microsoft tenant; the person's email
# (or a workspace link) says which one. The signed cookie keeps it for the callback.
DB = Depends(platform_db)


def _login_page(error: str | None = None, done: bool = False) -> RedirectResponse:
    base = get_settings().FRONTEND_URL.rstrip("/") + "/login"
    url = f"{base}?sso=done" if done else f"{base}?sso_error={quote(error or 'Sign-in failed')}"
    r = RedirectResponse(url, status_code=303)
    r.delete_cookie(sso.COOKIE, path=sso.COOKIE_PATH)
    r.headers["Cache-Control"] = "no-store"
    return r


@router.get("/status")
async def status(db: AsyncSession = DB):
    """Public: which sign-in buttons the login page shows (Microsoft when any workspace uses it)."""
    return {"microsoft": await sso.any_configured(db)}


@router.get("/microsoft/start")
async def microsoft_start(request: Request, email: str | None = None, workspace: str | None = None, db: AsyncSession = DB):
    ip = request.headers.get("x-real-ip") if get_settings().TRUST_PROXY_HEADERS else request.client.host
    await limit(db, f"sso-ip:{ip}", maximum=60)
    try:
        if not (email or workspace):
            raise sso.SsoError("Enter your work email first, then choose Sign in with Microsoft.")
        url, cookie = await sso.start(db, await sso.workspace_for(db, email=email, slug=workspace))
    except sso.SsoError as e:
        return _login_page(str(e))
    r = RedirectResponse(url, status_code=303)
    # Lax: Microsoft sends the browser back with a top-level GET, which Lax cookies survive.
    r.set_cookie(sso.COOKIE, cookie, max_age=sso.STATE_TTL, httponly=True, samesite="lax", path=sso.COOKIE_PATH,
                 secure=get_settings().FRONTEND_URL.startswith("https://"))
    return r


@router.get("/microsoft/callback")
async def microsoft_callback(request: Request, code: str | None = None, state: str | None = None, error: str | None = None,
                             error_description: str | None = None, db: AsyncSession = DB):
    from app.api.v1.auth import _set_refresh_cookie
    from app.services import auth as auth_service
    from app.services.audit import log_audit
    ip = request.headers.get("x-real-ip") if get_settings().TRUST_PROXY_HEADERS else request.client.host
    await limit(db, f"sso-ip:{ip}", maximum=60)
    if error:
        return _login_page("Sign-in was cancelled." if error == "access_denied" else "Microsoft could not sign you in.")
    try:
        user = await sso.finish(db, code, state, request.cookies.get(sso.COOKIE))
    except sso.SsoError as e:
        await log_audit(db, "login_failed", "auth", None, None, details=f"Microsoft sign-in refused: {e}"[:500])
        await db.commit()
        return _login_page(str(e))
    tokens = await auth_service.start_session(db, user, method="Microsoft 365")
    await db.commit()
    r = _login_page(done=True)
    _set_refresh_cookie(r, tokens["refresh_token"])
    return r
