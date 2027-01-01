from datetime import datetime

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin
from app.db.encrypted import EncryptedText
from app.db.tenant import WorkspaceMixin


class DataExport(WorkspaceMixin, Base, TimestampMixin):
    """A copy of the whole workspace (Settings > Your data), built by the worker
    (app/services/data_export.py): a file the owner downloads, kept encrypted until
    expires_at, or an SQL file sent to admins on Telegram, which is not kept."""
    __tablename__ = "data_exports"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    requested_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    requested_by_name: Mapped[str] = mapped_column(String(255), nullable=False)
    # pending | processing | ready | failed
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending", server_default="pending", index=True)
    error: Mapped[str | None] = mapped_column(Text)
    claim_token: Mapped[str | None] = mapped_column(String(64))
    leased_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    size_bytes: Mapped[int | None] = mapped_column(BigInteger)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # zip (spreadsheets, JSON and the uploaded files) | sql (app/services/sql_export.py)
    kind: Mapped[str] = mapped_column(String(10), nullable=False, default="zip", server_default="zip")
    # download | telegram (app/services/scheduled_export.py)
    destination: Mapped[str] = mapped_column(String(20), nullable=False, default="download", server_default="download")
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    # Telegram only: [{"recipient_id", "name", "ok", "error"}], so a retry skips who already has it.
    deliveries: Mapped[list | None] = mapped_column(JSONB)


class ExportSchedule(WorkspaceMixin, Base, TimestampMixin):
    """When the SQL file goes to which admins on Telegram. One per workspace, set by its owner."""
    __tablename__ = "export_schedules"
    __table_args__ = (UniqueConstraint("workspace_id", name="uq_export_schedules_workspace"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    every: Mapped[str] = mapped_column(String(10), nullable=False, default="week", server_default="week")  # day | week | month
    weekday: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")  # 0 = Monday
    monthday: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")  # 31 = the last day
    hour: Mapped[int] = mapped_column(Integer, nullable=False, default=8, server_default="8")  # in the workspace's timezone
    password: Mapped[str | None] = mapped_column(EncryptedText())
    # The bot that sends it. Empty once that bot is removed: nothing is sent until the owner picks another.
    bot_id: Mapped[int | None] = mapped_column(ForeignKey("telegram_bots.id", ondelete="SET NULL", name="fk_export_schedules_bot_id"))
    recipient_ids: Mapped[list] = mapped_column(JSONB, nullable=False, default=list, server_default="[]")
    next_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
