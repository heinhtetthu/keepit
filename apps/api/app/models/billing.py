"""Manual payment (phase 4) and Keepit staff support access (phase 5).

Platform tables (prices, payment methods, support access) belong to Keepit, not
to a customer: they have no workspace_id and only the API decides who sees them.
Payments are a customer's (workspace-owned, row-level security).
"""
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, LargeBinary, Sequence, String, Text, text
from sqlalchemy.orm import Mapped, deferred, mapped_column

from app.db.base import Base, TimestampMixin
from app.db.tenant import WorkspaceMixin


class PlanPrice(Base):
    """Pro's yearly price over time. A payment keeps the price it was submitted at,
    so a change applies from the next payment (the next renewal)."""
    __tablename__ = "plan_prices"

    id: Mapped[int] = mapped_column(primary_key=True)
    amount: Mapped[int] = mapped_column(Integer, nullable=False)  # whole MMK
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="MMK", server_default="MMK")
    effective_from: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=text("now()"))
    note: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"), nullable=False)


class PaymentMethod(Base, TimestampMixin):
    """Where customers pay: KBZPay, Wave Pay, AYA Pay (QR codes) or a bank transfer."""
    __tablename__ = "payment_methods"

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)  # kbzpay | wavepay | ayapay | bank
    label: Mapped[str] = mapped_column(String(100), nullable=False)
    account_name: Mapped[str | None] = mapped_column(String(255))
    account_number: Mapped[str | None] = mapped_column(String(100))
    bank_name: Mapped[str | None] = mapped_column(String(255))
    instructions: Mapped[str | None] = mapped_column(Text)
    qr_data: Mapped[bytes | None] = deferred(mapped_column(LargeBinary))
    qr_mime: Mapped[str | None] = mapped_column(String(100))
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")


# Receipt numbers (KP-YYYY-NNNNN) count across all workspaces.
receipt_number_seq = Sequence("receipt_number_seq", metadata=Base.metadata)


class Payment(WorkspaceMixin, Base):
    """A customer's payment for Pro: the slip they uploaded and Keepit's review."""
    __tablename__ = "payments"

    id: Mapped[int] = mapped_column(primary_key=True)
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="MMK", server_default="MMK")
    years: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    method_id: Mapped[int | None] = mapped_column(ForeignKey("payment_methods.id", ondelete="SET NULL"))
    method_label: Mapped[str] = mapped_column(String(100), nullable=False)
    reference: Mapped[str | None] = mapped_column(String(100))
    slip_data: Mapped[bytes] = deferred(mapped_column(LargeBinary, nullable=False))
    slip_mime: Mapped[str] = mapped_column(String(100), nullable=False)
    slip_name: Mapped[str] = mapped_column(String(255), nullable=False)
    # pending | approved | rejected | cancelled
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending", server_default="pending", index=True)
    submitted_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    submitted_by_name: Mapped[str | None] = mapped_column(String(255))
    reviewed_by_name: Mapped[str | None] = mapped_column(String(255))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_note: Mapped[str | None] = mapped_column(Text)
    period_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    receipt_number: Mapped[str | None] = mapped_column(String(30), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"), nullable=False)


class SupportAccess(Base):
    """A Keepit staff member working inside a customer's workspace, with the reason
    they gave. The customer sees each visit in their activity log."""
    __tablename__ = "support_access"

    id: Mapped[int] = mapped_column(primary_key=True)
    staff_user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    workspace_id: Mapped[int] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    support_user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
