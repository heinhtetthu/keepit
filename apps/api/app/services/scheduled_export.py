"""The SQL file on Telegram (Settings > Your data > Send to Telegram).

The workspace owner picks how often, which bot, which admins and a password. At that time
the worker builds the SQL file (app/services/sql_export.py), locks it in an
AES-256 ZIP with the password and sends it with that bot, then deletes it: Keepit keeps no copy. Only administrators get it, in their private
chat, checked again each time it is sent.
"""
import asyncio
import logging
import re
import zipfile
from calendar import monthrange
from datetime import datetime, timedelta, timezone
from html import escape
from pathlib import Path
from secrets import token_urlsafe
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import ConflictException, ValidationException
from app.db.session import AsyncSessionLocal, use_workspace
from app.models.data_export import DataExport, ExportSchedule
from app.models.reminder import NotificationRecipient, TelegramBot
from app.models.user import User
from app.models.workspace import Workspace
from app.services.clock import workspace_zone
from app.services.notification import TELEGRAM_MAX_FILE, TelegramNotificationProvider
from app.services.plans import effective_plan, ensure_feature, has_feature
from app.services.texts import N_, email_html, language_of, tr, workspace_language

logger = logging.getLogger("worker.data_export")

KEEP_HISTORY = timedelta(days=60)  # the result of each sending, never the file
RETRY_AFTER = (timedelta(minutes=5), timedelta(minutes=30), timedelta(hours=2))
MIN_PASSWORD = 10
NO_LONGER = N_("No longer an administrator with a working private Telegram chat")
NO_BOT = N_("The bot chosen for database copies was removed or switched off. Choose another in Settings > Your data.")
TOO_LARGE = N_("The file is over Telegram's 50 MB limit. Download it from Settings > Your data instead.")


def next_run(s: ExportSchedule, zone: str, now: datetime) -> datetime:
    """The first time after ``now`` that the schedule names, in the workspace's timezone."""
    tz = ZoneInfo(zone)
    local = now.astimezone(tz)
    day = local.date()
    for _ in range(63):
        last = monthrange(day.year, day.month)[1]
        if s.every == "day" or (s.every == "week" and day.weekday() == s.weekday) or (s.every == "month" and day.day == min(s.monthday, last)):
            at = datetime(day.year, day.month, day.day, s.hour, tzinfo=tz)
            if at > now:
                return at.astimezone(timezone.utc)
        day += timedelta(days=1)
    raise ValueError(f"Unknown schedule: {s.every}")


async def admin_chats(db: AsyncSession) -> list[NotificationRecipient]:
    """Private Telegram chats of this workspace's administrators. A private chat has the same
    number for every bot, so the chosen bot reaches them once they have pressed Start in it. Groups are left out: people who are not administrators may be in them."""
    rows = (await db.execute(select(NotificationRecipient).join(User, NotificationRecipient.user_id == User.id).where(
        NotificationRecipient.active.is_(True), User.is_superuser.is_(True), User.is_active.is_(True),
        User.invitation_pending.is_(False), User.support_for_id.is_(None), User.is_platform_admin.is_(False))
        .order_by(NotificationRecipient.display_name, NotificationRecipient.id))).scalars()
    return [r for r in rows if r.telegram_chat_id.strip().isdigit()]


async def working_bots(db: AsyncSession) -> list[TelegramBot]:
    return [b for b in (await db.execute(select(TelegramBot).where(TelegramBot.active.is_(True))
                                         .order_by(TelegramBot.name))).scalars() if b.bot_token]


async def get_schedule(db: AsyncSession, lock: bool = False) -> ExportSchedule | None:
    q = select(ExportSchedule)
    return (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()


async def schedule_out(db: AsyncSession, workspace_id: int) -> dict:
    s = await get_schedule(db)
    history = (await db.execute(select(DataExport).where(DataExport.workspace_id == workspace_id, DataExport.destination == "telegram")
                                .order_by(DataExport.created_at.desc()).limit(5))).scalars()
    return {
        "enabled": bool(s and s.enabled), "every": s.every if s else "week", "weekday": s.weekday if s else 0,
        "monthday": s.monthday if s else 1, "hour": s.hour if s else 8, "has_password": bool(s and s.password),
        "recipient_ids": s.recipient_ids if s else [], "next_run_at": s.next_run_at if s and s.enabled else None,
        "timezone": await workspace_zone(db),
        "bot_id": s.bot_id if s else None, "bots": [{"id": b.id, "name": b.name} for b in await working_bots(db)],
        "admins": [{"id": r.id, "name": r.user.name, "chat": r.display_name} for r in await admin_chats(db)],
        "history": [{"id": e.id, "status": e.status, "error": e.error, "created_at": e.created_at, "finished_at": e.finished_at,
                     "size_bytes": e.size_bytes, "deliveries": e.deliveries or []} for e in history],
    }


async def save_schedule(db: AsyncSession, user: User, data) -> None:
    """``data``: the route's ScheduleIn. The caller has checked the owner (and their password, to switch it on)."""
    s = await get_schedule(db, lock=True)
    if s is None:
        s = ExportSchedule()
        db.add(s)
    if data.enabled:
        await ensure_feature(db, user.workspace_id, "reminders")
        if data.bot_id not in {b.id for b in await working_bots(db)}:
            raise ValidationException("Choose the Telegram bot that sends the file")
        allowed = {r.id for r in await admin_chats(db)}
        chosen = [i for i in dict.fromkeys(data.recipient_ids) if i in allowed]
        if not chosen:
            raise ValidationException("Choose at least one administrator who has Telegram connected")
        if data.file_password:
            if len(data.file_password) < MIN_PASSWORD or not re.fullmatch(r"[\x21-\x7e]+", data.file_password):
                raise ValidationException("The file password needs at least 10 characters: English letters, digits and symbols, no spaces")
            s.password = data.file_password
        if not s.password:
            raise ValidationException("Set a password for the file")
        s.bot_id = data.bot_id
        s.every, s.weekday, s.monthday, s.hour, s.recipient_ids = data.every, data.weekday, data.monthday, data.hour, chosen
        s.next_run_at = next_run(s, await workspace_zone(db), datetime.now(timezone.utc))
    else:
        s.next_run_at = None
    s.enabled = data.enabled
    await db.flush()
    from app.services.audit import log_audit
    await log_audit(db, "workspace.export_schedule", "workspace", user.workspace_id, None, user_id=user.id,
                    details=f"Database copies on Telegram: every {s.every}, to {len(s.recipient_ids)} chat(s)" if s.enabled
                    else "Database copies on Telegram switched off")


async def queue_copy(db: AsyncSession, by: User | None = None) -> DataExport | None:
    """Queue one sending in the session's workspace, unless one is already on its way."""
    busy = (await db.execute(select(DataExport.id).where(DataExport.destination == "telegram",
                                                         DataExport.status.in_(("pending", "processing"))))).first()
    if busy:
        return None
    e = DataExport(id=token_urlsafe(24), requested_by_id=by.id if by else None, requested_by_name=by.name if by else "Keepit",
                   status="pending", kind="sql", destination="telegram", expires_at=datetime.now(timezone.utc) + KEEP_HISTORY)
    db.add(e)
    await db.flush()
    return e


async def send_now(db: AsyncSession, user: User) -> None:
    await ensure_feature(db, user.workspace_id, "reminders")
    s = await get_schedule(db)
    if s is None or not s.enabled:
        raise ValidationException("Switch on sending to Telegram first")
    from app.services.throttle import limit
    await limit(db, f"export-send:{user.workspace_id}", maximum=5, seconds=86400)
    if await queue_copy(db, user) is None:
        raise ConflictException("A copy is already on its way")


# ------------------------------------------------------------------ worker
async def queue_due(now: datetime | None = None) -> int:
    """Queue a copy for every workspace whose time has come."""
    now = now or datetime.now(timezone.utc)
    async with AsyncSessionLocal() as db:
        due = list((await db.execute(select(ExportSchedule.workspace_id).where(
            ExportSchedule.enabled.is_(True), ExportSchedule.next_run_at <= now))).scalars())
    queued = 0
    for ws_id in due:
        async with AsyncSessionLocal() as db, db.begin():
            await use_workspace(db, ws_id)
            s = await get_schedule(db, lock=True)
            if s is None or not s.enabled or s.next_run_at is None or s.next_run_at > now:
                continue
            s.next_run_at = next_run(s, await workspace_zone(db), now)  # once, however long the worker was stopped
            ws = await db.get(Workspace, ws_id)
            if ws.status == "active" and has_feature(effective_plan(ws), "reminders"):
                queued += await queue_copy(db) is not None
    return queued


def lock_file(src: Path, dest: Path, name: str, password: str) -> None:
    import pyzipper
    with pyzipper.AESZipFile(dest, "w", compression=zipfile.ZIP_DEFLATED, encryption=pyzipper.WZ_AES) as z:
        z.setpassword(password.encode())
        z.setencryption(pyzipper.WZ_AES, nbits=256)
        z.write(src, name)


async def send_copy(export_id: str, workspace_id: int, work: Path) -> tuple[str | None, list[dict], int | None, bool]:
    """Build the file and send it to whoever does not have it yet.
    Returns (problem, deliveries, size, worth trying again)."""
    from app.services.sql_export import write_sql
    async with AsyncSessionLocal() as db:
        await use_workspace(db, workspace_id)
        ws = await db.get(Workspace, workspace_id)
        e = await db.get(DataExport, export_id)
        s = await get_schedule(db)
        if (s is None or not s.enabled or not s.password or ws.status != "active"
                or not has_feature(effective_plan(ws), "reminders")):
            return N_("Sending to Telegram was switched off"), e.deliveries or [], None, False
        bot = next((b for b in await working_bots(db) if b.id == s.bot_id), None)
        if bot is None:
            return NO_BOT, e.deliveries or [], None, False
        token = bot.bot_token
        done = {d["recipient_id"]: d for d in e.deliveries or [] if d["ok"]}
        chats = {r.id: r for r in await admin_chats(db)}
        names = dict((await db.execute(select(NotificationRecipient.id, NotificationRecipient.display_name)
                                       .where(NotificationRecipient.id.in_(s.recipient_ids)))).all())
        todo = [(i, names.get(i, "-"), chats[i].telegram_chat_id.strip() if i in chats else None)
                for i in s.recipient_ids if i not in done]
        password, name = s.password, ws.name
        day = datetime.now(timezone.utc).astimezone(ZoneInfo(await workspace_zone(db))).strftime("%Y-%m-%d")
        caption = tr(await workspace_language(db), "Database copy of {workspace}, {day}. Open it with the file password the workspace "
                     "owner set, using 7-Zip, WinRAR or Keka.", workspace=name, day=day)
        stem = f"keepit-{ws.slug}-{day}"
        await db.rollback()
    results, size = list(done.values()), None
    if any(chat for _, _, chat in todo):
        plain, locked = work.with_suffix(".sql.tmp"), work.with_suffix(".locked.tmp")
        try:
            await write_sql(workspace_id, plain, f"{stem}.sql", 2 * 1024 ** 3)
            await asyncio.to_thread(lock_file, plain, locked, f"{stem}.sql", password)
            plain.unlink(missing_ok=True)
            size = locked.stat().st_size
            if size > TELEGRAM_MAX_FILE:
                return TOO_LARGE, results, size, False
            for rid, label, chat in todo:
                if chat is None:
                    continue
                ok, error = await TelegramNotificationProvider(token).send_document(chat, locked, f"{stem}.zip", caption)
                results.append({"recipient_id": rid, "name": label, "ok": ok, "error": error})
                async with AsyncSessionLocal() as db, db.begin():  # a restart must not send it twice
                    await use_workspace(db, workspace_id)
                    (await db.get(DataExport, export_id)).deliveries = list(results)
        finally:
            plain.unlink(missing_ok=True)
            locked.unlink(missing_ok=True)
    retry = any(not r["ok"] for r in results)
    results += [{"recipient_id": i, "name": label, "ok": False, "error": NO_LONGER} for i, label, chat in todo if chat is None]
    failed = [r for r in results if not r["ok"]]
    return (N_("Some administrators did not get the file") if failed else None), results, size, retry


async def record_sent(workspace_id: int, before: list[dict], after: list[dict]) -> None:
    had = {d["recipient_id"] for d in before if d["ok"]}
    got = [d["name"] for d in after if d["ok"] and d["recipient_id"] not in had]
    if not got:
        return
    from app.services.audit import log_audit
    async with AsyncSessionLocal() as db, db.begin():
        await use_workspace(db, workspace_id)
        await log_audit(db, "workspace.export_sent", "workspace", workspace_id, None, user_id=None,
                        details=f"Sent the SQL file on Telegram to {', '.join(got)}")


async def tell_owner_it_failed(workspace_id: int, problem: str, deliveries: list[dict]) -> None:
    """One email when a copy was given up on: a backup that quietly stops is worse than none."""
    from app.services import data_export
    from app.services.billing import keepit_workspace_id
    async with AsyncSessionLocal() as db:
        await use_workspace(db, workspace_id)
        owner = (await db.execute(select(User).where(User.is_owner.is_(True), User.is_active.is_(True),
                                                     User.invitation_pending.is_(False)))).scalars().first()
        ws = await db.get(Workspace, workspace_id)
        if owner is None:
            return
        email, name, ws_name, lang = owner.email, owner.name, ws.name, language_of(owner)
        await use_workspace(db, None)
        sender = await keepit_workspace_id(db)
    failed = [f"{d['name']}: {tr(lang, d['error'] or '')}" for d in deliveries if not d["ok"]]
    body = tr(lang, "A database copy of {workspace} could not be sent on Telegram: {problem}", workspace=ws_name, problem=tr(lang, problem))
    link = f"{get_settings().FRONTEND_URL.rstrip('/')}/settings/data"
    html = (f"<p>{tr(lang, 'Hi {name},', name=escape(name))}</p><p>{escape(body)}</p>"
            + (f"<ul>{''.join(f'<li>{escape(f)}</li>' for f in failed)}</ul>" if failed else "")
            + f"<p><a href=\"{escape(link)}\">{tr(lang, 'Open Settings')}</a></p>")
    try:
        await data_export.send_email(email, tr(lang, "A Keepit database copy was not sent"), email_html(lang, html),
                                     "\n".join([body, *failed, link]), workspace_id=sender)
    except Exception:
        logger.exception("Could not email about a copy that was not sent")
