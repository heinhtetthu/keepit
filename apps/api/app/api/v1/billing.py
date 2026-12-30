"""Paying for Keepit Pro (customer side). See app/services/billing.py.

Everyone in the workspace can see the price, the payment methods and the
payment history; only workspace admins send or cancel a payment. These routes
stay open when a workspace is archived, so it can be renewed.
"""
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer

from app.api.deps import get_current_user, require_superuser
from app.core.exceptions import NotFoundException
from app.db.session import get_db
from app.models.billing import Payment, PaymentMethod
from app.models.workspace import Workspace
from app.services import billing

router = APIRouter(prefix="/billing", tags=["billing"])
DB = Depends(get_db, scope="function")


@router.get("")
async def overview(db: AsyncSession = DB, user=Depends(get_current_user)):
    """The Pro price, how to pay, and this workspace's payments (newest first)."""
    price = await billing.current_price(db)
    payments = (await db.execute(select(Payment).where(Payment.workspace_id == user.workspace_id)
                                 .order_by(Payment.created_at.desc()))).scalars()
    return {
        "price": {"amount": price.amount, "currency": price.currency, "effective_from": price.effective_from},
        "methods": [billing.method_out(m) for m in await billing.active_methods(db)],
        "payments": [billing.payment_out(p) for p in payments],
        "can_pay": bool(user.is_superuser),
    }


@router.get("/methods/{method_id}/qr")
async def method_qr(method_id: int, db: AsyncSession = DB, _=Depends(get_current_user)):
    m = (await db.execute(select(PaymentMethod).where(PaymentMethod.id == method_id, PaymentMethod.active.is_(True))
                          .options(undefer(PaymentMethod.qr_data)))).scalar_one_or_none()
    if m is None or not m.qr_data:
        raise NotFoundException("No QR code for this payment method")
    return Response(m.qr_data, media_type=m.qr_mime, headers={"Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff"})


@router.post("/payments", status_code=201)
async def submit(method_id: int = Form(...), reference: str | None = Form(None, max_length=100),
                 slip: UploadFile = File(...), db: AsyncSession = DB, user=Depends(require_superuser)):
    """Send a payment slip for review (one at a time)."""
    data = await slip.read(billing.MAX_SLIP + 1)
    p = await billing.submit_payment(db, user, method_id=method_id, reference=reference, file_name=slip.filename or "slip", data=data)
    return billing.payment_out(p)


@router.post("/payments/{payment_id}/cancel")
async def cancel(payment_id: int, db: AsyncSession = DB, user=Depends(require_superuser)):
    return billing.payment_out(await billing.cancel_payment(db, user, payment_id))


async def _own(db: AsyncSession, user, payment_id: int, *, slip: bool = False) -> Payment:
    q = select(Payment).where(Payment.id == payment_id, Payment.workspace_id == user.workspace_id)
    if slip:
        q = q.options(undefer(Payment.slip_data))
    p = (await db.execute(q)).scalar_one_or_none()
    if p is None:
        raise NotFoundException("Payment not found")
    return p


@router.get("/payments/{payment_id}/slip")
async def slip_file(payment_id: int, db: AsyncSession = DB, user=Depends(require_superuser)):
    p = await _own(db, user, payment_id, slip=True)
    return Response(p.slip_data, media_type=p.slip_mime,
                    headers={"Content-Disposition": f"inline; filename*=UTF-8''{quote(p.slip_name)}", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


@router.get("/payments/{payment_id}/receipt")
async def receipt(payment_id: int, db: AsyncSession = DB, user=Depends(get_current_user)):
    p = await _own(db, user, payment_id)
    if p.status != "approved":
        raise NotFoundException("A receipt is made once the payment is approved")
    ws = await db.get(Workspace, p.workspace_id)
    return Response(billing.receipt_pdf(p, ws), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{p.receipt_number}.pdf"'})
