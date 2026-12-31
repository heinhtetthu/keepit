"""Asset lifecycle: create/edit, assignment timeline, repairs, maintenance,
borrows, retire/delete/restore, bulk actions and auto serial numbers.

Ported from AssetWise's server actions (src/app/assets/actions.ts,
src/app/it-log/actions.ts) onto normalized tables. Every mutation is audited.
"""
import json
from datetime import date, datetime, timezone
from math import ceil
from typing import Any

from sqlalchemy import false, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictException, NotFoundException, ValidationException
from app.db.session import current_workspace_id
from app.models.asset import (
    Asset, AssetAssignment, AssetBorrow, AssetMaintenance, AssetRepair, AssetSerialSetting, AssetTypeTemplate,
)
from app.models.employee import Employee
from app.models.reference import LAYER
from app.schemas import asset as s
from app.services.audit import AuditBatch, log_audit
from app.services.plans import ensure_room
from app.services.serial_format import format_serial_number, validate_serial_format

SORTABLE = {"created_at": Asset.created_at, "updated_at": Asset.updated_at, "asset_type": Asset.asset_type,
            "brand": Asset.brand, "model": Asset.model, "serial_number": Asset.serial_number,
            "warranty_end_date": Asset.warranty_end_date, "purchase_date": Asset.purchase_date,
            "purchase_cost": Asset.purchase_cost, "location": Asset.location, "supplier": Asset.supplier,
            "assignment_status": Asset.assignment_status, "condition_status": Asset.condition_status,
            "write_off_reason": Asset.write_off_reason, "written_off_on": Asset.written_off_on}


WARRANTY_STATES = ("active", "expiring", "expired", "none")
LIFECYCLE_STAGES = ("due", "soon", "in_service", "unknown")


def _stage(name: str):
    """SQL condition for a lifecycle stage (written-off assets are never due)."""
    from datetime import timedelta
    from app.models.asset import REPLACEMENT_DUE
    d0 = _today()
    live = Asset.condition_status != "Written-Off"
    if name == "due":
        return live & (REPLACEMENT_DUE < d0)
    if name == "soon":
        return live & (REPLACEMENT_DUE >= d0) & (REPLACEMENT_DUE < d0 + timedelta(days=183))
    if name == "in_service":
        return live & (REPLACEMENT_DUE >= d0 + timedelta(days=183))
    return REPLACEMENT_DUE.is_(None)


def _today() -> date:
    from app.services.clock import today
    return today()


def _snapshot(a: Asset) -> dict[str, Any]:
    return {k: (str(v) if isinstance(v, (date, datetime)) or v.__class__.__name__ == "Decimal" else v)
            for k, v in {
                "asset_type": a.asset_type, "brand": a.brand, "model": a.model, "serial_number": a.serial_number,
                "location": a.location, "specs": a.specs, "purchase_date": a.purchase_date,
                "purchase_cost": a.purchase_cost, "currency": a.currency, "supplier": a.supplier,
                "warranty_end_date": a.warranty_end_date, "employee_id": a.employee_id,
                "assignment_status": a.assignment_status, "condition_status": a.condition_status,
                "other_type_name": a.other_type_name, "notes": a.notes, "write_off_reason": a.write_off_reason,
                "write_off_note": a.write_off_note, "written_off_on": a.written_off_on,
            }.items()}


async def get_asset(db: AsyncSession, asset_id: int, include_deleted: bool = False) -> Asset:
    asset = await db.get(Asset, asset_id)
    if asset is None or (asset.deleted_at is not None and not include_deleted):
        raise NotFoundException("Asset not found")
    return asset


async def _warm(db: AsyncSession, model, ids) -> list[Any]:
    """Load rows a bulk job is about to look up one by one: db.get then answers from the session,
    without a query each. Keep the returned list for as long as the job runs."""
    ids = {i for i in ids if i is not None}
    return list((await db.execute(select(model).where(model.id.in_(ids)))).unique().scalars()) if ids else []


async def _employee(db: AsyncSession, employee_id: int) -> Employee:
    emp = await db.get(Employee, employee_id)
    if emp is None:
        raise NotFoundException("Employee not found")
    return emp


# ---------------------------------------------------------------- queries
def _csv(v: str | None) -> list[str]:
    return [x.strip() for x in (v or "").split(",") if x.strip()]


def _entries(model):
    """The entries of one log that count: borrows of loose items and deleted borrows do not."""
    conds = [model.asset_id.isnot(None)] + ([model.deleted_at.is_(None)] if model is AssetBorrow else [])
    return select(model.asset_id).where(*conds)


LOGS = {"assignments": AssetAssignment, "repairs": AssetRepair, "maintenance": AssetMaintenance, "borrows": AssetBorrow}


def _log_size(name: str):
    model = LOGS[name]
    return _entries(model).with_only_columns(func.count()).where(model.asset_id == Asset.id).correlate(Asset).scalar_subquery()


async def _add_log_counts(db: AsyncSession, assets: list[Asset]) -> None:
    ids = [a.id for a in assets]
    sizes = {name: dict((await db.execute(_entries(m).add_columns(func.count()).where(m.asset_id.in_(ids)).group_by(m.asset_id))).tuples().all())
             for name, m in LOGS.items()} if ids else {}
    for a in assets:
        a.log_counts = {name: n.get(a.id, 0) for name, n in sizes.items()}


def asset_filter_stmt(f: "s.AssetFilters"):
    """One definition of every asset filter, shared by the list and the reports."""
    stmt = select(Asset).where(Asset.deleted_at.isnot(None) if f.deleted else Asset.deleted_at.is_(None))
    if f.q:
        like = f"%{f.q.strip()}%"
        stmt = stmt.where(or_(
            (func.coalesce(Asset.brand, "") + " " + func.coalesce(Asset.model, "") + " "
             + func.coalesce(Asset.serial_number, "")).ilike(like),
            Asset.asset_type.ilike(like), Asset.location.ilike(like), Asset.supplier.ilike(like), Asset.notes.ilike(like),
            Asset.employee_id.in_(select(Employee.id).where(Employee.name.ilike(like))),
        ))
    for col, raw in ((Asset.asset_type, f.asset_type), (Asset.assignment_status, f.assignment_status),
                     (Asset.condition_status, f.condition_status),
                     (Asset.brand, f.brand), (Asset.supplier, f.supplier)):
        vals = _csv(raw)
        if vals:
            stmt = stmt.where(col.in_(vals))
    if places := _csv(f.location):  # a place, or anywhere inside it
        stmt = stmt.where(or_(*[or_(Asset.location == p, Asset.location.startswith(p + LAYER, autoescape=True)) for p in places]))
    if reasons := _csv(f.write_off_reason):
        stmt = stmt.where(Asset.condition_status == "Written-Off",
                          or_(Asset.write_off_reason.in_(reasons), Asset.write_off_reason.is_(None) if "none" in reasons else false()))
    for name, model in LOGS.items():
        low, high = getattr(f, f"{name}_min"), getattr(f, f"{name}_max")
        if low:
            stmt = stmt.where(Asset.id.in_(_entries(model).group_by(model.asset_id).having(func.count() >= low)))
        if high is not None:
            stmt = stmt.where(Asset.id.notin_(_entries(model).group_by(model.asset_id).having(func.count() > high)))
    if f.model:
        stmt = stmt.where(Asset.model.ilike(f"%{f.model.strip()}%"))
    if f.employee_id:
        stmt = stmt.where(Asset.employee_id == f.employee_id)
    emp_ids = [int(x) for x in _csv(f.employee_ids) if x.isdigit()]
    if emp_ids:
        stmt = stmt.where(Asset.employee_id.in_(emp_ids))
    if f.hide_written_off:
        stmt = stmt.where(Asset.condition_status != "Written-Off")
    if f.specs:
        try:
            wanted = json.loads(f.specs)
        except ValueError:
            raise ValidationException("specs must be JSON like {\"cpu\": [\"Apple M3\"]}")
        if not isinstance(wanted, dict):
            raise ValidationException("specs must be a JSON object")
        for key, vals in wanted.items():
            vals = [str(v) for v in (vals if isinstance(vals, list) else [vals]) if str(v).strip()]
            if vals:
                stmt = stmt.where(func.lower(Asset.specs[str(key)[:50]].astext).in_([v.lower() for v in vals]))
    stages = [x for x in _csv(f.lifecycle) if x in LIFECYCLE_STAGES]
    if stages:
        stmt = stmt.where(or_(*[_stage(x) for x in stages]))
    units = _csv(f.business_unit)
    if units:
        stmt = stmt.where(Asset.employee_id.in_(select(Employee.id).where(or_(*[Employee.business_units.contains([u]) for u in units]))))
    if f.purchase_from:
        stmt = stmt.where(Asset.purchase_date >= f.purchase_from)
    if f.purchase_to:
        stmt = stmt.where(Asset.purchase_date <= f.purchase_to)
    if f.warranty_from:
        stmt = stmt.where(Asset.warranty_end_date >= f.warranty_from)
    if f.warranty_to or f.warranty_before:
        stmt = stmt.where(Asset.warranty_end_date <= (f.warranty_to or f.warranty_before))
    states = [w for w in _csv(f.warranty) if w in WARRANTY_STATES]
    if states:
        from datetime import timedelta
        d0 = _today()
        conds = {
            "active": Asset.warranty_end_date >= d0,
            "expiring": Asset.warranty_end_date.between(d0, d0 + timedelta(days=90)),
            "expired": Asset.warranty_end_date < d0,
            "none": Asset.warranty_end_date.is_(None),
        }
        stmt = stmt.where(or_(*[conds[w] for w in states]))
    if f.cost_min is not None:
        stmt = stmt.where(Asset.purchase_cost >= f.cost_min)
    if f.cost_max is not None:
        stmt = stmt.where(Asset.purchase_cost <= f.cost_max)
    if f.open_repair is not None:
        open_ids = select(AssetRepair.asset_id).where(AssetRepair.status == "In Progress")
        stmt = stmt.where(Asset.id.in_(open_ids) if f.open_repair else Asset.id.notin_(open_ids))
    return stmt


async def list_assets(db: AsyncSession, f: "s.AssetFilters", *, sort: str = "created_at", order: str = "desc",
                      page: int = 1, page_size: int = 50) -> dict[str, Any]:
    stmt = asset_filter_stmt(f)
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    if sort == "holder":
        holder = select(Employee.name).where(Employee.id == Asset.employee_id).scalar_subquery()
        col = holder
    elif sort in LOGS:
        col = _log_size(sort)
    else:
        from app.models.asset import REPLACEMENT_DUE
        col = REPLACEMENT_DUE if sort == "replacement_due" else SORTABLE.get(sort, Asset.created_at)
    stmt = stmt.order_by(col.desc().nullslast() if order == "desc" else col.asc().nullslast(), Asset.id.desc())
    rows = (await db.execute(stmt.offset((page - 1) * page_size).limit(page_size))).unique().scalars().all()
    await _add_log_counts(db, list(rows))
    return {"items": rows, "page": page, "page_size": page_size, "total": total,
            "total_pages": max(1, ceil(total / page_size))}


async def spec_values(db: AsyncSession) -> dict[str, list[str]]:
    """Distinct spec values per key across live assets, most used first."""
    from sqlalchemy import text as sql
    rows = (await db.execute(sql(
        "SELECT s.key, s.value, count(*) AS n FROM assets a, jsonb_each_text(a.specs) AS s(key, value) "
        "WHERE a.deleted_at IS NULL AND (CAST(:ws AS int) IS NULL OR a.workspace_id = :ws) AND btrim(s.value) <> '' "
        "GROUP BY s.key, s.value ORDER BY s.key, n DESC, s.value"), {"ws": current_workspace_id(db)})).all()
    out: dict[str, list[str]] = {}
    for key, value, _ in rows:
        out.setdefault(key, []).append(value.strip())
    return out


async def asset_summary(db: AsyncSession) -> dict[str, int]:
    """Counts behind the asset list's preset tabs."""
    from datetime import timedelta
    d0 = _today()
    live = Asset.deleted_at.is_(None)
    kept = Asset.condition_status != "Written-Off"

    def n(*conds):
        return func.count(Asset.id).filter(*conds)
    row = (await db.execute(select(
        n(kept), n(kept, Asset.assignment_status == "Assigned"),
        n(kept, Asset.assignment_status == "Unassigned", Asset.condition_status == "Operational"),
        n(kept, Asset.assignment_status == "Borrowed"),
        n(Asset.condition_status == "Repair Needed"),
        n(Asset.condition_status == "In Repair"),
        n(kept, Asset.warranty_end_date.between(d0, d0 + timedelta(days=90))),
        n(Asset.condition_status == "Written-Off"),
        n(_stage("due") | _stage("soon")),
    ).where(live))).one()
    keys = ("total", "assigned", "available", "borrowed", "repair_needed", "in_repair", "warranty_expiring", "written_off", "replacement_due")
    return dict(zip(keys, (int(x) for x in row)))


async def asset_detail(db: AsyncSession, asset_id: int) -> dict[str, Any]:
    asset = await get_asset(db, asset_id, include_deleted=True)
    assignments = (await db.execute(select(AssetAssignment).where(AssetAssignment.asset_id == asset_id)
                                    .order_by(AssetAssignment.assigned_from.desc(), AssetAssignment.id.desc()))).scalars().all()
    repairs = (await db.execute(select(AssetRepair).where(AssetRepair.asset_id == asset_id)
                                .order_by(AssetRepair.repair_date.desc(), AssetRepair.id.desc()))).scalars().all()
    maintenance = (await db.execute(select(AssetMaintenance).where(AssetMaintenance.asset_id == asset_id)
                                    .order_by(AssetMaintenance.maintenance_date.desc(), AssetMaintenance.id.desc()))).scalars().all()
    borrows = (await db.execute(select(AssetBorrow).where(AssetBorrow.asset_id == asset_id, AssetBorrow.deleted_at.is_(None))
                                .order_by(AssetBorrow.borrowed_date.desc(), AssetBorrow.id.desc()))).scalars().all()
    data = s.AssetResponse.model_validate(asset).model_dump()
    covers = await covers_of(db, {b.covers_repair_id for b in borrows})
    data.update(assignments=assignments, repairs=repairs, maintenance=maintenance,
                borrows=[borrow_view(b, covers=covers.get(b.covers_repair_id)) for b in borrows])
    return data


def borrow_view(b: AssetBorrow, serial: str | None = None, asset_type: str | None = None,
                covers: tuple[int, str] | None = None) -> dict[str, Any]:
    overdue = bool(b.returned_date is None and b.expected_return_date and b.expected_return_date < _today())
    d = {c: getattr(b, c) for c in ("id", "asset_id", "item_name", "employee_id", "borrower_name", "borrower_email",
                                    "borrowed_date", "expected_return_date", "returned_date", "notes", "created_at",
                                    "kind", "covers_repair_id")}
    d.update(overdue=overdue, serial_number=serial, asset_type=asset_type,
             covers_asset_id=covers[0] if covers else None, covers_asset_name=covers[1] if covers else None)
    return d


async def _check_covers(db: AsyncSession, repair_id: int | None) -> None:
    if repair_id is not None and await db.get(AssetRepair, repair_id) is None:
        raise NotFoundException("The repair this loaner covers was not found")


async def covers_of(db: AsyncSession, repair_ids: set[int]) -> dict[int, tuple[int, str]]:
    """repair id -> (asset id, asset name) for loaners that cover a repair."""
    ids = {i for i in repair_ids if i}
    if not ids:
        return {}
    rows = (await db.execute(select(AssetRepair.id, Asset).join(Asset, Asset.id == AssetRepair.asset_id).where(AssetRepair.id.in_(ids)))).all()
    return {rid: (a.id, a.display_name) for rid, a in rows}


async def open_loaners_for(db: AsyncSession, repair_id: int) -> list[dict[str, Any]]:
    rows = (await db.execute(select(AssetBorrow).where(AssetBorrow.covers_repair_id == repair_id, AssetBorrow.returned_date.is_(None),
                                                         AssetBorrow.deleted_at.is_(None)))).scalars().all()
    return [{"id": b.id, "item_name": b.item_name, "borrower_name": b.borrower_name} for b in rows]


def _jsonable(v: Any) -> Any:
    return str(v) if isinstance(v, (date, datetime)) or v.__class__.__name__ == "Decimal" else v


def _diff(row: Any, changes: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """Old and new values of the fields that actually change (for the audit log)."""
    old, new = {}, {}
    for k, v in changes.items():
        before = getattr(row, k, None)
        if before != v:
            old[k], new[k] = _jsonable(before), _jsonable(v)
    return old, new


def _not_null(changes: dict[str, Any], *fields: str) -> None:
    for f in fields:
        if f in changes and changes[f] is None:
            raise ValidationException(f"{f.replace('_', ' ').capitalize()} cannot be empty")


# ---------------------------------------------------------------- serials
async def _by_type(db: AsyncSession, model, asset_type: str, lock: bool = False):
    """The workspace's row for an asset type (serial setting or spec template)."""
    q = select(model).where(model.workspace_id == current_workspace_id(db), model.asset_type == asset_type)
    return (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()


async def _consume_serial(db: AsyncSession, asset_type: str, serial: str | None) -> None:
    """If the saved serial equals the pending generated one, advance the counter."""
    if not serial:
        return
    setting = await _by_type(db, AssetSerialSetting, asset_type, lock=True)
    if not setting or not setting.enabled or setting.reserved_number is None:
        return
    if format_serial_number(setting.format, setting.reserved_number, _today(), asset_type) == serial:
        setting.next_number = setting.reserved_number + 1
        setting.reserved_number = None


async def generate_serial(db: AsyncSession, asset_type: str) -> str:
    setting = await _by_type(db, AssetSerialSetting, asset_type, lock=True)
    if not setting or not setting.enabled or not setting.format:
        raise ValidationException("Auto product numbers are not enabled for this asset type")
    if setting.reserved_number is None:
        n = setting.next_number
        # Skip numbers already used by an existing asset (manual entries), 100 at a time.
        for _ in range(10):
            batch = {n + i: format_serial_number(setting.format, n + i, _today(), asset_type) for i in range(100)}
            taken = set((await db.execute(select(Asset.serial_number).where(Asset.serial_number.in_(batch.values())))).scalars())
            free = next((k for k, serial in batch.items() if serial not in taken), None)
            if free is not None:
                n = free
                break
            n += 100
        setting.reserved_number = n
    return format_serial_number(setting.format, setting.reserved_number, _today(), asset_type)


async def list_serial_settings(db: AsyncSession) -> list[dict[str, Any]]:
    rows = (await db.execute(select(AssetSerialSetting).order_by(AssetSerialSetting.asset_type))).scalars().all()
    return [{**s.SerialSettingResponse.model_validate(r).model_dump(),
             "preview": format_serial_number(r.format, r.reserved_number or r.next_number, _today(), r.asset_type) if r.format else None}
            for r in rows]


async def upsert_serial_setting(db: AsyncSession, asset_type: str, data: s.SerialSettingUpsert, user_id: int) -> dict[str, Any]:
    if data.enabled:
        if not data.format.strip():
            raise ValidationException("A format is required when auto numbering is enabled")
        err = validate_serial_format(data.format)
        if err:
            raise ValidationException(err)
    row = await _by_type(db, AssetSerialSetting, asset_type)
    if row is None:
        row = AssetSerialSetting(asset_type=asset_type, enabled=data.enabled, format=data.format.strip(), next_number=data.next_number or 1)
        db.add(row)
    else:
        if row.format != data.format.strip() or data.next_number:
            row.reserved_number = None
        row.enabled, row.format = data.enabled, data.format.strip()
        if data.next_number:
            row.next_number = data.next_number
    await db.flush()
    await log_audit(db, "asset_serial.update", "settings", None, asset_type, new_values=data.model_dump(), user_id=user_id)
    return {**s.SerialSettingResponse.model_validate(row).model_dump(),
            "preview": format_serial_number(row.format, row.next_number, _today(), asset_type) if row.format else None}


# ---------------------------------------------------------------- templates
async def list_templates(db: AsyncSession) -> list[AssetTypeTemplate]:
    return list((await db.execute(select(AssetTypeTemplate).order_by(AssetTypeTemplate.asset_type))).scalars().all())


async def upsert_template(db: AsyncSession, asset_type: str, data: s.TemplateUpsert, user_id: int) -> AssetTypeTemplate:
    attrs = list(dict.fromkeys(a.strip()[:50] for a in data.attributes if a.strip()))
    row = await _by_type(db, AssetTypeTemplate, asset_type)
    if row is None:
        row = AssetTypeTemplate(asset_type=asset_type, attributes=attrs)
        db.add(row)
    else:
        row.attributes = attrs
    await db.flush()
    await log_audit(db, "asset_template.update", "settings", None, asset_type, new_values={"attributes": attrs}, user_id=user_id)
    return row


async def delete_template(db: AsyncSession, asset_type: str, user_id: int) -> None:
    row = await _by_type(db, AssetTypeTemplate, asset_type)
    if row:
        await db.delete(row)
        await log_audit(db, "asset_template.delete", "settings", None, asset_type, user_id=user_id)


# ---------------------------------------------------------------- create / edit
async def _check_serial_unique(db: AsyncSession, serial: str | None, exclude_id: int | None = None) -> None:
    if not serial:
        return
    q = select(Asset.id).where(func.lower(Asset.serial_number) == serial.lower(), Asset.deleted_at.is_(None))
    if exclude_id:
        q = q.where(Asset.id != exclude_id)
    if (await db.execute(q.limit(1))).first():
        raise ConflictException(f"An asset with serial/product number '{serial}' already exists")


async def create_asset(db: AsyncSession, data: s.AssetCreate, user_id: int) -> Asset:
    await _check_serial_unique(db, data.serial_number)
    fields = data.model_dump(exclude={"employee_id", "assigned_from"})
    asset = Asset(**fields, created_by=user_id)
    db.add(asset)
    await db.flush()
    await _consume_serial(db, data.asset_type, data.serial_number)
    if data.employee_id:
        await _open_assignment(db, asset, await _employee(db, data.employee_id), data.assigned_from or _today(), None, user_id)
    await log_audit(db, "asset.create", "asset", asset.id, asset.display_name, new_values=_snapshot(asset), user_id=user_id)
    await db.refresh(asset)
    return asset


async def update_asset(db: AsyncSession, asset_id: int, data: s.AssetUpdate, user_id: int,
                       currents: dict[int, AssetAssignment] | None = None, audits: AuditBatch | None = None) -> Asset:
    """`currents` and `audits`: one of many, so the caller loads the open assignments and writes the entries together."""
    asset = await get_asset(db, asset_id)
    old = _snapshot(asset)
    changes = data.model_dump(exclude_unset=True)
    if "serial_number" in changes:
        await _check_serial_unique(db, changes["serial_number"], asset.id)
    for k, v in changes.items():
        setattr(asset, k, v)
    if asset.condition_status == "Written-Off":
        asset.written_off_on = asset.written_off_on or (_today() if old["condition_status"] != "Written-Off" else None)
        if asset.written_off_on and asset.written_off_on > _today():
            raise ValidationException("The write-off date cannot be in the future")
    else:  # back in use, so there is nothing to explain
        asset.write_off_reason = asset.write_off_note = asset.written_off_on = None
    if changes.get("condition_status") == "Written-Off" and asset.employee_id:
        await _close_assignment(db, asset, asset.written_off_on or _today(), user_id, currents)
    if asset.assignment_status in ("Assigned", "Borrowed"):
        asset.location = None  # with its holder or borrower
    if currents is None:
        await db.flush()
    if audits is not None:
        audits.add("asset.update", "asset", asset.id, asset.display_name, old_values=old, new_values=_snapshot(asset), user_id=user_id)
        return asset
    if "serial_number" in changes:
        await _consume_serial(db, asset.asset_type, asset.serial_number)
    await log_audit(db, "asset.update", "asset", asset.id, asset.display_name, old_values=old, new_values=_snapshot(asset), user_id=user_id)
    await db.refresh(asset)
    return asset


async def import_assets(db: AsyncSession, data: s.AssetImportRequest, user_id: int) -> dict[str, int]:
    skipped = 0
    serials = {i.serial_number.lower() for i in data.items if i.serial_number}
    taken = set((await db.execute(select(func.lower(Asset.serial_number)).where(
        func.lower(Asset.serial_number).in_(serials), Asset.deleted_at.is_(None)))).scalars()) if serials else set()
    people = {e.id: e for e in await _warm(db, Employee, {i.employee_id for i in data.items})}
    new: list[tuple[Asset, s.AssetCreate]] = []
    for item in data.items:
        if item.serial_number:
            if item.serial_number.lower() in taken:
                skipped += 1
                continue
            taken.add(item.serial_number.lower())
        if item.employee_id and item.employee_id not in people:
            raise NotFoundException("Employee not found")
        new.append((Asset(**item.model_dump(exclude={"employee_id", "assigned_from"}), created_by=user_id), item))
    db.add_all([a for a, _ in new])
    await db.flush()
    for asset, item in new:
        if item.employee_id:
            await _open_assignment(db, asset, people[item.employee_id], item.assigned_from or _today(), None, user_id)
    # Only types that generate numbers can have one waiting to be used up.
    numbered = set((await db.execute(select(AssetSerialSetting.asset_type).where(AssetSerialSetting.enabled.is_(True)))).scalars())
    for asset, _ in new:
        if asset.asset_type in numbered:
            await _consume_serial(db, asset.asset_type, asset.serial_number)
    await db.flush()
    created = len(new)
    await log_audit(db, "asset.import", "asset", None, None, user_id=user_id, details=f"Imported {created} assets, skipped {skipped} duplicates")
    return {"created": created, "skipped": skipped}


# ---------------------------------------------------------------- assignment timeline
async def _current_assignment(db: AsyncSession, asset_id: int) -> AssetAssignment | None:
    return (await db.execute(select(AssetAssignment).where(AssetAssignment.asset_id == asset_id, AssetAssignment.assigned_to.is_(None))
                             .order_by(AssetAssignment.assigned_from.desc(), AssetAssignment.id.desc()).limit(1))).scalar_one_or_none()


async def _current_assignments(db: AsyncSession, asset_ids) -> dict[int, AssetAssignment]:
    """The open entry of each asset in one query, for jobs that change many assets."""
    rows = (await db.execute(select(AssetAssignment).where(AssetAssignment.asset_id.in_(set(asset_ids)), AssetAssignment.assigned_to.is_(None))
                             .order_by(AssetAssignment.assigned_from, AssetAssignment.id))).scalars()
    return {r.asset_id: r for r in rows}


async def _close_assignment(db: AsyncSession, asset: Asset, on: date, user_id: int,
                            currents: dict[int, AssetAssignment] | None = None) -> None:
    current = await _current_assignment(db, asset.id) if currents is None else currents.get(asset.id)
    if current:
        current.assigned_to = max(on, current.assigned_from)
    asset.employee_id = None
    if asset.assignment_status == "Assigned":
        asset.assignment_status = "Unassigned"


async def _open_assignment(db: AsyncSession, asset: Asset, emp: Employee, on: date, remark: str | None, user_id: int) -> None:
    db.add(AssetAssignment(asset_id=asset.id, employee_id=emp.id, employee_name=emp.name,
                           assigned_from=on, remark=remark, created_by=user_id))
    asset.employee_id = emp.id
    asset.assignment_status = "Assigned"
    asset.location = None  # an assigned asset is with its holder, not at a location


async def assign_asset(db: AsyncSession, asset_id: int, data: s.AssignRequest, user_id: int,
                       currents: dict[int, AssetAssignment] | None = None) -> Asset:
    """`currents`: one of many (see _current_assignments), so the caller writes one audit entry and nobody reads the asset back."""
    asset = await get_asset(db, asset_id)
    on = data.effective_date or _today()
    if data.employee_id is not None:
        if asset.condition_status == "Written-Off":
            raise ValidationException("A written-off asset cannot be assigned")
        if asset.assignment_status == "Borrowed":
            raise ValidationException("Return the borrowed asset before assigning it")
        if asset.employee_id == data.employee_id:
            raise ValidationException("The asset is already assigned to this employee")
    old_holder = asset.employee.name if asset.employee else None
    if asset.employee_id:
        await _close_assignment(db, asset, on, user_id, currents)
    new_holder = None
    if data.employee_id is not None:
        emp = await _employee(db, data.employee_id)
        if not emp.active:
            raise ValidationException("Cannot assign to an inactive employee")
        await _open_assignment(db, asset, emp, on, data.remark, user_id)
        new_holder = emp.name
    if data.location is not None and not new_holder:
        asset.location = data.location or None  # where an unassigned asset is kept now
    if currents is not None:
        return asset  # saved together with the others
    await db.flush()
    action = "asset.assign" if new_holder else "asset.unassign"
    await log_audit(db, action, "asset", asset.id, asset.display_name, old_values={"employee": old_holder},
                    new_values={"employee": new_holder, "effective_date": on.isoformat()}, user_id=user_id)
    await db.refresh(asset)
    return asset


async def bulk_assign(db: AsyncSession, data: s.BulkAssignRequest, user_id: int) -> dict[str, int]:
    ids = [i.asset_id for i in data.items]
    if len(set(ids)) != len(ids):
        raise ValidationException("Each asset can appear only once")
    changed = 0
    warm = await _warm(db, Asset, ids) + await _warm(db, Employee, {i.employee_id for i in data.items})  # noqa: F841
    currents = await _current_assignments(db, ids)
    for item in sorted(data.items, key=lambda i: i.asset_id):
        asset = await get_asset(db, item.asset_id)
        if asset.employee_id == item.employee_id:
            continue
        await assign_asset(db, item.asset_id, s.AssignRequest(employee_id=item.employee_id, effective_date=data.effective_date,
                                                               remark=data.remark), user_id, currents)
        changed += 1
    await log_audit(db, "asset.bulk_assign", "asset", None, None, user_id=user_id, details=f"Changed holder of {changed} asset(s)")
    return {"updated": changed}


async def delete_assignment(db: AsyncSession, asset_id: int, assignment_id: int, user_id: int) -> None:
    row = await db.get(AssetAssignment, assignment_id)
    if row is None or row.asset_id != asset_id:
        raise NotFoundException("Assignment not found")
    if row.assigned_to is None:
        raise ValidationException("Unassign the asset instead of deleting the current assignment")
    await log_audit(db, "asset_assignment.delete", "asset", asset_id, row.employee_name,
                    old_values={"employee_name": row.employee_name, "assigned_from": str(row.assigned_from),
                                "assigned_to": str(row.assigned_to), "employee_id": row.employee_id}, user_id=user_id)
    await db.delete(row)


async def import_assignment_history(db: AsyncSession, items: list[s.AssignmentHistoryImportItem], user_id: int) -> dict[str, int]:
    created = 0
    warm = await _warm(db, Asset, {i.asset_id for i in items}) + await _warm(db, Employee, {i.employee_id for i in items})  # noqa: F841
    for item in items:
        await get_asset(db, item.asset_id)
        emp = await _employee(db, item.employee_id)
        db.add(AssetAssignment(asset_id=item.asset_id, employee_id=emp.id, employee_name=emp.name,
                               assigned_from=item.assigned_from, assigned_to=item.assigned_to or item.assigned_from,
                               remark=item.remark, created_by=user_id))
        created += 1
    await log_audit(db, "asset_assignment.import", "asset", None, None, user_id=user_id, details=f"Imported {created} history rows")
    return {"created": created}


# ---------------------------------------------------------------- retire / delete / bulk
def _write_off(data: s.WriteOffRequest) -> s.AssetUpdate:
    return s.AssetUpdate(condition_status="Written-Off", **data.model_dump(include=set(s.WriteOffRequest.model_fields), exclude_unset=True))


async def retire_asset(db: AsyncSession, asset_id: int, data: s.WriteOffRequest, user_id: int) -> Asset:
    return await update_asset(db, asset_id, _write_off(data), user_id)


async def soft_delete(db: AsyncSession, asset_id: int, user_id: int) -> None:
    asset = await get_asset(db, asset_id)
    if asset.assignment_status == "Borrowed":
        raise ValidationException("Return the borrowed asset before deleting it")
    if asset.employee_id:
        await _close_assignment(db, asset, _today(), user_id)
    asset.deleted_at = datetime.now(timezone.utc)
    asset.deleted_by = user_id
    await log_audit(db, "asset.delete", "asset", asset.id, asset.display_name, old_values=_snapshot(asset), user_id=user_id)


async def restore(db: AsyncSession, asset_id: int, user_id: int) -> Asset:
    asset = await get_asset(db, asset_id, include_deleted=True)
    if asset.deleted_at is None:
        return asset
    await ensure_room(db, asset.workspace_id, "assets")
    await _check_serial_unique(db, asset.serial_number, asset.id)
    asset.deleted_at = None
    asset.deleted_by = None
    await log_audit(db, "asset.restore", "asset", asset.id, asset.display_name, user_id=user_id)
    await db.flush()
    await db.refresh(asset)
    return asset


async def bulk_update(db: AsyncSession, data: s.BulkUpdateRequest, user_id: int) -> dict[str, int]:
    values = {k: v for k, v in data.model_dump(exclude={"ids"}, exclude_unset=True).items()}
    if not values:
        raise ValidationException("Nothing to update")
    n = 0
    warm = await _warm(db, Asset, data.ids)  # noqa: F841
    currents, audits = await _current_assignments(db, data.ids), AuditBatch()
    for asset_id in sorted(set(data.ids)):
        await update_asset(db, asset_id, s.AssetUpdate(**values), user_id, currents, audits)
        n += 1
    await audits.write(db)
    return {"updated": n}


async def bulk_retire(db: AsyncSession, data: s.BulkRetireRequest, user_id: int) -> dict[str, int]:
    ids = data.ids
    warm = await _warm(db, Asset, ids)  # noqa: F841
    currents, audits = await _current_assignments(db, ids), AuditBatch()
    for asset_id in sorted(set(ids)):
        await update_asset(db, asset_id, _write_off(data), user_id, currents, audits)
    await audits.write(db)
    return {"updated": len(set(ids))}


# ---------------------------------------------------------------- repairs
async def _sync_repair_condition(db: AsyncSession, asset: Asset) -> None:
    if asset.condition_status == "Written-Off":
        return
    open_count = (await db.execute(select(func.count()).where(AssetRepair.asset_id == asset.id,
                                                              AssetRepair.status == "In Progress"))).scalar_one()
    asset.condition_status = "In Repair" if open_count else "Operational"


async def add_repair(db: AsyncSession, asset_id: int, data: s.RepairCreate, user_id: int) -> AssetRepair:
    asset = await get_asset(db, asset_id)
    row = AssetRepair(asset_id=asset.id, **data.model_dump(), created_by=user_id)
    db.add(row)
    await db.flush()
    await _sync_repair_condition(db, asset)
    await log_audit(db, "asset_repair.create", "asset", asset.id, asset.display_name, new_values=data.model_dump(mode="json"), user_id=user_id)
    return row


async def _child(db: AsyncSession, model, asset_id: int, row_id: int):
    row = await db.get(model, row_id)
    if row is None or row.asset_id != asset_id:
        raise NotFoundException("Entry not found")
    return row


async def update_repair(db: AsyncSession, asset_id: int, repair_id: int, data: s.RepairUpdate, user_id: int) -> AssetRepair:
    asset = await get_asset(db, asset_id)
    row = await _child(db, AssetRepair, asset_id, repair_id)
    changes = data.model_dump(exclude_unset=True)
    _not_null(changes, "repair_date", "issue", "status")
    old, new = _diff(row, changes)
    for k, v in changes.items():
        setattr(row, k, v)
    await db.flush()
    await _sync_repair_condition(db, asset)
    if new:
        await log_audit(db, "asset_repair.update", "asset", asset.id, asset.display_name, old_values=old, new_values=new,
                        user_id=user_id, details=f"Repair #{row.id} edited")
    if row.status == "Complete":
        row.open_loaners = await open_loaners_for(db, row.id)  # the UI offers to collect them
    return row


async def delete_repair(db: AsyncSession, asset_id: int, repair_id: int, user_id: int) -> None:
    asset = await get_asset(db, asset_id)
    row = await _child(db, AssetRepair, asset_id, repair_id)
    await db.delete(row)
    await db.flush()
    await _sync_repair_condition(db, asset)
    await log_audit(db, "asset_repair.delete", "asset", asset.id, asset.display_name, old_values={"issue": row.issue, "repair_date": str(row.repair_date)}, user_id=user_id)


async def add_repairs(db: AsyncSession, rows: list[tuple[int, s.RepairCreate]], user_id: int) -> None:
    """Many repairs at once (imports): the assets' condition is worked out once at the end."""
    assets = {a.id: a for a in await _warm(db, Asset, {aid for aid, _ in rows})}
    if any(aid not in assets or assets[aid].deleted_at is not None for aid, _ in rows):
        raise NotFoundException("Asset not found")
    db.add_all([AssetRepair(asset_id=aid, **data.model_dump(), created_by=user_id) for aid, data in rows])
    await db.flush()
    in_repair = set((await db.execute(select(AssetRepair.asset_id).where(
        AssetRepair.asset_id.in_(assets), AssetRepair.status == "In Progress"))).scalars())
    for a in assets.values():
        if a.condition_status != "Written-Off":
            a.condition_status = "In Repair" if a.id in in_repair else "Operational"
    await db.flush()


async def import_repairs(db: AsyncSession, items: list[s.RepairImportItem], user_id: int) -> dict[str, int]:
    await add_repairs(db, [(i.asset_id, s.RepairCreate(**i.model_dump(exclude={"asset_id"}))) for i in items], user_id)
    await log_audit(db, "asset_repair.import", "asset", None, None, user_id=user_id, details=f"Imported {len(items)} repairs")
    return {"created": len(items)}


# ---------------------------------------------------------------- maintenance
async def add_maintenance(db: AsyncSession, asset_id: int, data: s.MaintenanceCreate, user_id: int,
                          audits: AuditBatch | None = None) -> AssetMaintenance:
    """`audits`: one of many (imports), so the caller saves the rows and their entries together."""
    asset = await get_asset(db, asset_id)
    row = AssetMaintenance(asset_id=asset.id, **data.model_dump(mode="json") | {"maintenance_date": data.maintenance_date}, created_by=user_id)
    db.add(row)
    if audits is not None:
        audits.add("asset_maintenance.create", "asset", asset.id, asset.display_name, new_values=data.model_dump(mode="json"), user_id=user_id)
        return row
    await db.flush()
    await log_audit(db, "asset_maintenance.create", "asset", asset.id, asset.display_name, new_values=data.model_dump(mode="json"), user_id=user_id)
    return row


async def update_maintenance(db: AsyncSession, asset_id: int, log_id: int, data: s.MaintenanceUpdate, user_id: int) -> AssetMaintenance:
    asset = await get_asset(db, asset_id)
    row = await _child(db, AssetMaintenance, asset_id, log_id)
    changes = data.model_dump(exclude_unset=True)
    _not_null(changes, "maintenance_date", "body_condition")
    if "components" in changes:
        changes["components"] = [c.model_dump() for c in data.components or []]
    old, new = _diff(row, changes)
    for k, v in changes.items():
        setattr(row, k, v)
    await db.flush()
    if new:
        await log_audit(db, "asset_maintenance.update", "asset", asset.id, asset.display_name, old_values=old, new_values=new,
                        user_id=user_id, details=f"Maintenance #{row.id} edited")
    return row


async def delete_maintenance(db: AsyncSession, asset_id: int, log_id: int, user_id: int) -> None:
    asset = await get_asset(db, asset_id)
    row = await _child(db, AssetMaintenance, asset_id, log_id)
    await db.delete(row)
    await log_audit(db, "asset_maintenance.delete", "asset", asset.id, asset.display_name, old_values={"maintenance_date": str(row.maintenance_date)}, user_id=user_id)


# ---------------------------------------------------------------- borrows
async def create_borrow(db: AsyncSession, data: s.BorrowCreate, user_id: int) -> AssetBorrow:
    asset = None
    if data.asset_id:
        asset = await _lendable(db, data.asset_id)
    emp = await _employee(db, data.employee_id) if data.employee_id else None
    await _check_covers(db, data.covers_repair_id)
    row = AssetBorrow(
        kind=data.kind, covers_repair_id=data.covers_repair_id,
        asset_id=asset.id if asset else None,
        item_name=(data.item_name or "").strip() or (asset.display_name if asset else ""),
        employee_id=emp.id if emp else None,
        borrower_name=emp.name if emp else (data.borrower_name or "").strip(),
        borrower_email=(emp.email if emp else data.borrower_email),
        borrowed_date=data.borrowed_date, expected_return_date=data.expected_return_date,
        notes=data.notes, created_by=user_id,
    )
    db.add(row)
    if asset:
        asset.assignment_status = "Borrowed"
        asset.location = None  # with the borrower
    await db.flush()
    await log_audit(db, "borrow.create", "borrow", row.id, row.item_name,
                    new_values={"borrower": row.borrower_name, "asset_id": row.asset_id, "kind": row.kind, "covers_repair_id": row.covers_repair_id,
                                "expected_return_date": str(row.expected_return_date)}, user_id=user_id)
    return row


async def _borrow(db: AsyncSession, borrow_id: int, include_deleted: bool = False) -> AssetBorrow:
    row = await db.get(AssetBorrow, borrow_id)
    if row is None or (row.deleted_at is not None and not include_deleted):
        raise NotFoundException("Borrow entry not found")
    return row


async def _release_borrowed_asset(db: AsyncSession, row: AssetBorrow) -> None:
    if row.asset_id:
        asset = await db.get(Asset, row.asset_id)
        others = (await db.execute(select(func.count()).where(AssetBorrow.asset_id == row.asset_id, AssetBorrow.id != row.id,
                                                              AssetBorrow.returned_date.is_(None), AssetBorrow.deleted_at.is_(None)))).scalar_one()
        if asset and asset.assignment_status == "Borrowed" and not others:
            asset.assignment_status = "Unassigned"


async def _lendable(db: AsyncSession, asset_id: int) -> Asset:
    asset = await get_asset(db, asset_id)
    if asset.assignment_status != "Unassigned" or asset.condition_status != "Operational":
        raise ValidationException("Only unassigned, operational assets can be borrowed")
    return asset


async def update_borrow(db: AsyncSession, borrow_id: int, data: s.BorrowUpdate, user_id: int) -> AssetBorrow:
    """Fix any detail of a borrow entry: item/asset, borrower, dates, notes.

    Moving the entry to another asset, reopening it (clearing the returned
    date) or closing it keeps the assets' Borrowed status in step."""
    row = await _borrow(db, borrow_id)
    changes = data.model_dump(exclude_unset=True)
    _not_null(changes, "borrowed_date", "kind")
    if "covers_repair_id" in changes:
        await _check_covers(db, changes["covers_repair_id"])
    if "item_name" in changes:
        changes["item_name"] = (changes["item_name"] or "").strip()
    if "borrower_name" in changes:
        changes["borrower_name"] = (changes["borrower_name"] or "").strip()

    # asset / item
    new_asset: Asset | None = None
    if "asset_id" in changes and changes["asset_id"] != row.asset_id:
        if changes["asset_id"]:
            new_asset = await get_asset(db, changes["asset_id"])
            if not changes.get("item_name"):
                changes["item_name"] = new_asset.display_name
    else:
        changes.pop("asset_id", None)
    asset_after = changes.get("asset_id", row.asset_id)
    if not asset_after and not changes.get("item_name", row.item_name):
        raise ValidationException("Pick an asset or enter an item name")
    if "item_name" in changes and not changes["item_name"]:
        changes["item_name"] = row.item_name

    # borrower
    if "employee_id" in changes:
        if changes["employee_id"]:
            emp = await _employee(db, changes["employee_id"])
            changes["borrower_name"] = emp.name
            changes.setdefault("borrower_email", emp.email)
        elif not changes.get("borrower_name"):
            raise ValidationException("Pick an employee or enter a borrower name")
    elif "borrower_name" in changes and not changes["borrower_name"]:
        if row.employee_id:
            changes.pop("borrower_name")
        else:
            raise ValidationException("Pick an employee or enter a borrower name")

    # dates
    borrowed = changes.get("borrowed_date", row.borrowed_date)
    expected = changes.get("expected_return_date", row.expected_return_date)
    returned = changes.get("returned_date", row.returned_date)
    if expected and expected < borrowed:
        raise ValidationException("Expected return date cannot be before the borrow date")
    if returned and returned < borrowed:
        raise ValidationException("Return date cannot be before the borrow date")
    if returned and returned > _today():
        raise ValidationException("Return date cannot be in the future")

    was_open, open_after = row.returned_date is None, returned is None
    asset_changed = "asset_id" in changes
    old, new = _diff(row, changes)
    # release what this entry held, then claim what it holds now
    if was_open and row.asset_id and (asset_changed or not open_after):
        await _release_borrowed_asset(db, row)
    if open_after and asset_after and (asset_changed or not was_open):
        target = new_asset or await get_asset(db, asset_after)
        if target.assignment_status != "Unassigned" or target.condition_status != "Operational":
            raise ValidationException("That asset is not available to lend: it is assigned, borrowed, waiting for repair, in repair or written off")
        target.assignment_status = "Borrowed"
        target.location = None  # with the borrower
    for k, v in changes.items():
        setattr(row, k, v)
    await db.flush()
    if new:
        await log_audit(db, "borrow.update", "borrow", row.id, row.item_name, old_values=old, new_values=new, user_id=user_id)
    return row


async def return_borrow(db: AsyncSession, borrow_id: int, on: date | None, user_id: int,
                        condition: str | None = None, notes: str | None = None) -> AssetBorrow:
    row = await _borrow(db, borrow_id)
    if row.returned_date is not None:
        raise ValidationException("Already returned")
    when = on or _today()
    if when < row.borrowed_date:
        raise ValidationException("Return date cannot be before the borrow date")
    if when > _today():
        raise ValidationException("Return date cannot be in the future")
    row.returned_date = when
    extra = [x for x in (f"Returned in {condition.strip()} condition" if condition and condition.strip() else None,
                         (notes or "").strip() or None) if x]
    if extra:
        line = f"Return ({when.isoformat()}): " + ". ".join(extra)
        row.notes = f"{row.notes}\n{line}" if row.notes else line
    await _release_borrowed_asset(db, row)
    await log_audit(db, "borrow.return", "borrow", row.id, row.item_name,
                    new_values={"returned_date": str(when), **({"condition": condition} if condition else {}),
                                **({"notes": notes} if notes else {})}, user_id=user_id)
    return row


async def delete_borrow(db: AsyncSession, borrow_id: int, user_id: int) -> None:
    row = await _borrow(db, borrow_id)
    if row.returned_date is None:
        await _release_borrowed_asset(db, row)
    row.deleted_at = datetime.now(timezone.utc)
    await log_audit(db, "borrow.delete", "borrow", row.id, row.item_name, user_id=user_id)


async def restore_borrow(db: AsyncSession, borrow_id: int, user_id: int) -> AssetBorrow:
    row = await _borrow(db, borrow_id, include_deleted=True)
    if row.deleted_at is None:
        return row
    if row.returned_date is None and row.asset_id:
        asset = await db.get(Asset, row.asset_id)
        if asset and asset.assignment_status != "Unassigned":
            raise ConflictException("The asset is no longer available; mark the entry returned first")
        if asset:
            asset.assignment_status = "Borrowed"
            asset.location = None  # with the borrower
        asset.location = None  # with the borrower
    row.deleted_at = None
    await log_audit(db, "borrow.restore", "borrow", row.id, row.item_name, user_id=user_id)
    return row


NO_ASSET = "__none__"  # asset_type filter value for borrowed items that are not assets
BORROW_SORT = {"borrowed_date": AssetBorrow.borrowed_date, "expected_return_date": AssetBorrow.expected_return_date,
               "returned_date": AssetBorrow.returned_date, "item_name": AssetBorrow.item_name,
               "borrower_name": AssetBorrow.borrower_name, "created_at": AssetBorrow.created_at, "asset_type": Asset.asset_type}


def _between(stmt, col, start: date | None, end: date | None):
    if start:
        stmt = stmt.where(col >= start)
    if end:
        stmt = stmt.where(col <= end)
    return stmt


def _asset_type_cond(types: list[str]):
    named = [t for t in types if t != NO_ASSET]
    conds = [Asset.asset_type.in_(named)] if named else []
    if NO_ASSET in types:
        conds.append(Asset.id.is_(None))
    return or_(*conds)


def _ordered(stmt, col, order: str, tie):
    col = col.asc() if order == "asc" else col.desc()
    return stmt.order_by(col.nulls_last(), tie.desc())


def _ids(v: str | None) -> list[int]:
    return [int(x) for x in _csv(v) if x.isdigit()]


async def list_borrows(db: AsyncSession, *, status: str | None = None, q: str | None = None, employee_id: int | None = None,
                       deleted: bool = False, page: int = 1, page_size: int = 50, employee_ids: str | None = None,
                       asset_type: str | None = None, borrowed_from: date | None = None, borrowed_to: date | None = None,
                       due_from: date | None = None, due_to: date | None = None, returned_from: date | None = None,
                       returned_to: date | None = None, sort: str = "borrowed_date", order: str = "desc",
                       kind: str | None = None) -> dict[str, Any]:
    stmt = select(AssetBorrow, Asset.serial_number, Asset.asset_type).outerjoin(Asset, Asset.id == AssetBorrow.asset_id).where(
        AssetBorrow.deleted_at.isnot(None) if deleted else AssetBorrow.deleted_at.is_(None))
    statuses = set(_csv(status))
    if statuses:
        conds = []
        if "open" in statuses:
            conds.append(AssetBorrow.returned_date.is_(None))
        if "overdue" in statuses:
            conds.append((AssetBorrow.returned_date.is_(None)) & (AssetBorrow.expected_return_date < _today()))
        if "returned" in statuses:
            conds.append(AssetBorrow.returned_date.isnot(None))
        stmt = stmt.where(or_(*conds))
    if employee_id:
        stmt = stmt.where(AssetBorrow.employee_id == employee_id)
    if kinds := [k for k in _csv(kind) if k in ("borrow", "loaner")]:
        stmt = stmt.where(AssetBorrow.kind.in_(kinds))
    if ids := _ids(employee_ids):
        stmt = stmt.where(AssetBorrow.employee_id.in_(ids))
    if types := _csv(asset_type):
        stmt = stmt.where(_asset_type_cond(types))
    stmt = _between(stmt, AssetBorrow.borrowed_date, borrowed_from, borrowed_to)
    stmt = _between(stmt, AssetBorrow.expected_return_date, due_from, due_to)
    stmt = _between(stmt, AssetBorrow.returned_date, returned_from, returned_to)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(AssetBorrow.item_name.ilike(like), AssetBorrow.borrower_name.ilike(like), Asset.serial_number.ilike(like),
                              AssetBorrow.notes.ilike(like)))
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    stmt = _ordered(stmt, BORROW_SORT.get(sort, AssetBorrow.borrowed_date), order, AssetBorrow.id)
    rows = (await db.execute(stmt.offset((page - 1) * page_size).limit(page_size))).all()
    covers = await covers_of(db, {b.covers_repair_id for b, _, _ in rows})
    return {"items": [borrow_view(b, serial, atype, covers.get(b.covers_repair_id)) for b, serial, atype in rows], "page": page,
            "page_size": page_size, "total": total, "total_pages": max(1, ceil(total / page_size))}


OK_STATUSES = ("Good", "Done", "Not Applicable")


def _issues_found():
    """Maintenance entries with any checklist item not Good/Done/N.A., or a body that is not Good."""
    from sqlalchemy import exists, literal_column
    elem = func.jsonb_array_elements(AssetMaintenance.components).table_valued("value").alias("c")
    bad_component = exists(select(literal_column("1")).select_from(elem)
                           .where(elem.c.value.op("->>")("status").notin_(OK_STATUSES)))
    return or_(bad_component, AssetMaintenance.body_condition.notin_(OK_STATUSES + ("Repaired",)))


async def list_log(db: AsyncSession, model, date_col, *, q: str | None, page: int, page_size: int,
                   status: str | None = None, vendor: str | None = None, asset_type: str | None = None,
                   date_from: date | None = None, date_to: date | None = None,
                   cost_min: float | None = None, cost_max: float | None = None,
                   issues: bool | None = None, body_condition: str | None = None,
                   sort: str | None = None, order: str = "desc") -> dict[str, Any]:
    """Cross-asset repair or maintenance log (IT Logs page)."""
    stmt = select(model, Asset).join(Asset, Asset.id == model.asset_id).where(Asset.deleted_at.is_(None))
    if q:
        like = f"%{q.strip()}%"
        conds = [Asset.serial_number.ilike(like), Asset.brand.ilike(like), Asset.model.ilike(like), model.notes.ilike(like)]
        if model is AssetRepair:
            conds += [AssetRepair.issue.ilike(like), AssetRepair.vendor.ilike(like)]
        stmt = stmt.where(or_(*conds))
    if types := _csv(asset_type):
        stmt = stmt.where(Asset.asset_type.in_(types))
    stmt = _between(stmt, date_col, date_from, date_to)
    sortable: dict[str, Any] = {"date": date_col, "asset": Asset.brand, "asset_type": Asset.asset_type, "created_at": model.created_at}
    if model is AssetRepair:
        if st := _csv(status):
            stmt = stmt.where(AssetRepair.status.in_(st))
        if vendors := _csv(vendor):
            stmt = stmt.where(AssetRepair.vendor.in_(vendors))
        if cost_min is not None:
            stmt = stmt.where(AssetRepair.cost >= cost_min)
        if cost_max is not None:
            stmt = stmt.where(AssetRepair.cost <= cost_max)
        sortable |= {"issue": AssetRepair.issue, "vendor": AssetRepair.vendor, "cost": AssetRepair.cost, "status": AssetRepair.status}
    else:
        if issues is not None:
            stmt = stmt.where(_issues_found() if issues else ~_issues_found())
        if bc := _csv(body_condition):
            stmt = stmt.where(AssetMaintenance.body_condition.in_(bc))
        sortable |= {"body_condition": AssetMaintenance.body_condition, "operating_system": AssetMaintenance.operating_system}
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    stmt = _ordered(stmt, sortable.get(sort or "date", date_col), order, model.id)
    rows = (await db.execute(stmt.offset((page - 1) * page_size).limit(page_size))).unique().all()
    items = []
    for row, asset in rows:
        d = {c.key: getattr(row, c.key) for c in model.__table__.columns}
        d.update(asset_name=asset.display_name, asset_type=asset.asset_type, serial_number=asset.serial_number)
        items.append(d)
    return {"items": items, "page": page, "page_size": page_size, "total": total, "total_pages": max(1, ceil(total / page_size))}


# ---------------------------------------------------------------- offboarding
async def offboard_assets(db: AsyncSession, employee: Employee, on: date, return_assets: bool, close_borrows: bool,
                          user_id: int) -> dict[str, int]:
    returned = closed = 0
    if return_assets:
        held = (await db.execute(select(Asset).where(Asset.employee_id == employee.id, Asset.deleted_at.is_(None)))).unique().scalars().all()
        currents = await _current_assignments(db, [a.id for a in held])
        for asset in held:
            await _close_assignment(db, asset, on, user_id, currents)
            returned += 1
    if close_borrows:
        open_rows = (await db.execute(select(AssetBorrow).where(AssetBorrow.employee_id == employee.id,
                                                                AssetBorrow.returned_date.is_(None),
                                                                AssetBorrow.deleted_at.is_(None)))).scalars().all()
        for row in open_rows:
            row.returned_date = max(on, row.borrowed_date)
            await _release_borrowed_asset(db, row)
            closed += 1
    await db.flush()
    return {"assets_returned": returned, "borrows_closed": closed}


async def employee_asset_summary(db: AsyncSession, employee_id: int) -> dict[str, Any]:
    assets = (await db.execute(select(Asset).where(Asset.employee_id == employee_id, Asset.deleted_at.is_(None))
                               .order_by(Asset.asset_type))).unique().scalars().all()
    history = (await db.execute(select(AssetAssignment, Asset).join(Asset, Asset.id == AssetAssignment.asset_id)
                                .where(AssetAssignment.employee_id == employee_id)
                                .order_by(AssetAssignment.assigned_from.desc()))).unique().all()
    borrows = (await db.execute(select(AssetBorrow).where(AssetBorrow.employee_id == employee_id, AssetBorrow.deleted_at.is_(None))
                                .order_by(AssetBorrow.borrowed_date.desc()))).scalars().all()
    return {
        "assets": [s.AssetResponse.model_validate(a).model_dump() for a in assets],
        "history": [{**s.AssetAssignmentResponse.model_validate(h).model_dump(), "asset_name": a.display_name} for h, a in history],
        "borrows": [borrow_view(b) for b in borrows],
    }


async def detach_employee_name(db: AsyncSession, employee: Employee) -> None:
    """Keep snapshot names current when an employee is renamed."""
    await db.execute(update(AssetAssignment).where(AssetAssignment.employee_id == employee.id,
                                                   AssetAssignment.assigned_to.is_(None)).values(employee_name=employee.name))
