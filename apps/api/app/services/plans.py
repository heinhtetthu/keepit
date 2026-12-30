"""Plans: what a workspace may use.

Free: very limited, for trying Keepit. Pro (yearly): everything, until
``plan_expires_at``. The demo and internal (staff) workspaces always count as
Pro. When Pro lapses the workspace is Free again; nothing is deleted, but
anything over a Free limit can no longer grow.
"""
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import UpgradeRequiredException
from app.models.workspace import Workspace

FREE, PRO = "free", "pro"

# What Free may hold by default. Pro has no limits. Platform admins change them in the
# console (Price & plans); the saved values live in the staff workspace's settings.
FREE_LIMITS = {"users": 1, "assets": 25, "records": 50, "record_types": 5, "documents": 10}
FREE_LIMITS_KEY = "free_limits"


async def free_limits(db: AsyncSession) -> dict[str, int]:
    """Free's limits now: the console's values over the defaults."""
    import json
    from app.api.deps import staff_workspace_id
    from app.models.settings import SystemSetting
    from app.services.identity import system_scope
    async with system_scope(db):
        staff = await staff_workspace_id(db)
        raw = await db.scalar(select(SystemSetting.value).where(SystemSetting.workspace_id == staff,
                                                                SystemSetting.key == FREE_LIMITS_KEY)) if staff else None
    try:
        saved = {k: int(v) for k, v in json.loads(raw or "{}").items() if k in FREE_LIMITS}
    except (ValueError, TypeError, AttributeError):
        saved = {}
    return {**FREE_LIMITS, **saved}

# Pro-only features, with the wording the app shows.
FEATURES = {
    "ai": "Ask Keepit (AI assistant)",
    "api_tokens": "API tokens and the MCP server",
    "sso": "Sign in with Microsoft 365",
    "branding": "Custom colour, logo and favicon",
    "exports": "Excel, PDF and CSV exports",
    "reminders": "Telegram reminders and the asset digest",
    "custom_email": "Sending email from your own domain",
}

LIMIT_LABELS = {"users": "users", "assets": "assets", "records": "records", "record_types": "record types", "documents": "documents"}


def _n(count: int, limit: str) -> str:
    label = LIMIT_LABELS[limit]
    return f"{count} {label[:-1] if count == 1 else label}"


# Pro keeps working this long after it ends, while the customer renews.
GRACE = timedelta(days=7)


def effective_plan(ws: Workspace | None) -> str:
    if ws is None:
        return FREE
    if ws.is_demo or ws.is_internal:
        return PRO
    if ws.plan == PRO and (ws.plan_expires_at is None or ws.plan_expires_at + GRACE > datetime.now(timezone.utc)):
        return PRO
    return FREE


def in_grace(ws: Workspace) -> bool:
    """Pro has ended but still works for the grace period."""
    now = datetime.now(timezone.utc)
    return bool(ws.plan == PRO and ws.plan_expires_at and ws.plan_expires_at <= now < ws.plan_expires_at + GRACE
                and not (ws.is_demo or ws.is_internal))


def over_free_limits(used: dict[str, int], limits: dict[str, int] | None = None) -> list[str]:
    return [k for k, cap in (limits or FREE_LIMITS).items() if used.get(k, 0) > cap]


async def workspace_of(db: AsyncSession, workspace_id: int) -> Workspace | None:
    return await db.get(Workspace, workspace_id)


def has_feature(plan: str, feature: str) -> bool:
    return plan == PRO or feature not in FEATURES


async def ensure_feature(db: AsyncSession, workspace_id: int, feature: str) -> None:
    if not has_feature(effective_plan(await workspace_of(db, workspace_id)), feature):
        raise UpgradeRequiredException(f"{FEATURES[feature]} is part of Keepit Pro. Upgrade to use it.",
                                       {"feature": feature})


async def usage(db: AsyncSession, workspace_id: int) -> dict[str, int]:
    """Current counts for every Free limit (row-level security scopes them to the workspace)."""
    from app.models.asset import Asset
    from app.models.document import Document
    from app.models.record import Record
    from app.models.record_type import RecordType
    from app.models.user import User

    async def count(q):
        return int((await db.execute(q)).scalar() or 0)
    return {
        # Keepit staff never count against a customer's seats.
        "users": await count(select(func.count(User.id)).where(User.workspace_id == workspace_id, User.is_platform_admin.is_(False),
                                                               User.support_for_id.is_(None))),
        "assets": await count(select(func.count(Asset.id)).where(Asset.workspace_id == workspace_id, Asset.deleted_at.is_(None))),
        "records": await count(select(func.count(Record.id)).where(Record.workspace_id == workspace_id, Record.deleted_at.is_(None))),
        "record_types": await count(select(func.count(RecordType.id)).where(RecordType.workspace_id == workspace_id)),
        "documents": await count(select(func.count(Document.id)).where(Document.workspace_id == workspace_id, Document.deleted_at.is_(None))),
    }


async def lock_workspace(db: AsyncSession, workspace_id: int) -> None:
    """One at a time per workspace until this transaction ends, so two requests sent together
    cannot both pass a check that only one of them should."""
    await db.execute(select(func.pg_advisory_xact_lock(7301, workspace_id)))


async def ensure_room(db: AsyncSession, workspace_id: int, limit: str, adding: int = 1) -> None:
    """Refuse to add ``adding`` more of something when Free's limit would be passed."""
    if effective_plan(await workspace_of(db, workspace_id)) == PRO:
        return
    await lock_workspace(db, workspace_id)
    cap = (await free_limits(db))[limit]
    used = (await usage(db, workspace_id))[limit]
    if used + adding > cap:
        raise UpgradeRequiredException(
            f"The Free plan includes up to {_n(cap, limit)} (you have {used}). Upgrade to Keepit Pro for unlimited {LIMIT_LABELS[limit]}.",
            {"limit": limit, "max": cap, "used": used})


async def summary(db: AsyncSession, workspace_id: int) -> dict:
    ws = await workspace_of(db, workspace_id)
    plan = effective_plan(ws)
    return {
        "workspace": {"id": ws.id, "name": ws.name, "slug": ws.slug},
        "plan": plan,
        "stored_plan": ws.plan,
        "expires_at": ws.plan_expires_at,
        "is_demo": ws.is_demo,
        "status": ws.status,
        "status_reason": ws.status_reason,
        "closed_at": ws.closed_at,
        "delete_after": ws.delete_after,
        "in_grace": in_grace(ws),
        "grace_ends_at": ws.plan_expires_at + GRACE if ws.plan_expires_at else None,
        "limits": None if plan == PRO else await free_limits(db),
        "free_limits": await free_limits(db),
        "usage": await usage(db, workspace_id),
        "features": {name: has_feature(plan, name) for name in FEATURES},
        "feature_labels": FEATURES,
    }


async def ensure_within(db: AsyncSession, workspace_id: int, limit: str) -> None:
    """After a bulk change (imports), refuse it if the workspace is now over a Free
    limit; raising rolls the whole change back."""
    if effective_plan(await workspace_of(db, workspace_id)) == PRO:
        return
    await db.flush()
    await lock_workspace(db, workspace_id)
    cap = (await free_limits(db))[limit]
    used = (await usage(db, workspace_id))[limit]
    if used > cap:
        raise UpgradeRequiredException(
            f"This would bring you to {used} {LIMIT_LABELS[limit]}; the Free plan includes up to {_n(cap, limit)}. "
            f"Nothing was imported. Upgrade to Keepit Pro for unlimited {LIMIT_LABELS[limit]}.",
            {"limit": limit, "max": cap, "used": used})
