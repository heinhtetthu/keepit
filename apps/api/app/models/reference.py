from sqlalchemy import ForeignKey, Index, Integer, String, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin
from app.db.tenant import WorkspaceMixin
from app.db.legacy import LegacyMixin, legacy_unique

REFERENCE_KINDS = ("brand", "asset_type", "location", "region", "vendor", "write_off_reason")
# Lists whose values can sit inside each other: Head Office > IT Cabinet > First drawer.
LAYERED_KINDS = ("location", "region")
LAYER = " > "


class ReferenceItem(WorkspaceMixin, Base, TimestampMixin, LegacyMixin):
    """Admin-managed lookup lists (brands, asset types, locations, regions, vendors, write-off reasons).
    Assets and employees store a layered value as its whole path ("Head Office > IT Cabinet").
    Departments are the shared `business_units` table."""
    __tablename__ = "reference_items"
    __table_args__ = (Index("uq_reference_kind_name", "workspace_id", "kind", text("coalesce(parent_id, 0)"), "name", unique=True), legacy_unique("reference_items"))

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("reference_items.id", ondelete="CASCADE"), index=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    # Vendor contact person / phone / email / categories live here.
    meta: Mapped[dict] = mapped_column(JSONB, default=dict, server_default="{}", nullable=False)
