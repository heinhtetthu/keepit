from sqlalchemy import Boolean, Column, ForeignKey, Index, String, Table, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.db.tenant import CURRENT_WORKSPACE, WorkspaceMixin
from app.models.employee import Employee

# Who looks after an account: any number of employees.
shared_account_responsible = Table(
    "shared_account_responsible",
    Base.metadata,
    Column("shared_account_id", ForeignKey("shared_accounts.id", ondelete="CASCADE"), primary_key=True),
    Column("employee_id", ForeignKey("employees.id", ondelete="CASCADE"), primary_key=True, index=True),
    Column("workspace_id", ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True, server_default=CURRENT_WORKSPACE),
)


class SharedAccount(WorkspaceMixin, Base, TimestampMixin):
    """A generic account that is nobody's own (hr@, finance@, a meeting room). It can hold
    license seats like a person, but it is not an employee: it has responsible people instead."""
    __tablename__ = "shared_accounts"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    business_unit: Mapped[str | None] = mapped_column(String(100))
    # Many shared mailboxes work without a license; the ones that need their own are followed up.
    needs_license: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, server_default="false")
    notes: Mapped[str | None] = mapped_column(Text)

    responsible: Mapped[list[Employee]] = relationship(secondary=shared_account_responsible, lazy="selectin", order_by=Employee.name)

    __table_args__ = (Index("uq_shared_accounts_email", "workspace_id", func.lower(email), unique=True),
                      Index("uq_shared_accounts_name", "workspace_id", func.lower(name), unique=True))

    @property
    def business_units(self) -> list[str]:
        """Same shape as an employee, so a seat is charged the same way."""
        return [self.business_unit] if self.business_unit else []
