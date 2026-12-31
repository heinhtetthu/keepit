from sqlalchemy import Boolean, ForeignKey, Index, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.db.tenant import WorkspaceMixin
from app.models.employee import Employee


class SharedAccount(WorkspaceMixin, Base, TimestampMixin):
    """A generic account that is nobody's own (hr@, finance@, a meeting room). It can hold
    license seats like a person, but it is not an employee: it has a responsible person instead."""
    __tablename__ = "shared_accounts"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    business_unit: Mapped[str | None] = mapped_column(String(100))
    responsible_id: Mapped[int | None] = mapped_column(ForeignKey("employees.id", ondelete="SET NULL"), index=True)
    # Many shared mailboxes work without a license; the ones that need their own are followed up.
    needs_license: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, server_default="false")
    notes: Mapped[str | None] = mapped_column(Text)

    responsible: Mapped[Employee | None] = relationship(lazy="joined")

    __table_args__ = (Index("uq_shared_accounts_email", "workspace_id", func.lower(email), unique=True),
                      Index("uq_shared_accounts_name", "workspace_id", func.lower(name), unique=True))

    @property
    def business_units(self) -> list[str]:
        """Same shape as an employee, so a seat is charged the same way."""
        return [self.business_unit] if self.business_unit else []
