"""CSV import and export for repairs, maintenance and spec templates.

Exports use the same columns the imports read, so a file can be exported,
edited in a spreadsheet and imported back. Imports check every row first and
report problems by row number; with dry_run nothing is saved.
"""
import csv
import io
import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any

from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ValidationException
from app.models.asset import Asset, AssetMaintenance, AssetRepair, AssetTypeTemplate
from app.schemas import asset as s
from app.services import asset as svc
from app.services.audit import AuditBatch, log_audit

REPAIR_COLUMNS = ["asset_serial", "asset_id", "asset_name", "repair_date", "issue", "status", "cost", "currency", "vendor", "warranty", "notes"]
MAINTENANCE_COLUMNS = ["asset_serial", "asset_id", "asset_name", "maintenance_date", "body_condition", "operating_system", "asset_status",
                       "components", "notes"]
TEMPLATE_COLUMNS = ["asset_type", "attributes"]
MAX_ROWS = 5000


def _cell(v: Any) -> str:
    """Text for a CSV cell, neutralising spreadsheet formulas."""
    if v is None:
        return ""
    text = v.isoformat() if isinstance(v, (date, datetime)) else str(v)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


def _csv(columns: list[str], rows: list[dict[str, Any]]) -> str:
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(columns)
    for r in rows:
        w.writerow([_cell(r.get(c)) for c in columns])
    return out.getvalue()


def _read(content: bytes) -> list[dict[str, str]]:
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ValidationException("The file must be a UTF-8 CSV")
    rows = list(csv.DictReader(io.StringIO(text)))
    if len(rows) > MAX_ROWS:
        raise ValidationException(f"At most {MAX_ROWS} rows per file")
    return [{(k or "").strip().lower().replace(" ", "_"): (v or "").strip() for k, v in r.items()} for r in rows]


def _day(v: str) -> date | None:
    v = v.strip()
    if not v:
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%d-%m-%Y", "%d %b %Y", "%b %d, %Y"):
        try:
            return datetime.strptime(v, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"'{v}' is not a date (use YYYY-MM-DD)")


def _money(v: str) -> Decimal | None:
    v = v.replace(",", "").strip()
    if not v:
        return None
    try:
        return Decimal(v)
    except InvalidOperation:
        raise ValueError(f"'{v}' is not a number")


async def _asset_lookup(db: AsyncSession) -> tuple[dict[str, int], set[int]]:
    rows = (await db.execute(select(Asset.id, Asset.serial_number).where(Asset.deleted_at.is_(None)))).all()
    return {sn.strip().lower(): i for i, sn in rows if sn}, {i for i, _ in rows}


def _asset_for(r: dict[str, str], serials: dict[str, int], ids: set[int]) -> int:
    if r.get("asset_id"):
        try:
            aid = int(r["asset_id"])
        except ValueError:
            raise ValueError(f"asset_id '{r['asset_id']}' is not a number")
        if aid not in ids:
            raise ValueError(f"No asset with id {aid}")
        return aid
    serial = r.get("asset_serial") or r.get("serial_number") or r.get("serial") or ""
    if not serial:
        raise ValueError("Give asset_serial or asset_id")
    aid = serials.get(serial.lower())
    if aid is None:
        raise ValueError(f"No asset with serial '{serial}'")
    return aid


def _problem(e: Exception) -> str:
    if isinstance(e, ValidationError):
        return "; ".join(f"{'.'.join(str(x) for x in err['loc'])}: {err['msg']}" for err in e.errors()[:3])
    return str(e)


# ------------------------------------------------------------------ repairs
async def export_repairs(db: AsyncSession) -> str:
    rows = (await db.execute(select(AssetRepair, Asset).join(Asset, Asset.id == AssetRepair.asset_id)
                             .order_by(AssetRepair.repair_date.desc(), AssetRepair.id.desc()))).all()
    return _csv(REPAIR_COLUMNS, [{"asset_serial": a.serial_number, "asset_id": a.id, "asset_name": a.display_name, "repair_date": r.repair_date,
                                  "issue": r.issue, "status": r.status, "cost": r.cost, "currency": r.currency, "vendor": r.vendor,
                                  "warranty": r.warranty, "notes": r.notes} for r, a in rows])


async def import_repairs(db: AsyncSession, content: bytes, user_id: int, dry_run: bool) -> dict[str, Any]:
    serials, ids = await _asset_lookup(db)
    good: list[tuple[int, s.RepairCreate]] = []
    errors = []
    for n, r in enumerate(_read(content), start=2):
        try:
            data = s.RepairCreate(repair_date=_day(r.get("repair_date", "")) or None, issue=r.get("issue", ""),
                                  status=r.get("status") or "Complete", cost=_money(r.get("cost", "")), currency=(r.get("currency") or None),
                                  vendor=r.get("vendor") or None, warranty=r.get("warranty") or None, notes=r.get("notes") or None)
            good.append((_asset_for(r, serials, ids), data))
        except (ValueError, ValidationError) as e:
            errors.append({"row": n, "message": _problem(e)})
    if not dry_run and not errors:
        await svc.add_repairs(db, good, user_id)
        await log_audit(db, "asset_repair.import", "asset", None, None, user_id=user_id, details=f"Imported {len(good)} repairs from CSV")
    return {"rows": len(good) + len(errors), "valid": len(good), "errors": errors, "imported": 0 if dry_run or errors else len(good)}


# ------------------------------------------------------------------ maintenance
def _components_text(components: list[dict[str, Any]] | None) -> str:
    return "; ".join(f"{c.get('component')}={c.get('status')}" for c in components or [] if c.get("component"))


def _components(v: str) -> list[dict[str, str]]:
    out = []
    for part in re.split(r"[;\n]", v):
        if not part.strip():
            continue
        if "=" not in part:
            raise ValueError(f"Component '{part.strip()}' needs a status, like RAM=Good")
        name, status = part.split("=", 1)
        out.append({"component": name.strip(), "status": status.strip() or "Good"})
    return out


async def export_maintenance(db: AsyncSession) -> str:
    rows = (await db.execute(select(AssetMaintenance, Asset).join(Asset, Asset.id == AssetMaintenance.asset_id)
                             .order_by(AssetMaintenance.maintenance_date.desc(), AssetMaintenance.id.desc()))).all()
    return _csv(MAINTENANCE_COLUMNS, [{"asset_serial": a.serial_number, "asset_id": a.id, "asset_name": a.display_name,
                                       "maintenance_date": m.maintenance_date, "body_condition": m.body_condition,
                                       "operating_system": m.operating_system, "asset_status": m.asset_status,
                                       "components": _components_text(m.components), "notes": m.notes} for m, a in rows])


async def import_maintenance(db: AsyncSession, content: bytes, user_id: int, dry_run: bool) -> dict[str, Any]:
    serials, ids = await _asset_lookup(db)
    good: list[tuple[int, s.MaintenanceCreate]] = []
    errors = []
    for n, r in enumerate(_read(content), start=2):
        try:
            data = s.MaintenanceCreate(maintenance_date=_day(r.get("maintenance_date", "")) or None,
                                       body_condition=r.get("body_condition") or "Good", operating_system=r.get("operating_system") or None,
                                       asset_status=r.get("asset_status") or None, components=_components(r.get("components", "")),
                                       notes=r.get("notes") or None)
            good.append((_asset_for(r, serials, ids), data))
        except (ValueError, ValidationError) as e:
            errors.append({"row": n, "message": _problem(e)})
    if not dry_run and not errors:
        warm = await svc._warm(db, Asset, {aid for aid, _ in good})  # noqa: F841 (keeps them in the session)
        audits = AuditBatch()
        for aid, data in good:
            await svc.add_maintenance(db, aid, data, user_id, audits)
        await audits.write(db)
    return {"rows": len(good) + len(errors), "valid": len(good), "errors": errors, "imported": 0 if dry_run or errors else len(good)}


# ------------------------------------------------------------------ spec templates
async def export_templates(db: AsyncSession) -> str:
    rows = (await db.execute(select(AssetTypeTemplate).order_by(func.lower(AssetTypeTemplate.asset_type)))).scalars().all()
    return _csv(TEMPLATE_COLUMNS, [{"asset_type": t.asset_type, "attributes": " | ".join(t.attributes or [])} for t in rows])


async def import_templates(db: AsyncSession, content: bytes, user_id: int, dry_run: bool) -> dict[str, Any]:
    good: list[tuple[str, list[str]]] = []
    errors = []
    for n, r in enumerate(_read(content), start=2):
        asset_type = (r.get("asset_type") or "").strip()
        attrs = [a.strip() for a in re.split(r"[|,;]", r.get("attributes", "")) if a.strip()]
        if not asset_type:
            errors.append({"row": n, "message": "asset_type is empty"})
        elif len(asset_type) > 100:
            errors.append({"row": n, "message": "asset_type is longer than 100 characters"})
        else:
            good.append((asset_type, attrs))
    if not dry_run and not errors:
        for asset_type, attrs in good:
            await svc.upsert_template(db, asset_type, s.TemplateUpsert(attributes=attrs), user_id)
    return {"rows": len(good) + len(errors), "valid": len(good), "errors": errors, "imported": 0 if dry_run or errors else len(good)}
