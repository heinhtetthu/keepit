"""One Trash for everything that can be restored: records, assets, documents and borrow entries."""
from datetime import timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, literal, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import has_permission, require_any_permission
from app.core.config import get_settings
from app.db.session import get_db
from app.models.asset import Asset, AssetBorrow
from app.models.document import Document
from app.models.record import Record
from app.models.record_type import RecordType
from app.services import access as access_service

router = APIRouter(prefix="/trash", tags=["trash"])
DB = Depends(get_db, scope="function")

VIEW = {"record": "record.view", "asset": "asset.view", "document": "document.view", "borrow": "itlog.view"}


@router.get("")
async def list_trash(page: int = Query(1, ge=1), page_size: int = Query(100, ge=1, le=200),
                     db: AsyncSession = DB, user=Depends(require_any_permission(*VIEW.values()))):
    """Everything deleted that the caller may see, newest first."""
    can = {kind for kind, perm in VIEW.items() if has_permission(user, perm)}
    parts = []
    if "record" in can:
        q = (select(literal("record").label("kind"), Record.id.label("id"), Record.name.label("name"), RecordType.name.label("type"),
                    Record.deleted_at.label("deleted_at"))
             .join(RecordType, RecordType.id == Record.record_type_id).where(Record.deleted_at.is_not(None), Record.archived.is_(False)))
        allowed = await access_service.allowed_type_ids(db, user)
        parts.append(q if allowed is None else q.where(Record.record_type_id.in_(allowed)))
    if "asset" in can:
        made = func.concat_ws(" ", func.nullif(Asset.brand, ""), func.nullif(Asset.model, ""))
        kind = func.coalesce(func.nullif(Asset.other_type_name, ""), Asset.asset_type)
        serial = func.coalesce(" (" + func.nullif(Asset.serial_number, "") + ")", "")
        parts.append(select(literal("asset"), Asset.id, func.coalesce(func.nullif(made, ""), kind) + serial, kind, Asset.deleted_at)
                     .where(Asset.deleted_at.is_not(None)))
    if "document" in can:
        parts.append(select(literal("document"), Document.id, Document.title, Document.category, Document.deleted_at)
                     .where(Document.deleted_at.is_not(None)))
    if "borrow" in can:
        parts.append(select(literal("borrow"), AssetBorrow.id, AssetBorrow.item_name + " → " + AssetBorrow.borrower_name,
                            literal("Borrow entry"), AssetBorrow.deleted_at).where(AssetBorrow.deleted_at.is_not(None)))
    trash = union_all(*parts).subquery()
    total = (await db.execute(select(func.count()).select_from(trash))).scalar_one()
    rows = (await db.execute(select(trash).order_by(trash.c.deleted_at.desc(), trash.c.kind, trash.c.id)
                             .offset((page - 1) * page_size).limit(page_size))).all()
    days = get_settings().DELETED_RECORD_RETENTION_DAYS
    return {"items": [{"kind": r.kind, "id": r.id, "name": r.name, "type": r.type, "deleted_at": r.deleted_at,
                       # Only records can be deleted for good, by a System Admin.
                       "purge_eligible_at": r.deleted_at + timedelta(days=days) if r.kind == "record" else None} for r in rows],
            "total": total, "page": page, "page_size": page_size, "retention_days": days,
            "policy": ("Deleted records, assets, documents and borrow entries stay here until someone restores them. "
                       "Nothing is removed automatically; a System Admin can delete a record permanently"
                       + (f", {days} days after it was deleted." if days else "."))}
