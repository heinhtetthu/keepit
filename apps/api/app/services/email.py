"""Transactional email through the Resend HTTP API.

The API key and sender are set in Settings > Email (stored encrypted in
system_settings); RESEND_API_KEY / RESEND_FROM_EMAIL in the environment are the
fallback. With neither, the message is logged instead, so local development
still shows reset links."""
import logging
from dataclasses import dataclass

import httpx
from sqlalchemy import select

from app.core.config import get_settings

logger = logging.getLogger("email")
RESEND_URL = "https://api.resend.com/emails"


@dataclass
class EmailConfig:
    api_key: str
    from_email: str
    source: str  # "settings" | "platform" | "environment" | "none"

    @property
    def ready(self) -> bool:
        return bool(self.api_key and self.from_email)


async def _platform_sender() -> EmailConfig | None:
    """The sender saved in Keepit's own (staff) workspace, if any."""
    from sqlalchemy import select as _select
    from app.db.session import AsyncSessionLocal, use_workspace
    from app.models.settings import SystemSetting
    from app.models.workspace import STAFF_WORKSPACE_SLUG, Workspace
    from app.services.encryption import decrypt
    try:
        async with AsyncSessionLocal() as session:
            await use_workspace(session, None)
            ws = (await session.execute(_select(Workspace.id).where(Workspace.slug == STAFF_WORKSPACE_SLUG))).scalar()
            if ws is None:
                return None
            await use_workspace(session, ws)
            rows = dict((await session.execute(_select(SystemSetting.key, SystemSetting.value).where(
                SystemSetting.workspace_id == ws, SystemSetting.key.in_(("email_api_key", "email_from"))))).all())
        if rows.get("email_api_key") and rows.get("email_from"):
            return EmailConfig(decrypt(rows["email_api_key"]), rows["email_from"], "platform")
    except Exception:  # noqa: BLE001 - fall back to the environment
        logger.warning("Keepit's platform email sender could not be read")
    return None


async def load_config(db=None, workspace_id: int | None = None) -> EmailConfig:
    """Workspace settings first, then Keepit's platform sender (console), then the environment.
    With ``db``, the workspace is the one the session is scoped to."""
    from app.db.session import current_workspace_id, use_workspace
    from app.models.settings import SystemSetting
    from app.services.encryption import decrypt

    async def read(session, ws):
        if ws is None:
            return {}
        rows = dict((await session.execute(select(SystemSetting.key, SystemSetting.value).where(
            SystemSetting.workspace_id == ws, SystemSetting.key.in_(("email_api_key", "email_from"))))).all())
        return rows
    if db is None:
        if workspace_id is None:
            rows = {}
        else:
            from app.db.session import AsyncSessionLocal
            async with AsyncSessionLocal() as session:
                await use_workspace(session, workspace_id)
                rows = await read(session, workspace_id)
    else:
        rows = await read(db, current_workspace_id(db))
    key = rows.get("email_api_key")
    if key:
        try:
            key = decrypt(key)
        except Exception:  # noqa: BLE001 - a key encrypted with a retired data key is treated as missing
            logger.warning("Stored email API key could not be decrypted")
            key = ""
    if key and rows.get("email_from"):
        return EmailConfig(key, rows["email_from"], "settings")
    # Keepit's own sender, set by platform admins in the console (Global settings > Email).
    platform = await _platform_sender()
    if platform:
        return platform
    s = get_settings()
    if s.RESEND_API_KEY and s.RESEND_FROM_EMAIL:
        return EmailConfig(s.RESEND_API_KEY, s.RESEND_FROM_EMAIL, "environment")
    return EmailConfig(key or "", rows.get("email_from") or "", "none")


async def deliver(cfg: EmailConfig, to: str, subject: str, html: str, text: str) -> tuple[bool, str | None]:
    """Send one message; returns (ok, error message without secrets)."""
    try:
        async with httpx.AsyncClient(timeout=15, follow_redirects=False) as client:
            r = await client.post(RESEND_URL, headers={"Authorization": f"Bearer {cfg.api_key}"},
                                  json={"from": cfg.from_email, "to": [to], "subject": subject, "html": html, "text": text})
        if r.status_code >= 400:
            try:
                detail = r.json().get("message") or r.json().get("name")
            except ValueError:
                detail = None
            return False, f"Resend refused the message ({r.status_code}){': ' + str(detail)[:200] if detail else ''}"
        return True, None
    except httpx.HTTPError as e:
        return False, f"Could not reach Resend ({type(e).__name__})"


async def send_email(to: str, subject: str, html: str, text: str, workspace_id: int | None = None) -> bool:
    """Send with the workspace's own Resend settings if it has them, else the platform's."""
    cfg = await load_config(workspace_id=workspace_id)
    if not cfg.ready:
        logger.warning("Email not configured; would send to=%s subject=%s\n%s", to, subject, text)
        return False
    ok, err = await deliver(cfg, to, subject, html, text)
    if not ok:
        logger.error("Email delivery failed: %s", err)
    return ok
