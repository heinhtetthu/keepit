from datetime import datetime

from sqlalchemy import Boolean, DateTime, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin

# The workspace that existed before multi-tenancy (kept as the demo environment).
DEMO_WORKSPACE_ID = 1
# Keepit's own internal workspace, home of the platform admins (Keepit staff).
STAFF_WORKSPACE_SLUG = "keepit-staff"


class Workspace(Base, TimestampMixin):
    """One customer company. Every company-owned row carries its workspace_id,
    and Postgres row-level security keeps workspaces apart (app/db/rls.py)."""
    __tablename__ = "workspaces"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(63), unique=True, nullable=False, index=True)
    # free | pro. Pro unlocks every feature until plan_expires_at.
    plan: Mapped[str] = mapped_column(String(20), nullable=False, default="free", server_default="free")
    plan_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # active | archived (Pro ended, grace over, over the Free limits: kept, unusable until renewed)
    # | suspended (by Keepit staff) | closed (by its owner: kept until delete_after, then the
    # billing worker deletes it for good; the owner can reopen it until then). Only active workspaces can be used.
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active", server_default="active")
    status_reason: Mapped[str | None] = mapped_column(Text)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The last renewal notice sent ("30d:<expiry>", "7d:...", "ended:...", "archived:..."), so none repeats.
    renewal_notice: Mapped[str | None] = mapped_column(String(60))
    # Must this workspace's admins use an authenticator? Only counts while the server asks for it
    # (REQUIRE_ADMIN_MFA); Keepit staff switch it per workspace in the platform console.
    admin_mfa_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    # Internal to Keepit (the staff workspace): never a customer, never billed.
    is_internal: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    # Terms of Service / Privacy Policy version the owner accepted at sign-up, and when (app/core/legal.py).
    terms_version: Mapped[str | None] = mapped_column(String(20))
    terms_accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Closed by its owner (Settings > Your data): when, by whom, and when it is deleted for good.
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_by_name: Mapped[str | None] = mapped_column(String(255))
    delete_after: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
