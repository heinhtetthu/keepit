import re

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_permission
from app.core.exceptions import ConflictException, NotFoundException, ValidationException
from app.db.session import get_db
from app.models.asset import Asset, AssetMaintenance, AssetRepair, AssetTypeTemplate
from app.models.employee import Employee
from app.models.reference import REFERENCE_KINDS, ReferenceItem
from app.services.audit import log_audit

router = APIRouter(prefix="/reference", tags=["reference"])
DB = Depends(get_db, scope="function")


# What a vendor does; a vendor can have several (e.g. seller and distributor).
VENDOR_ROLES = ("seller", "distributor", "repair_shop", "service_center", "manufacturer", "other")
SPEC_KIND = re.compile(r"spec:[A-Za-z][A-Za-z0-9_]{0,24}")


class ItemIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    sort_order: int | None = None
    # vendor: roles, contact_person, phone, email; asset_type: useful_life_months
    meta: dict | None = None


class BulkIn(BaseModel):
    names: list[str] = Field(min_length=1, max_length=2000)


class IdsIn(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=2000)


class SpecFieldsIn(BaseModel):
    keys: list[str] = Field(min_length=1, max_length=200)


async def _count(db: AsyncSession, q) -> int:
    return (await db.execute(q)).scalar_one()


async def _uses(db: AsyncSession, col, names: set[str]) -> dict[str, int]:
    """How many rows hold each value (lower case), in one query."""
    value = func.lower(col)
    return dict((await db.execute(select(value, func.count()).where(value.in_(names)).group_by(value))).tuples().all())


async def usage(db: AsyncSession, kind: str, names: list[str]) -> dict[str, str]:
    """Where list values are still used, e.g. {"dell": "3 assets"}; values that are free to delete are left out.
    Deleted assets count too, so restoring one never leaves it pointing at a missing value."""
    low = {n.lower() for n in names}
    assets: dict[str, int] = {}
    others: dict[str, int] = {}
    other = ""
    columns = {"asset_type": Asset.asset_type, "brand": Asset.brand, "location": Asset.location, "vendor": Asset.supplier}
    if kind in columns:
        assets = await _uses(db, columns[kind], low)
    if kind == "vendor":
        others, other = await _uses(db, AssetRepair.vendor, low), "repairs"
    elif kind == "region":
        region = func.jsonb_array_elements_text(Employee.regions).table_valued("value").lateral()
        others, other = await _uses(db, region.c.value, low), "employees"
    elif kind.startswith("spec:"):
        assets = await _uses(db, Asset.specs[kind[5:]].astext, low)
        if kind == "spec:os":
            others, other = await _uses(db, AssetMaintenance.operating_system, low), "maintenance checks"
    out = {}
    for n in low:
        parts = [f"{assets[n]} asset{'s' if assets[n] != 1 else ''}"] if assets.get(n) else []
        if others.get(n):
            parts.append(f"{others[n]} {other}")
        if parts:
            out[n] = " and ".join(parts)
    return out


async def _delete_items(db: AsyncSession, kind: str, items: list[ReferenceItem], user_id: int) -> None:
    used = await usage(db, kind, [i.name for i in items])
    blocked = [f"{i.name} ({used[i.name.lower()]})" for i in items if i.name.lower() in used]
    if blocked:
        shown = "; ".join(blocked[:5]) + (f"; and {len(blocked) - 5} more" if len(blocked) > 5 else "")
        raise ConflictException(f"Still in use, so nothing was deleted: {shown}. Change those first.")
    for item in items:
        await db.delete(item)
    await log_audit(db, "reference.delete", "settings", items[0].id if len(items) == 1 else None,
                    f"{kind}: {', '.join(i.name for i in items)[:500]}", user_id=user_id)


def _clean_meta(kind: str, meta: dict | None) -> dict | None:
    if meta is None:
        return None
    meta = dict(meta)
    if kind == "vendor" and "roles" in meta:
        roles = meta["roles"] or []
        if not isinstance(roles, list) or any(r not in VENDOR_ROLES for r in roles):
            raise ValidationException(f"Vendor roles must be among: {', '.join(VENDOR_ROLES)}")
        meta["roles"] = list(dict.fromkeys(roles))
    if kind == "asset_type" and meta.get("useful_life_months") is not None:
        months = meta["useful_life_months"]
        if not isinstance(months, int) or not 1 <= months <= 600:
            raise ValidationException("Useful life must be between 1 and 600 months")
    return meta


def _out(r: ReferenceItem) -> dict:
    return {"id": r.id, "kind": r.kind, "name": r.name, "sort_order": r.sort_order, "meta": r.meta}


def _kind(kind: str) -> str:
    """The fixed lists, plus one value list per spec field ("spec:cpu", "spec:ram"...)."""
    if kind not in REFERENCE_KINDS and not SPEC_KIND.fullmatch(kind):
        raise ValidationException(f"Unknown list. Use one of: {', '.join(REFERENCE_KINDS)} or spec:<field>")
    return kind


@router.get("")
async def all_lists(db: AsyncSession = DB, user=Depends(get_current_user)):
    """Every lookup list in one round trip (forms load this once and cache it)."""
    rows = (await db.execute(select(ReferenceItem).order_by(ReferenceItem.kind, ReferenceItem.sort_order, ReferenceItem.name))).scalars().all()
    out: dict[str, list] = {k: [] for k in REFERENCE_KINDS}
    for r in rows:
        out.setdefault(r.kind, []).append(_out(r))
    return out


@router.post("/{kind}", status_code=201)
async def add_item(kind: str, data: ItemIn, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    _kind(kind)
    name = data.name.strip()
    if (await db.execute(select(ReferenceItem.id).where(ReferenceItem.kind == kind, func.lower(ReferenceItem.name) == name.lower()))).first():
        raise ConflictException(f"'{name}' already exists")
    max_order = (await db.execute(select(func.coalesce(func.max(ReferenceItem.sort_order), -1)).where(ReferenceItem.kind == kind))).scalar_one()
    item = ReferenceItem(kind=kind, name=name, sort_order=data.sort_order if data.sort_order is not None else max_order + 1,
                         meta=_clean_meta(kind, data.meta) or {})
    db.add(item)
    await db.flush()
    await log_audit(db, "reference.create", "settings", item.id, f"{kind}: {name}", user_id=user.id)
    return _out(item)


@router.post("/spec-fields/delete", status_code=204)
async def delete_spec_fields(data: SpecFieldsIn, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    """Remove spec fields everywhere (templates and their value lists). Refused while any asset has a value for one."""
    keys = list(dict.fromkeys(data.keys))
    for k in keys:
        _kind(f"spec:{k}")
    filled = (await db.execute(select(*[func.count().filter(func.coalesce(Asset.specs[k].astext, "") != "") for k in keys])
                               .select_from(Asset))).one()
    blocked = [f"{k} ({n} asset{'s' if n != 1 else ''})" for k, n in zip(keys, filled) if n]
    if blocked:
        raise ConflictException(f"Still filled in on assets, so nothing was deleted: {'; '.join(blocked)}. Clear those values first.")
    for t in (await db.execute(select(AssetTypeTemplate))).scalars():
        if any(k in t.attributes for k in keys):
            t.attributes = [a for a in t.attributes if a not in keys]
    for item in (await db.execute(select(ReferenceItem).where(ReferenceItem.kind.in_([f"spec:{k}" for k in keys])))).scalars():
        await db.delete(item)
    await log_audit(db, "reference.delete", "settings", None, f"spec fields: {', '.join(keys)}", user_id=user.id)


@router.post("/{kind}/bulk-delete", status_code=204)
async def delete_many(kind: str, data: IdsIn, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    items = list((await db.execute(select(ReferenceItem).where(ReferenceItem.kind == _kind(kind), ReferenceItem.id.in_(data.ids)))).scalars())
    if not items:
        raise NotFoundException("Nothing to delete")
    await _delete_items(db, kind, items, user.id)


@router.post("/{kind}/bulk", status_code=201)
async def add_many(kind: str, data: BulkIn, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    """Add several values at once (e.g. suggested spec values); existing names are skipped."""
    _kind(kind)
    existing = {n.lower() for n in (await db.execute(select(ReferenceItem.name).where(ReferenceItem.kind == kind))).scalars()}
    order = (await db.execute(select(func.coalesce(func.max(ReferenceItem.sort_order), -1)).where(ReferenceItem.kind == kind))).scalar_one()
    added = 0
    for raw in data.names:
        name = (raw or "").strip()[:200]
        if not name or name.lower() in existing:
            continue
        existing.add(name.lower())
        order += 1
        db.add(ReferenceItem(kind=kind, name=name, sort_order=order, meta={}))
        added += 1
    await db.flush()
    if added:
        await log_audit(db, "reference.create", "settings", None, f"{kind}: {added} values", user_id=user.id)
    return {"added": added}


@router.put("/{kind}/{item_id}")
async def update_item(kind: str, item_id: int, data: ItemIn, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    item = await db.get(ReferenceItem, item_id)
    if item is None or item.kind != _kind(kind):
        raise NotFoundException("Item not found")
    old = item.name
    name = data.name.strip()
    if name.lower() != old.lower() and (await db.execute(select(ReferenceItem.id).where(
            ReferenceItem.kind == kind, func.lower(ReferenceItem.name) == name.lower()))).first():
        raise ConflictException(f"'{name}' already exists")
    item.name = name
    if data.sort_order is not None:
        item.sort_order = data.sort_order
    if data.meta is not None:
        item.meta = _clean_meta(kind, data.meta)
    await log_audit(db, "reference.update", "settings", item.id, f"{kind}: {name}", old_values={"name": old}, user_id=user.id)
    return _out(item)


@router.delete("/{kind}/{item_id}", status_code=204)
async def delete_item(kind: str, item_id: int, db: AsyncSession = DB, user=Depends(require_permission("reference.manage"))):
    item = await db.get(ReferenceItem, item_id)
    if item is None or item.kind != _kind(kind):
        raise NotFoundException("Item not found")
    await _delete_items(db, kind, [item], user.id)
