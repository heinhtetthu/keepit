"""Closing a workspace (Settings > Your data).

The owner confirms with their password. The workspace closes at once (status
"closed": nobody can use it, reminders stop) and is deleted for good RETENTION
later by the billing worker (run_closures, called from billing.run_billing_cycle).
Until then the owner can reopen it from the closed-workspace screen and still
download an export. Keepit staff can also reactivate it from the console.

Deletion removes the workspace row; every company table cascades from it
(WorkspaceMixin). Uploaded document files and export files are removed first.
Approved payments are financial records: before deletion their receipt lines
are written to the staff workspace's activity log, which is kept.
"""
import logging
from datetime import datetime, timedelta, timezone
from html import escape

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import ConflictException, ForbiddenException, ValidationException
from app.core.security import verify_password
from app.models.user import User
from app.models.workspace import Workspace
from app.services.data_export import ensure_owner
from app.services.email import send_email
from app.services.identity import system_scope

logger = logging.getLogger("worker.closure")

RETENTION = timedelta(days=30)
REMINDER = timedelta(days=3)


def closure_out(ws: Workspace) -> dict:
    return {"status": ws.status, "closed_at": ws.closed_at, "closed_by_name": ws.closed_by_name, "delete_after": ws.delete_after}


async def _locked(db: AsyncSession, workspace_id: int) -> Workspace:
    return (await db.execute(select(Workspace).where(Workspace.id == workspace_id).with_for_update()
                             .execution_options(populate_existing=True))).scalar_one()


async def close_workspace(db: AsyncSession, user: User, password: str) -> Workspace:
    ensure_owner(user)
    from app.services.throttle import limit
    await limit(db, f"step-up:{user.id}", maximum=10)
    me = (await db.execute(select(User).where(User.id == user.id).execution_options(populate_existing=True))).scalar_one()
    if not verify_password(password or "", me.hashed_password):
        raise ForbiddenException("That password is not right")
    async with system_scope(db):
        ws = await _locked(db, user.workspace_id)
        if ws.is_demo or ws.is_internal:
            raise ValidationException("This workspace can't be closed")
        if ws.status == "closed":
            raise ConflictException("This workspace is already closed")
        if ws.status == "suspended":
            raise ConflictException("A suspended workspace can't be closed here. Contact Keepit support.")
        now = datetime.now(timezone.utc)
        ws.status, ws.status_reason = "closed", f"Closed by {user.name}"
        ws.closed_at, ws.closed_by_name, ws.delete_after, ws.renewal_notice = now, user.name, now + RETENTION, None
        await db.flush()
    from app.services.audit import log_audit
    await log_audit(db, "workspace.close", "workspace", ws.id, ws.name, user_id=user.id,
                    details=f"Closed by the owner; deleted for good after {ws.delete_after.date().isoformat()} unless reopened")
    from app.services.billing import notify_workspace_admins
    await notify_workspace_admins(
        db, ws.id, "Your Keepit workspace is closed",
        f"{user.name} closed {ws.name}. Nobody can use it now, and reminders have stopped. All its data will be deleted for good "
        f"on {ws.delete_after.date().isoformat()}. Until then the owner can sign in and reopen it, or download an export of everything.",
        link_path="/")
    return ws


async def reopen_workspace(db: AsyncSession, user: User) -> Workspace:
    ensure_owner(user)
    async with system_scope(db):
        ws = await _locked(db, user.workspace_id)
        if ws.status != "closed":
            raise ConflictException("This workspace is not closed")
        if ws.delete_after and ws.delete_after <= datetime.now(timezone.utc):
            raise ConflictException("This workspace is being deleted and can no longer be reopened")
        ws.status, ws.status_reason, ws.closed_at, ws.closed_by_name, ws.delete_after, ws.renewal_notice = "active", None, None, None, None, None
        await db.flush()
    from app.services.audit import log_audit
    await log_audit(db, "workspace.reopen", "workspace", ws.id, ws.name, user_id=user.id, details="Reopened by the owner")
    from app.services.billing import notify_workspace_admins
    await notify_workspace_admins(db, ws.id, "Your Keepit workspace is open again",
                                  f"{user.name} reopened {ws.name}. Everything is back, exactly as it was.", link_path="/")
    return ws


# ------------------------------------------------------------------ worker
async def run_closures(db: AsyncSession, now: datetime | None = None) -> int:
    """System context, once per worker cycle: a reminder a few days before
    deletion, then deletion of every closed workspace whose time is up."""
    now = now or datetime.now(timezone.utc)
    from app.services.billing import notify_workspace_admins
    soon = list((await db.execute(select(Workspace).where(
        Workspace.status == "closed", Workspace.delete_after.is_not(None),
        Workspace.delete_after > now, Workspace.delete_after <= now + REMINDER))).scalars())
    for ws in soon:
        tag = f"deleting:{ws.delete_after.date().isoformat()}"
        if ws.renewal_notice == tag:
            continue
        ws.renewal_notice = tag
        await db.flush()
        await notify_workspace_admins(
            db, ws.id, "Your closed Keepit workspace will be deleted soon",
            f"{ws.name} was closed and will be deleted for good on {ws.delete_after.date().isoformat()}. "
            "To keep it, sign in as the owner and reopen it before then, or download an export of everything.", link_path="/")
    due = list((await db.execute(select(Workspace).where(
        Workspace.status == "closed", Workspace.delete_after.is_not(None), Workspace.delete_after <= now,
        Workspace.is_demo.is_(False), Workspace.is_internal.is_(False)))).scalars())
    deleted = 0
    for ws in due:
        try:
            async with db.begin_nested():
                await delete_workspace(db, ws)
            deleted += 1
        except Exception:
            logger.exception("Could not delete closed workspace %s", ws.id)
    return deleted


async def delete_workspace(db: AsyncSession, ws: Workspace) -> None:
    """Delete a workspace and everything in it, for good (system context)."""
    from app.models.billing import Payment
    from app.models.data_export import DataExport
    from app.models.document import Document
    from app.services import data_export
    from app.services.billing import keepit_workspace_id, money
    from app.services.documents.storage import get_storage

    ws_id, name, slug = ws.id, ws.name, ws.slug
    admins = [(u.email, u.name) for u in (await db.execute(select(User).where(
        User.workspace_id == ws_id, User.is_superuser.is_(True), User.is_active.is_(True),
        User.support_for_id.is_(None), User.invitation_pending.is_(False)))).scalars()]
    receipts = [f"{p.receipt_number}: {money(p.amount, p.currency)}, {p.period_start.date().isoformat() if p.period_start else ''}"
                f" to {p.period_end.date().isoformat() if p.period_end else ''}, {p.method_label}"
                + (f" (reference {p.reference})" if p.reference else "")
                for p in (await db.execute(select(Payment).where(Payment.workspace_id == ws_id, Payment.status == "approved")
                                           .order_by(Payment.id))).scalars()]
    keys = list((await db.execute(select(Document.storage_key).where(Document.workspace_id == ws_id))).scalars())
    exports = list((await db.execute(select(DataExport.id).where(DataExport.workspace_id == ws_id))).scalars())
    await db.execute(delete(Workspace).where(Workspace.id == ws_id))
    await db.flush()
    storage = get_storage()
    for key in keys:
        try:
            await storage.delete(key)
        except Exception:
            logger.warning("Could not delete document file %s of workspace %s", key, ws_id)
    for export_id in exports:
        data_export.artifact_path(export_id).unlink(missing_ok=True)

    staff_id = await keepit_workspace_id(db)
    if staff_id:
        from app.services.audit import log_audit
        from app.services.billing import in_workspace
        async with in_workspace(db, staff_id):
            await log_audit(db, "platform.workspace_delete", "workspace", ws_id, name, user_id=None,
                            details=f"Closed by its owner and deleted for good (slug {slug})."
                                    + (" Billing records kept: " + "; ".join(receipts) if receipts else " No payments."))
    link = f"{get_settings().FRONTEND_URL.rstrip('/')}/signup"
    for email, person in admins:
        try:
            body = f"{name} was closed 30 days ago and has now been deleted for good, with all its data. Thank you for using Keepit."
            await send_email(email, "Your Keepit workspace has been deleted",
                             f"<p>Hi {escape(person)},</p><p>{escape(body)}</p><p>You are welcome back any time: "
                             f"<a href=\"{escape(link)}\">create a new workspace</a>.</p>", f"{body}\n{link}", workspace_id=staff_id)
        except Exception:
            pass
