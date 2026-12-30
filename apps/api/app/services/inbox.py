"""In-app notifications (the bell).

The worker calls `generate_for_all` every cycle. Each notification has a
dedupe key, so a person is told about the same thing once. Everyone only gets
notifications about what their access lets them see.
"""
from datetime import timedelta
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.asset import Asset, AssetBorrow, AssetRepair
from app.models.inbox import UserNotification
from app.models.user import User
from app.services.clock import today

MAX_NEW_PER_USER = 50


async def notify(db: AsyncSession, user_id: int, kind: str, title: str, body: str | None = None, link: str | None = None,
                 dedupe_key: str | None = None) -> bool:
    """Add one notification; returns False when this person already has it."""
    stmt = insert(UserNotification).values(user_id=user_id, kind=kind, title=title[:255], body=body, link=link, dedupe_key=dedupe_key)
    if dedupe_key:
        stmt = stmt.on_conflict_do_nothing(index_elements=["user_id", "dedupe_key"])
    res = await db.execute(stmt)
    return bool(res.rowcount)


def _can(user: User, perm: str) -> bool:
    return user.is_superuser or perm in user.permissions


async def _items_for(db: AsyncSession, user: User, d0) -> list[dict[str, Any]]:
    from app.services import access as access_service
    from app.services.reminder import upcoming_renewals
    out: list[dict[str, Any]] = []
    if _can(user, "record.view"):
        allowed = await access_service.allowed_type_ids(db, user)
        data = await upcoming_renewals(db, allowed, days=7)
        for r in data["items"]:
            if r["will_auto_renew"]:
                continue
            late = r["days_remaining"] < 0
            when = "is overdue" if late else "renews today" if r["days_remaining"] == 0 else f"renews in {r['days_remaining']} days"
            out.append({"kind": "renewal", "title": f"{r['name']} {when}", "body": f"{r['record_type_name']}, due {r['expiry_date']}",
                        "link": f"/records/{r['record_type_slug']}/{r['id']}", "key": f"renewal:{r['id']}:{r['expiry_date']}:{'late' if late else 'soon'}"})
    if _can(user, "itlog.view"):
        rows = (await db.execute(select(AssetBorrow).where(AssetBorrow.returned_date.is_(None), AssetBorrow.deleted_at.is_(None),
                                                             AssetBorrow.expected_return_date < d0).limit(100))).scalars().all()
        for b in rows:
            out.append({"kind": "borrow", "title": f"{b.item_name} is overdue", "body": f"{b.borrower_name} was due to return it on {b.expected_return_date}",
                        "link": "/it-logs?tab=borrows", "key": f"borrow-overdue:{b.id}"})
        done = (await db.execute(select(AssetBorrow, AssetRepair).join(AssetRepair, AssetRepair.id == AssetBorrow.covers_repair_id)
                                 .where(AssetBorrow.returned_date.is_(None), AssetBorrow.deleted_at.is_(None), AssetRepair.status == "Complete")
                                 .limit(100))).all()
        for b, rep in done:
            out.append({"kind": "loaner", "title": f"Collect the loaner {b.item_name}", "body": f"The repair it covered is complete. {b.borrower_name} still has it.",
                        "link": "/it-logs?tab=borrows", "key": f"loaner-collect:{b.id}"})
    if _can(user, "asset.view"):
        rows = (await db.execute(select(Asset).where(Asset.deleted_at.is_(None), Asset.condition_status != "Written-Off",
                                                       Asset.warranty_end_date.between(d0, d0 + timedelta(days=30))).limit(100))).scalars().all()
        for a in rows:
            out.append({"kind": "warranty", "title": f"Warranty ends soon: {a.display_name}", "body": f"Ends on {a.warranty_end_date}",
                        "link": f"/assets/{a.id}", "key": f"warranty:{a.id}:{a.warranty_end_date}"})
    from app.services.collab import due_tasks
    for t in await due_tasks(db, user, d0):
        late = t.due_date < d0
        out.append({"kind": "task", "title": f"Task {'overdue' if late else 'due today'}: {t.title}",
                    "body": " · ".join(x for x in (t.entity_label, f"due {t.due_date}") if x),
                    "link": "/inbox?view=mine", "key": f"task:{t.id}:{t.due_date}:{'late' if late else 'today'}"})
    return out


async def generate_for_all(db: AsyncSession) -> int:
    """Create any new notifications for every active user. Safe to run often."""
    d0 = today()
    from sqlalchemy.orm import selectinload
    from app.models.user import Role
    users = (await db.execute(select(User).where(User.is_active.is_(True))
                              .options(selectinload(User.roles).selectinload(Role.permissions)))).scalars().all()
    created = 0
    for user in users:
        n = 0
        items = await _items_for(db, user, d0)
        # Most of these were announced in an earlier run: leave them out with one query.
        told = set((await db.execute(select(UserNotification.dedupe_key).where(
            UserNotification.user_id == user.id, UserNotification.dedupe_key.in_([i["key"] for i in items])))).scalars()) if items else set()
        for item in items:
            if item["key"] in told:
                continue
            if n >= MAX_NEW_PER_USER:
                break
            if await notify(db, user.id, item["kind"], item["title"], item["body"], item["link"], item["key"]):
                n += 1
        created += n
    # Keep the inbox small: drop read notifications after 90 days.
    from datetime import datetime, timezone
    await db.execute(UserNotification.__table__.delete().where(
        UserNotification.read_at.isnot(None), UserNotification.created_at < datetime.now(timezone.utc) - timedelta(days=90)))
    return created


async def list_for(db: AsyncSession, user_id: int, unread_only: bool, limit: int) -> dict[str, Any]:
    q = select(UserNotification).where(UserNotification.user_id == user_id)
    if unread_only:
        q = q.where(UserNotification.read_at.is_(None))
    rows = (await db.execute(q.order_by(UserNotification.created_at.desc(), UserNotification.id.desc()).limit(limit))).scalars().all()
    unread = (await db.execute(select(func.count()).where(UserNotification.user_id == user_id, UserNotification.read_at.is_(None)))).scalar_one()
    return {"unread": unread, "items": [{"id": r.id, "kind": r.kind, "title": r.title, "body": r.body, "link": r.link,
                                         "read": r.read_at is not None, "created_at": r.created_at.isoformat()} for r in rows]}


async def mark_read(db: AsyncSession, user_id: int, ids: list[int] | None) -> int:
    from datetime import datetime, timezone
    q = update(UserNotification).where(UserNotification.user_id == user_id, UserNotification.read_at.is_(None))
    if ids is not None:
        q = q.where(UserNotification.id.in_(ids))
    res = await db.execute(q.values(read_at=datetime.now(timezone.utc)))
    return res.rowcount or 0
