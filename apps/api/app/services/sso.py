"""Single sign-on with Microsoft 365 (Microsoft Entra ID, OpenID Connect).

Flow: /auth/sso/microsoft/start sets a short-lived signed cookie with state,
nonce and a PKCE verifier and sends the browser to Microsoft. Microsoft returns
to /auth/sso/microsoft/callback with a code; we exchange it (with the client
secret and PKCE verifier), verify the ID token (signature from Microsoft's keys,
issuer for this tenant, audience = our client id, nonce, expiry) and sign in the
existing, active Keepit user with that email. Accounts are never created here.

Only login.microsoftonline.com is contacted, and the tenant is validated, so
the settings cannot point the server anywhere else.
"""
import base64
import hashlib
import hmac
import json
import re
import secrets
import time
from dataclasses import dataclass
from urllib.parse import urlencode

import httpx
import jwt
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import ValidationException
from app.models.settings import SystemSetting
from app.models.user import User

LOGIN_HOST = "https://login.microsoftonline.com"
TENANT_RE = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}|[a-zA-Z0-9][a-zA-Z0-9.-]{1,120}\.[a-zA-Z]{2,}")
CLIENT_RE = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
COOKIE = "keepit_sso"
COOKIE_PATH = "/api/v1/auth/sso"
STATE_TTL = 600


class SsoError(Exception):
    """A sign-in problem to show on the login page (no secrets in the message)."""


@dataclass
class SsoConfig:
    enabled: bool
    tenant_id: str
    client_id: str
    client_secret: str

    @property
    def ready(self) -> bool:
        return bool(self.enabled and self.tenant_id and self.client_id and self.client_secret)


def redirect_uri() -> str:
    return get_settings().FRONTEND_URL.rstrip("/") + "/api/v1/auth/sso/microsoft/callback"


def validate(tenant_id: str, client_id: str) -> None:
    if tenant_id.lower() in ("common", "organizations", "consumers") or not TENANT_RE.fullmatch(tenant_id):
        raise ValidationException("Enter your tenant ID (a GUID) or your primary domain, e.g. yourcompany.onmicrosoft.com")
    if not CLIENT_RE.fullmatch(client_id):
        raise ValidationException("The application (client) ID is a GUID from the app registration")


async def load(db: AsyncSession) -> SsoConfig:
    from app.services.encryption import decrypt
    from app.db.session import current_workspace_id
    rows = dict((await db.execute(select(SystemSetting.key, SystemSetting.value).where(
        SystemSetting.workspace_id == current_workspace_id(db), SystemSetting.key.like("sso_ms_%")))).all())
    secret = rows.get("sso_ms_client_secret") or ""
    if secret:
        try:
            secret = decrypt(secret)
        except Exception:  # noqa: BLE001 - a secret sealed with a retired key counts as missing
            secret = ""
    return SsoConfig(rows.get("sso_ms_enabled") == "true", rows.get("sso_ms_tenant_id") or "", rows.get("sso_ms_client_id") or "", secret)


# ---------------------------------------------------------------- signed state cookie
def _sign(payload: dict) -> str:
    body = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).decode().rstrip("=")
    mac = hmac.new(get_settings().SECRET_KEY.encode(), b"keepit-sso:" + body.encode(), hashlib.sha256).hexdigest()
    return f"{body}.{mac}"


def _unsign(value: str | None) -> dict:
    if not value or "." not in value:
        raise SsoError("Your sign-in took too long or was started in another browser. Please try again.")
    body, mac = value.rsplit(".", 1)
    good = hmac.new(get_settings().SECRET_KEY.encode(), b"keepit-sso:" + body.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(mac, good):
        raise SsoError("Your sign-in could not be verified. Please try again.")
    payload = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    if time.time() - payload.get("t", 0) > STATE_TTL:
        raise SsoError("Your sign-in took too long. Please try again.")
    return payload


# ---------------------------------------------------------------- Microsoft endpoints (patched in tests)
async def discover(tenant_id: str) -> dict:
    async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
        r = await client.get(f"{LOGIN_HOST}/{tenant_id}/v2.0/.well-known/openid-configuration")
    if r.status_code != 200:
        raise SsoError("Microsoft did not recognise the tenant set in Keepit. Ask an administrator to check Settings > Single sign-on.")
    meta = r.json()
    for key in ("authorization_endpoint", "token_endpoint", "jwks_uri", "issuer"):
        if not str(meta.get(key, "")).startswith(LOGIN_HOST + "/"):
            raise SsoError("Unexpected sign-in configuration from Microsoft.")
    return meta


async def exchange_code(token_endpoint: str, cfg: SsoConfig, code: str, verifier: str) -> dict:
    async with httpx.AsyncClient(timeout=15, follow_redirects=False) as client:
        r = await client.post(token_endpoint, data={
            "client_id": cfg.client_id, "client_secret": cfg.client_secret, "grant_type": "authorization_code",
            "code": code, "redirect_uri": redirect_uri(), "code_verifier": verifier, "scope": "openid email profile"})
    if r.status_code != 200:
        try:
            desc = r.json().get("error_description", "")
        except ValueError:
            desc = ""
        code_hint = re.search(r"AADSTS\d+", desc or "")
        raise SsoError(f"Microsoft refused the sign-in{f' ({code_hint.group(0)})' if code_hint else ''}. Check the client secret and redirect URI.")
    return r.json()


def signing_key(jwks_uri: str, token: str):
    return jwt.PyJWKClient(jwks_uri, cache_keys=True).get_signing_key_from_jwt(token).key


# ---------------------------------------------------------------- flow
NOT_SET_UP = ("Sign in with Microsoft is not set up for this email. Sign in with your password, "
              "or ask your administrator to turn it on in Settings > Single sign-on.")


async def _usable(db: AsyncSession, workspace_id: int) -> bool:
    """Microsoft sign-in is set up there, and the workspace's plan includes it."""
    from app.db.session import use_workspace
    from app.models.workspace import Workspace
    from app.services import plans
    # Step in first: signed-out requests start in Keepit's own workspace, where row-level security hides this one.
    await use_workspace(db, workspace_id)
    ws = await db.get(Workspace, workspace_id)
    if ws is None or ws.status != "active" or not plans.has_feature(plans.effective_plan(ws), "sso"):
        return False
    return (await load(db)).ready


async def any_configured(db: AsyncSession) -> bool:
    """Is Microsoft sign-in set up in any workspace? (The sign-in page shows the button then.)"""
    from app.services.identity import system_scope
    async with system_scope(db):
        return bool(await db.scalar(select(func.count(SystemSetting.id)).where(
            SystemSetting.key == "sso_ms_enabled", SystemSetting.value == "true", SystemSetting.workspace_id.is_not(None))))


async def workspace_for(db: AsyncSession, *, email: str | None = None, slug: str | None = None) -> int:
    """The workspace whose Microsoft tenant should sign this person in: the one named by
    slug, or else the workspaces where the email has an active account and Microsoft
    sign-in is on (the one they used most recently first)."""
    from app.db.session import use_workspace
    from app.models.workspace import Workspace
    from app.services.identity import _same_email, system_scope
    candidates: list[int] = []
    async with system_scope(db):
        if slug:
            ws_id = await db.scalar(select(Workspace.id).where(func.lower(Workspace.slug) == slug.strip().lower()))
            candidates = [ws_id] if ws_id else []
        elif email and "@" in email:
            candidates = list((await db.execute(select(User.workspace_id).where(
                _same_email(email.strip()), User.is_active.is_(True), User.invitation_pending.is_(False),
                User.support_for_id.is_(None)).order_by(User.last_login.desc().nulls_last()))).scalars())
    for ws_id in candidates:
        if await _usable(db, ws_id):
            return ws_id
    await use_workspace(db, None)
    raise SsoError(NOT_SET_UP)


async def start(db: AsyncSession, workspace_id: int) -> tuple[str, str]:
    """Returns (Microsoft authorize URL, signed cookie value) for that workspace's tenant."""
    if not await _usable(db, workspace_id):
        raise SsoError(NOT_SET_UP)
    cfg = await load(db)
    meta = await discover(cfg.tenant_id)
    state, nonce, verifier = secrets.token_urlsafe(24), secrets.token_urlsafe(24), secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    url = meta["authorization_endpoint"] + "?" + urlencode({
        "client_id": cfg.client_id, "response_type": "code", "redirect_uri": redirect_uri(), "response_mode": "query",
        "scope": "openid email profile", "state": state, "nonce": nonce, "code_challenge": challenge,
        "code_challenge_method": "S256", "prompt": "select_account"})
    return url, _sign({"s": state, "n": nonce, "v": verifier, "t": int(time.time()), "w": workspace_id})


async def finish(db: AsyncSession, code: str | None, state: str | None, cookie: str | None) -> User:
    """Verify Microsoft's answer and return the Keepit user to sign in."""
    saved = _unsign(cookie)
    if not state or not hmac.compare_digest(state, saved["s"]):
        raise SsoError("Your sign-in could not be verified. Please try again.")
    if not code:
        raise SsoError("Microsoft did not complete the sign-in.")
    # The workspace the sign-in started for (signed into the cookie); from here on we work inside it.
    if not isinstance(saved.get("w"), int) or not await _usable(db, saved["w"]):
        raise SsoError(NOT_SET_UP)
    cfg = await load(db)
    meta = await discover(cfg.tenant_id)
    tokens = await exchange_code(meta["token_endpoint"], cfg, code, saved["v"])
    id_token = tokens.get("id_token")
    if not id_token:
        raise SsoError("Microsoft did not return an identity.")
    try:
        claims = jwt.decode(id_token, signing_key(meta["jwks_uri"], id_token), algorithms=["RS256"], audience=cfg.client_id,
                            issuer=meta["issuer"], options={"require": ["exp", "iat", "aud", "iss", "nonce"]}, leeway=60)
    except jwt.PyJWTError:
        raise SsoError("The identity from Microsoft could not be verified.")
    if not hmac.compare_digest(str(claims.get("nonce", "")), saved["n"]):
        raise SsoError("Your sign-in could not be verified. Please try again.")
    email = str(claims.get("email") or claims.get("preferred_username") or "").strip().lower()
    if "@" not in email:
        raise SsoError("Your Microsoft account has no email address Keepit can match.")
    # Only users of the workspace whose Microsoft tenant vouched for them.
    from app.db.session import current_workspace_id
    user = (await db.execute(select(User).where(User.workspace_id == current_workspace_id(db),
                                                func.lower(User.email) == email,
                                                # Never a support visit's stand-in account, nor someone who has not accepted yet.
                                                User.support_for_id.is_(None), User.invitation_pending.is_(False)))).scalar_one_or_none()
    if user is None or not user.is_active:
        raise SsoError(f"{email} has no active Keepit account. Ask an administrator to add you.")
    return user
