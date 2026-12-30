from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.settings import SystemSetting


async def workspace_zone(db: AsyncSession) -> str:
    """This workspace's timezone (Settings > General), else the server default.
    Each workspace keeps its own: dates and 'today' never follow another company's."""
    from app.db.session import current_workspace_id
    ws = current_workspace_id(db)
    # One request asks for "today" several times; the setting is read once per session and workspace.
    known = db.sync_session.info.setdefault("zones", {})
    if ws not in known:
        name = (await db.execute(select(SystemSetting.value).where(
            SystemSetting.workspace_id == ws, SystemSetting.key == "timezone",
        ))).scalar_one_or_none() or get_settings().TIMEZONE
        try:
            ZoneInfo(name)
        except (ZoneInfoNotFoundError, ValueError):
            name = get_settings().TIMEZONE
        known[ws] = name
    return known[ws]


async def app_today(db: AsyncSession, now: datetime | None = None):
    return (now or datetime.now(timezone.utc)).astimezone(ZoneInfo(await workspace_zone(db))).date()


def today():
    """Synchronous 'today' in the configured default timezone (no DB lookup)."""
    try:
        zone = ZoneInfo(get_settings().TIMEZONE)
    except (ZoneInfoNotFoundError, ValueError):
        zone = timezone.utc
    return datetime.now(timezone.utc).astimezone(zone).date()
