from datetime import date
from decimal import Decimal

from sqlalchemy import Date, ForeignKey, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin
from app.db.tenant import WorkspaceMixin


class ExchangeRate(WorkspaceMixin, Base, TimestampMixin):
    """One day's rate for one currency: how many units of `base_currency`
    1 unit of `currency` is worth on `rate_date`. The latest entry on or
    before a date is the rate for that date."""
    __tablename__ = "exchange_rates"
    __table_args__ = (UniqueConstraint("workspace_id", "currency", "base_currency", "rate_date", name="uq_exchange_rate_day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    currency: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    base_currency: Mapped[str] = mapped_column(String(10), nullable=False)
    rate: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    rate_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    note: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
