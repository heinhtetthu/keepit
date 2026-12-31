"""Manual payment for Keepit Pro (phase 4).

The customer pays by KBZPay, Wave Pay, AYA Pay or bank transfer, uploads the
slip, and a platform admin approves it: the workspace is Pro for another year
(and restored if it was archived), with a numbered receipt. A payment keeps the
price it was submitted at, so a price change applies from the next renewal.

After Pro ends there is a grace period (plans.GRACE). When it is over and the
workspace holds more than Free allows, the whole workspace is archived: its
data is kept, but only renewing is possible until a payment is approved.
"""
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from html import escape
from io import BytesIO

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import get_settings
from app.core.exceptions import ConflictException, NotFoundException, ValidationException
from app.models.billing import Payment, PaymentMethod, PlanPrice
from app.models.user import User
from app.models.workspace import STAFF_WORKSPACE_SLUG, Workspace
from app.services import pdf_text, plans
from app.services.email import send_email
from app.services.identity import system_scope
from app.services.texts import N_, email_html, language_of, tr

METHOD_KINDS = {"kbzpay": "KBZPay", "wavepay": "Wave Pay", "ayapay": "AYA Pay", "bank": "Bank transfer"}
SLIP_TYPES = {"image/png", "image/jpeg", "image/webp", "application/pdf"}
QR_TYPES = {"image/png", "image/jpeg", "image/webp"}
MAX_SLIP = 5 * 1024 * 1024


def money(amount: int, currency: str = "MMK") -> str:
    return f"{currency} {amount:,}"


@asynccontextmanager
async def in_workspace(db: AsyncSession, workspace_id: int):
    """Write as a system job inside one workspace (e.g. its activity log), then restore."""
    from app.db.session import _apply, use_workspace
    saved = db.sync_session.info.get("rls")
    await use_workspace(db, workspace_id)
    try:
        yield
        await db.flush()  # e.g. the audit seal, while the rows are still visible
    finally:
        if saved:
            await _apply(db, saved)
        else:
            await use_workspace(db, None)


# ------------------------------------------------------------------ prices and methods
async def current_price(db: AsyncSession) -> PlanPrice:
    row = (await db.execute(select(PlanPrice).where(PlanPrice.effective_from <= func.now())
                            .order_by(PlanPrice.effective_from.desc(), PlanPrice.id.desc()).limit(1))).scalar_one_or_none()
    if row is None:
        raise ConflictException("No Pro price is set yet")
    return row


async def active_methods(db: AsyncSession) -> list[PaymentMethod]:
    return list((await db.execute(select(PaymentMethod).where(PaymentMethod.active.is_(True))
                                  .order_by(PaymentMethod.sort_order, PaymentMethod.id))).scalars())


def method_out(m: PaymentMethod) -> dict:
    return {"id": m.id, "kind": m.kind, "kind_label": METHOD_KINDS.get(m.kind, m.kind), "label": m.label,
            "account_name": m.account_name, "account_number": m.account_number, "bank_name": m.bank_name,
            "instructions": m.instructions, "has_qr": bool(m.qr_mime), "active": m.active, "sort_order": m.sort_order}


def payment_out(p: Payment, workspace_name: str | None = None) -> dict:
    out = {"id": p.id, "workspace_id": p.workspace_id, "amount": p.amount, "currency": p.currency, "years": p.years,
           "method_label": p.method_label, "reference": p.reference, "slip_name": p.slip_name, "status": p.status,
           "submitted_by_name": p.submitted_by_name, "reviewed_by_name": p.reviewed_by_name, "reviewed_at": p.reviewed_at,
           "review_note": p.review_note, "period_start": p.period_start, "period_end": p.period_end,
           "receipt_number": p.receipt_number, "created_at": p.created_at}
    if workspace_name is not None:
        out["workspace_name"] = workspace_name
    return out


# ------------------------------------------------------------------ notifications
async def _staff(db: AsyncSession) -> tuple[Workspace | None, list[User]]:
    async with system_scope(db):
        ws = (await db.execute(select(Workspace).where(Workspace.slug == STAFF_WORKSPACE_SLUG))).scalar_one_or_none()
        admins = list((await db.execute(select(User).where(
            User.workspace_id == ws.id, User.is_platform_admin.is_(True), User.support_for_id.is_(None),
            User.is_active.is_(True), User.invitation_pending.is_(False)))).scalars()) if ws else []
    return ws, admins


async def keepit_workspace_id(db: AsyncSession) -> int | None:
    """The staff workspace, whose email settings are Keepit's own sender."""
    ws, _ = await _staff(db)
    return ws.id if ws else None


async def notify_staff(db: AsyncSession, subject: str, body: str) -> None:
    """Email every platform admin and send a Telegram message through the staff
    workspace's own bots and recipients (Settings > Notifications there)."""
    ws, admins = await _staff(db)
    link = f"{get_settings().FRONTEND_URL.rstrip('/')}/platform"
    for a in admins:
        try:
            await send_email(a.email, subject, f"<p>{escape(body)}</p><p><a href=\"{escape(link)}\">Open the platform console</a></p>",
                             f"{body}\n{link}", workspace_id=ws.id if ws else None)
        except Exception:  # a failed email must not lose the payment
            pass
    if ws is None:
        return
    from app.models.reminder import NotificationRecipient
    from app.services.notification import notification_service
    async with system_scope(db):
        recipients = list((await db.execute(select(NotificationRecipient).where(
            NotificationRecipient.workspace_id == ws.id, NotificationRecipient.active.is_(True))
            .options(selectinload(NotificationRecipient.bots)))).scalars())
    message = f"<b>{escape(subject)}</b>\n\n{escape(body)}"
    for r in recipients:
        for bot in r.bots:
            if bot.active:
                try:
                    await notification_service.send("telegram", r.telegram_chat_id, message, bot.bot_token)
                except Exception:
                    pass


async def notify_workspace_admins(db: AsyncSession, workspace_id: int, subject: str, body: list[str], link_path: str = "/settings/plan",
                                  **values) -> None:
    """Email a customer's admins, each in their own language (from Keepit's sender, not the
    customer's own). ``body``: sentences marked with N_, whose {placeholders} are in ``values``."""
    staff_ws, _ = await _staff(db)
    async with system_scope(db):
        admins = list((await db.execute(select(User).where(
            User.workspace_id == workspace_id, User.is_superuser.is_(True), User.is_active.is_(True),
            User.support_for_id.is_(None), User.invitation_pending.is_(False)))).scalars())
    link = f"{get_settings().FRONTEND_URL.rstrip('/')}{link_path}"
    for a in admins:
        try:
            lang = language_of(a)
            text = " ".join(tr(lang, part, **values) for part in body)
            await send_email(a.email, tr(lang, subject),
                             email_html(lang, f"<p>{tr(lang, 'Hi {name},', name=escape(a.name))}</p><p>{escape(text)}</p>"
                                              f"<p><a href=\"{escape(link)}\">{tr(lang, 'Open Keepit')}</a></p>"),
                             f"{text}\n{link}", workspace_id=staff_ws.id if staff_ws else None)
        except Exception:
            pass


# ------------------------------------------------------------------ customer: pay
async def submit_payment(db: AsyncSession, user: User, *, method_id: int, reference: str | None,
                         file_name: str, data: bytes) -> Payment:
    ws = await db.get(Workspace, user.workspace_id)
    if ws.is_demo or ws.is_internal:
        raise ValidationException("This workspace always has every feature; there is nothing to pay.")
    method = await db.get(PaymentMethod, method_id)
    if method is None or not method.active:
        raise ValidationException("Choose one of the payment methods shown")
    if not data or len(data) > MAX_SLIP:
        raise ValidationException("The slip must be a file of up to 5 MB")
    from app.services.uploads import real_type
    mime = real_type(data)  # staff open the slip, so never trust the type the browser claimed
    if mime not in SLIP_TYPES:
        raise ValidationException("Upload the slip as a PNG, JPG, WebP image or a PDF")
    await plans.lock_workspace(db, ws.id)  # two slips sent at once: the second sees the first
    pending = (await db.execute(select(Payment.id).where(Payment.workspace_id == ws.id, Payment.status == "pending"))).first()
    if pending:
        raise ConflictException("A payment is already waiting for review. Cancel it first to send a different slip.")
    price = await current_price(db)
    p = Payment(amount=price.amount, currency=price.currency, years=1, method_id=method.id, method_label=method.label,
                reference=(reference or "").strip()[:100] or None, slip_data=data, slip_mime=mime,
                slip_name=(file_name or "slip")[:255], submitted_by_id=user.id, submitted_by_name=user.name)
    db.add(p)
    await db.flush()
    from app.services.audit import log_audit
    await log_audit(db, "billing.payment_submit", "payment", p.id, money(p.amount, p.currency), user_id=user.id,
                    details=f"Paid by {method.label}" + (f", reference {p.reference}" if p.reference else ""))
    await notify_staff(db, f"New Keepit Pro payment: {ws.name}",
                       f"{ws.name} sent a {money(p.amount, p.currency)} payment by {method.label}"
                       + (f" (reference {p.reference})" if p.reference else "") + ". It is waiting for your review.")
    return p


async def cancel_payment(db: AsyncSession, user: User, payment_id: int) -> Payment:
    p = await db.get(Payment, payment_id)
    if p is None or p.workspace_id != user.workspace_id:
        raise NotFoundException("Payment not found")
    if p.status != "pending":
        raise ConflictException("Only a payment waiting for review can be cancelled")
    p.status = "cancelled"
    from app.services.audit import log_audit
    await log_audit(db, "billing.payment_cancel", "payment", p.id, money(p.amount, p.currency), user_id=user.id)
    return p


# ------------------------------------------------------------------ staff: review
async def approve(db: AsyncSession, staff: User, payment_id: int, note: str | None = None) -> Payment:
    async with system_scope(db):
        p = (await db.execute(select(Payment).where(Payment.id == payment_id).with_for_update())).scalar_one_or_none()
        if p is None:
            raise NotFoundException("Payment not found")
        if p.status != "pending":
            raise ConflictException(f"This payment is already {p.status}")
        ws = (await db.execute(select(Workspace).where(Workspace.id == p.workspace_id).with_for_update())).scalar_one()
        now = datetime.now(timezone.utc)
        # A renewal continues from the current end date; a late one starts today.
        start = ws.plan_expires_at if ws.plan == plans.PRO and ws.plan_expires_at and ws.plan_expires_at > now else now
        end = _add_years(start, p.years)
        seq = (await db.execute(text("SELECT nextval('receipt_number_seq')"))).scalar()
        p.status, p.reviewed_by_name, p.reviewed_at, p.review_note = "approved", staff.name, now, (note or "").strip() or None
        p.period_start, p.period_end = start, end
        p.receipt_number = f"KP-{now.year}-{seq:05d}"
        restored = ws.status == "archived"
        ws.plan, ws.plan_expires_at, ws.renewal_notice = plans.PRO, end, None
        if ws.status == "archived":
            ws.status, ws.archived_at, ws.status_reason = "active", None, None
        await db.flush()
    async with in_workspace(db, ws.id):
        from app.services.audit import log_audit
        await log_audit(db, "billing.payment_approve", "payment", p.id, p.receipt_number, user_id=None,
                        details=f"Keepit approved {money(p.amount, p.currency)}; Pro until {end.date().isoformat()}"
                                + ("; workspace restored" if restored else ""))
    await notify_workspace_admins(db, ws.id, N_("Keepit Pro is active"),
                                  [N_("Your payment of {amount} was approved (receipt {receipt})."), N_("{workspace} is on Keepit Pro until {day}."),
                                   *([N_("Your workspace and all its data are back.")] if restored else [])],
                                  amount=money(p.amount, p.currency), receipt=p.receipt_number, workspace=ws.name, day=end.date().isoformat())
    return p


async def reject(db: AsyncSession, staff: User, payment_id: int, reason: str) -> Payment:
    reason = (reason or "").strip()
    if len(reason) < 3:
        raise ValidationException("Tell the customer why the payment was not accepted")
    async with system_scope(db):
        p = (await db.execute(select(Payment).where(Payment.id == payment_id).with_for_update())).scalar_one_or_none()
        if p is None:
            raise NotFoundException("Payment not found")
        if p.status != "pending":
            raise ConflictException(f"This payment is already {p.status}")
        p.status, p.reviewed_by_name, p.reviewed_at, p.review_note = "rejected", staff.name, datetime.now(timezone.utc), reason
        await db.flush()
    async with in_workspace(db, p.workspace_id):
        from app.services.audit import log_audit
        await log_audit(db, "billing.payment_reject", "payment", p.id, money(p.amount, p.currency), user_id=None,
                        details=f"Keepit did not accept the payment: {reason}")
    await notify_workspace_admins(db, p.workspace_id, N_("Your Keepit payment needs attention"),
                                  [N_("We could not accept your payment of {amount}: {reason}."),
                                   N_("You can send a new slip from Settings > Plan & usage.")],
                                  amount=money(p.amount, p.currency), reason=reason)
    return p


def _add_years(d: datetime, years: int) -> datetime:
    try:
        return d.replace(year=d.year + years)
    except ValueError:  # 29 February
        return d.replace(year=d.year + years, day=28)


# ------------------------------------------------------------------ receipt
def receipt_pdf(p: Payment, ws: Workspace) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm, topMargin=20 * mm, bottomMargin=20 * mm,
                            title=f"Receipt {p.receipt_number}")
    st = getSampleStyleSheet()
    d = lambda v: v.date().isoformat() if v else ""  # noqa: E731
    rows = [
        ["Receipt number", p.receipt_number or ""],
        ["Date", d(p.reviewed_at)],
        ["Billed to", pdf_text.cell(ws.name, 10, max_width=110 * mm)],
        ["Description", f"Keepit Pro, {p.years} year{'s' if p.years != 1 else ''}"],
        ["Service period", f"{d(p.period_start)} to {d(p.period_end)}"],
        ["Paid by", pdf_text.cell(p.method_label + (f" (reference {p.reference})" if p.reference else ""), 10, max_width=110 * mm)],
        ["Amount paid", money(p.amount, p.currency)],
    ]
    table = Table(rows, colWidths=[45 * mm, 115 * mm])
    table.setStyle(TableStyle([
        ("FONT", (0, 0), (-1, -1), "Helvetica", 10),
        ("FONT", (0, 0), (0, -1), "Helvetica-Bold", 10),
        ("FONT", (0, -1), (-1, -1), "Helvetica-Bold", 12),
        ("LINEBELOW", (0, 0), (-1, -2), 0.25, colors.lightgrey),
        ("LINEABOVE", (0, -1), (-1, -1), 1, colors.black),
        ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    doc.build([
        Paragraph(f"{escape(get_settings().APP_NAME)}", st["Title"]),
        Paragraph("Payment receipt", st["Heading2"]),
        Spacer(1, 6 * mm), table, Spacer(1, 10 * mm),
        Paragraph("Thank you. This receipt confirms the payment above was received and approved.", st["Normal"]),
    ])
    return buf.getvalue()


# ------------------------------------------------------------------ worker: renewals, grace, archive
async def run_billing_cycle(db: AsyncSession) -> dict:
    """Once per worker cycle (system context): workspaces closed by their owner (a
    reminder before deletion, then deletion for good once delete_after has passed),
    renewal notices, the end of Pro, and archiving workspaces that are over the Free
    limits after the grace period."""
    now = datetime.now(timezone.utc)
    done = {"notices": 0, "archived": 0, "deleted": 0}
    from app.services import closure
    done["deleted"] = await closure.run_closures(db, now)
    wss = list((await db.execute(select(Workspace).where(
        Workspace.plan == plans.PRO, Workspace.plan_expires_at.is_not(None), Workspace.is_demo.is_(False),
        Workspace.is_internal.is_(False), Workspace.status.notin_(("suspended", "closed"))))).scalars())
    for ws in wss:
        exp = ws.plan_expires_at
        day = exp.date().isoformat()
        if now >= exp + plans.GRACE:
            if ws.status == "archived":
                continue
            over = plans.over_free_limits(await plans.usage(db, ws.id), await plans.free_limits(db))
            if over:
                ws.status, ws.archived_at = "archived", now
                ws.status_reason = "Keepit Pro ended and the workspace holds more than the Free plan allows."
                tag, subject = f"archived:{day}", N_("Your Keepit workspace is archived")
                body = [N_("Keepit Pro for {workspace} ended on {day} and was not renewed. Your workspace holds more than the "
                           "Free plan allows, so it is archived: all your data is kept safely, but it cannot be used until you renew. "
                           "Renewing restores everything at once.")]
                done["archived"] += 1
            else:
                tag, subject = f"free:{day}", N_("Your Keepit workspace is on the Free plan")
                body = [N_("Keepit Pro for {workspace} ended on {day}. The workspace is now on the Free plan; renew any time to unlock everything.")]
        elif now >= exp:
            tag, subject = f"ended:{day}", N_("Keepit Pro has ended: renew within 7 days")
            body = [N_("Keepit Pro for {workspace} ended on {day}. Everything keeps working for 7 more days. "
                       "Renew before then to avoid losing Pro features; a workspace over the Free limits is archived until it is renewed.")]
        elif now >= exp - timedelta(days=7):
            tag, subject = f"7d:{day}", N_("Keepit Pro ends in a week")
            body = [N_("Keepit Pro for {workspace} ends on {day}. Renew now to keep everything working.")]
        elif now >= exp - timedelta(days=30):
            tag, subject = f"30d:{day}", N_("Keepit Pro ends in 30 days")
            body = [N_("Keepit Pro for {workspace} ends on {day}. You can renew from Settings > Plan & usage.")]
        else:
            continue
        if ws.renewal_notice == tag:
            continue
        ws.renewal_notice = tag
        await db.flush()
        if tag.startswith("archived"):
            async with in_workspace(db, ws.id):
                from app.services.audit import log_audit
                await log_audit(db, "workspace.archive", "workspace", ws.id, ws.name, user_id=None, details=ws.status_reason)
        await notify_workspace_admins(db, ws.id, subject, body, workspace=ws.name, day=day)
        done["notices"] += 1
    return done
