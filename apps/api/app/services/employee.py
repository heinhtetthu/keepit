from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictException, NotFoundException
from app.models.employee import Employee
from app.models.shared_account import SharedAccount
from app.schemas.employee import EmployeeCreate, EmployeeUpdate, EmployeeImportRequest, EmployeeBulkUpdate, EmployeeBulkDelete, clean_bus
from app.services.audit import log_audit


EXTRA_FIELDS = {"username", "phone", "regions", "gender", "avatar_url", "join_date", "resignation_date", "department", "country"}


def _clean(v: str | None) -> str | None:
    v = (v or "").strip()
    return v or None


async def _not_shared(db: AsyncSession, name: str) -> None:
    """Licenses name their holder, so an employee and a shared account cannot have the same name."""
    from sqlalchemy import func
    if (await db.execute(select(SharedAccount.id).where(func.lower(SharedAccount.name) == name.strip().lower()))).first():
        raise ConflictException(f"'{name.strip()}' is a shared account. Give the employee another name.")


async def _department_name(db: AsyncSession, name: str | None) -> str | None:
    """Canonical department name for a snapshot: reuse the master entry
    (case-insensitive), adding it to the master list when it is new."""
    from sqlalchemy import func
    from app.models.department import Department
    name = _clean(name)
    if not name:
        return None
    dept = (await db.execute(select(Department).where(func.lower(Department.name) == name.lower()))).scalar_one_or_none()
    if dept is None:
        dept = Department(name=name)
        db.add(dept)
        await db.flush()
    return dept.name


def _serialize(e: Employee) -> dict[str, Any]:
    return {
        "id": e.id,
        "name": e.name,
        "email": e.email,
        "business_units": e.business_units,
        "title": e.title,
        "department": e.department,
        "country": e.country,
        "active": e.active,
        "username": e.username,
        "phone": e.phone,
        "regions": e.regions or [],
        "gender": e.gender,
        "avatar_url": e.avatar_url,
        "join_date": e.join_date,
        "resignation_date": e.resignation_date,
        "created_at": e.created_at,
        "updated_at": e.updated_at,
    }


async def get_employee(db: AsyncSession, employee_id: int) -> dict[str, Any]:
    employee = await db.get(Employee, employee_id)
    if employee is None:
        raise NotFoundException("Employee not found")
    return _serialize(employee)


async def list_employees(db: AsyncSession, include_inactive: bool = False) -> list[dict[str, Any]]:
    q = select(Employee).order_by(Employee.name)
    if not include_inactive:
        q = q.where(Employee.active == True)  # noqa: E712
    rows = (await db.execute(q)).scalars().all()
    return [_serialize(e) for e in rows]


async def employee_stats(db: AsyncSession, assets: bool, allowed: list[int] | None) -> dict[int, dict[str, Any]]:
    """{employee id: assets held, license seats held, assignment history per asset type}, in a few queries for everyone.
    `allowed`: record types this person may see (None = all)."""
    from collections import defaultdict
    from sqlalchemy import func
    from app.models.asset import Asset, AssetAssignment
    from app.services.assignment import tracked_types
    from app.services.shared_account import live_holders
    out: dict[int, dict[str, Any]] = defaultdict(lambda: {"assets": 0, "seats": 0, "assignments": {}})
    if assets:
        for who, n in (await db.execute(select(Asset.employee_id, func.count()).where(
                Asset.employee_id.isnot(None), Asset.deleted_at.is_(None)).group_by(Asset.employee_id))).all():
            out[who]["assets"] = n
        for who, kind, n in (await db.execute(select(AssetAssignment.employee_id, Asset.asset_type, func.count())
                                              .join(Asset, Asset.id == AssetAssignment.asset_id).where(AssetAssignment.employee_id.isnot(None))
                                              .group_by(AssetAssignment.employee_id, Asset.asset_type))).all():
            out[who]["assignments"][kind] = n
    if allowed is None or allowed:
        # The same match as a person's own page: by name, or by the address in the email field.
        names: dict[str, set[int]] = defaultdict(set)
        emails: dict[str, set[int]] = defaultdict(set)
        for who, name, email in (await db.execute(select(Employee.id, Employee.name, Employee.email))).all():
            names[name.strip().lower()].add(who)
            if email:
                emails[email.strip().lower()].add(who)
        for holder, email in (await live_holders(db, await tracked_types(db, allowed))).values():
            for who in names.get(holder.lower(), set()) | emails.get(email.lower(), set()):
                out[who]["seats"] += 1
    return dict(out)


class _Import:
    """People and departments already on file, loaded once, for an import that looks each row up by name."""

    def __init__(self) -> None:
        self.people: dict[str, Employee] = {}
        self.departments: dict[str, str] = {}
        self.shared: set[str] = set()

    @classmethod
    async def load(cls, db: AsyncSession) -> "_Import":
        from app.models.department import Department
        out = cls()
        for e in (await db.execute(select(Employee))).scalars():
            out.people.setdefault((e.name or "").strip().lower(), e)
        out.shared = {n.lower() for n in (await db.execute(select(SharedAccount.name))).scalars()}
        out.departments = {n.lower(): n for n in (await db.execute(select(Department.name))).scalars()}
        return out

    async def department(self, db: AsyncSession, name: str | None) -> str | None:
        key = (name or "").strip().lower()
        if key and key not in self.departments:
            self.departments[key] = await _department_name(db, name) or ""
        return self.departments.get(key) or None


async def _upsert(db: AsyncSession, data: EmployeeCreate, known: _Import) -> tuple[Employee, bool]:
    key = data.name.strip().lower()
    existing = known.people.get(key)
    if existing:
        existing.email = data.email
        existing.business_units = data.resolved_business_units()
        existing.title = data.title
        existing.active = data.active
        if data.phone:
            existing.phone = data.phone
        if data.join_date:
            existing.join_date = data.join_date
        if _clean(data.department):
            existing.department = await known.department(db, data.department)
        if _clean(data.country):
            existing.country = _clean(data.country)
        return existing, True
    employee = Employee(
        name=data.name.strip(),
        email=data.email,
        business_units=data.resolved_business_units(),
        title=data.title,
        active=data.active,
        phone=data.phone,
        join_date=data.join_date,
        department=await known.department(db, data.department),
        country=_clean(data.country),
    )
    db.add(employee)
    known.people[key] = employee
    return employee, False


def func_lower_name(name: str):
    from sqlalchemy import func
    return func.lower(func.btrim(func.coalesce(Employee.name, ""))) == name.strip().lower()


async def import_employees(db: AsyncSession, data: EmployeeImportRequest, user_id: int) -> dict[str, int]:
    created = updated = 0
    known = await _Import.load(db)
    for item in data.items:
        if item.name.strip().lower() in known.shared:
            raise ConflictException(f"'{item.name.strip()}' is a shared account, not an employee")
        _, was_existing = await _upsert(db, item, known)
        if was_existing:
            updated += 1
        else:
            created += 1
    await db.flush()
    await log_audit(db, "employee.import", "settings", None, None, user_id=user_id,
                    details=f"Imported {created} new employees, updated {updated}")
    return {"created": created, "updated": updated}


async def bulk_update_employees(db: AsyncSession, data: EmployeeBulkUpdate, user_id: int) -> dict[str, int]:
    ids = list(dict.fromkeys(data.ids))[:1000]
    rows = (await db.execute(select(Employee).where(Employee.id.in_(ids)))).scalars().all()
    updates: dict[str, Any] = {}
    if data.business_units is not None:
        updates["business_units"] = clean_bus(data.business_units)
    if data.active is not None:
        updates["active"] = data.active
    if "department" in data.model_fields_set:
        updates["department"] = await _department_name(db, data.department)
    if "country" in data.model_fields_set:
        updates["country"] = _clean(data.country)
    for emp in rows:
        for k, v in updates.items():
            setattr(emp, k, v)
    await db.flush()
    await log_audit(db, "employee.bulk_update", "settings", None, None, user_id=user_id,
                    details=f"Bulk-updated {len(rows)} employees")
    return {"updated": len(rows), "deleted": 0}


async def bulk_delete_employees(db: AsyncSession, data: EmployeeBulkDelete, user_id: int) -> dict[str, int]:
    ids = list(dict.fromkeys(data.ids))[:1000]
    rows = (await db.execute(select(Employee).where(Employee.id.in_(ids)))).scalars().all()
    from app.services.collab import forget
    await forget(db, "employee", [e.id for e in rows])
    for emp in rows:
        await db.delete(emp)
    await db.flush()
    await log_audit(db, "employee.bulk_delete", "settings", None, None, user_id=user_id,
                    details=f"Bulk-deleted {len(rows)} employees")
    return {"updated": 0, "deleted": len(rows)}


# ---- CSV / XLSX file import with column matching ----

COLUMN_CANDIDATES: dict[str, tuple[str, ...]] = {
    "name": ("name", "full name", "employee", "employee name", "full_name", "emp_name"),
    "email": ("email", "e-mail", "email address", "mail"),
    "business_units": ("business unit", "business_units", "business_unit", "bu", "unit"),
    "department": ("department", "dept", "department name", "division"),
    "country": ("country", "country name", "nation"),
    "title": ("title", "position", "job title", "role"),
    "phone": ("phone", "phone number", "mobile", "tel", "telephone"),
    "join_date": ("join date", "joined", "joined date", "start date", "hire date"),
}


def _match_columns(headers: list[str]) -> dict[str, int | None]:
    """Exact-name match first, then fuzzy contains - first column wins per field."""
    mapping: dict[str, int | None] = {key: None for key in COLUMN_CANDIDATES}
    for idx, raw in enumerate(headers):
        h = (raw or "").strip().lower().replace("_", " ")
        for key, candidates in COLUMN_CANDIDATES.items():
            if mapping[key] is None and h in candidates:
                mapping[key] = idx
    for idx, raw in enumerate(headers):
        h = (raw or "").strip().lower()
        for key, candidates in COLUMN_CANDIDATES.items():
            if mapping[key] is None and any(c in h for c in candidates):
                mapping[key] = idx
    return mapping


def _read_table_rows(filename: str, content: bytes) -> tuple[list[str], list[list[str]]]:
    """Return (headers, data_rows) from a CSV or XLSX file."""
    from io import BytesIO, StringIO
    import csv
    lower = filename.lower()
    if lower.endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook
        wb = load_workbook(BytesIO(content), read_only=True, data_only=True)
        ws = wb.active
        all_rows = [[("" if c is None else str(c).strip()) for c in row] for row in ws.iter_rows(values_only=True)]
        wb.close()
    else:
        text = content.decode("utf-8-sig", errors="replace")
        sample = text[:2048]
        delimiter = ";" if sample.count(";") > sample.count(",") else ","
        all_rows = list(csv.reader(StringIO(text), delimiter=delimiter))
    # drop fully-empty rows, find the first non-empty row as the header
    non_empty = [r for r in all_rows if any((c or "").strip() for c in r)]
    if not non_empty:
        return [], []
    headers = non_empty[0]
    rows = [r for r in non_empty[1:] if any((c or "").strip() for c in r)]
    return headers, rows


def _parse_date(v: str | None):
    """Accept ISO (2024-03-01) or day/month/year; anything else is ignored."""
    from datetime import datetime
    if not v:
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(v.strip()[:10], fmt).date()
        except ValueError:
            continue
    return None


def _cell(row: list[str], idx: int | None) -> str | None:
    if idx is None or idx >= len(row):
        return None
    val = (row[idx] or "").strip()
    return val or None


def _resolve_mapping(headers: list[str], mapping: dict[str, str | None] | None) -> dict[str, int | None]:
    """Use the user-provided mapping (field → column header) when given, else auto-detect."""
    if mapping:
        lower_headers = [(h or "").strip().lower() for h in headers]
        resolved: dict[str, int | None] = {}
        for key in COLUMN_CANDIDATES:
            wanted = (mapping.get(key) or "").strip().lower()
            resolved[key] = lower_headers.index(wanted) if wanted and wanted in lower_headers else None
        if resolved.get("name") is None:
            raise ConflictException("The Name column must be mapped to import.")
        return resolved
    return _match_columns(headers)


async def import_employee_file(
    db: AsyncSession, filename: str, content: bytes, user_id: int, preview: bool = False,
    mapping: dict[str, str | None] | None = None,
) -> dict[str, Any]:
    headers, rows = _read_table_rows(filename, content)
    if not headers:
        raise ConflictException("The file appears to be empty")

    mapping = _resolve_mapping(headers, mapping)
    if mapping.get("name") is None:
        raise ConflictException(
            "Could not find a name column. Expected a column called 'Name' (or 'Full Name' / 'Employee Name')."
        )

    def row_to_item(row: list[str]) -> EmployeeCreate | None:
        name = (_cell(row, mapping["name"]) or "").strip()
        if not name:
            return None
        bus = _cell(row, mapping.get("business_units"))
        return EmployeeCreate(
            name=name,
            email=_cell(row, mapping["email"]) if mapping.get("email") is not None else None,
            business_units=[bus] if bus else [],
            title=_cell(row, mapping["title"]) if mapping.get("title") is not None else None,
            phone=_cell(row, mapping.get("phone")),
            join_date=_parse_date(_cell(row, mapping.get("join_date"))),
            department=_cell(row, mapping.get("department")),
            country=_cell(row, mapping.get("country")),
            active=True,
        )

    if preview:
        previews = []
        for r in rows[:5]:
            it = row_to_item(r)
            previews.append({
                "name": it.name if it else "",
                "business_units": it.business_units if it else [],
                "email": it.email if it else None,
                "title": it.title if it else None,
                "department": it.department if it else None,
                "country": it.country if it else None,
            })
        return {
            "columns": headers,
            "mapping": {k: (headers[v] if v is not None and v < len(headers) else None) for k, v in mapping.items()},
            "total_rows": len(rows),
            "preview_rows": previews,
        }
    created = updated = skipped = 0
    errors: list[str] = []
    known = await _Import.load(db)
    for n, row in enumerate(rows, start=2):  # row 1 = header
        try:
            item = row_to_item(row)
            if item is None:
                skipped += 1
                errors.append(f"Row {n}: missing name - skipped")
                continue
            if item.email and ("@" not in item.email or item.email.startswith("@") or item.email.endswith("@")):
                skipped += 1
                errors.append(f"Row {n}: invalid email '{item.email}' - skipped")
                continue
            if item.name.strip().lower() in known.shared:
                skipped += 1
                errors.append(f"Row {n}: '{item.name.strip()}' is a shared account - skipped")
                continue
            _, was_existing = await _upsert(db, item, known)
            if was_existing:
                updated += 1
            else:
                created += 1
        except Exception as exc:  # per-row resilience
            skipped += 1
            errors.append(f"Row {n}: {str(exc)[:120]}")
    await db.flush()
    await log_audit(db, "employee.import_file", "settings", None, None, user_id=user_id,
                    details=f"File import {filename}: {created} created, {updated} updated, {skipped} skipped")
    return {
        "created": created,
        "updated": updated,
        "skipped": skipped,
        "errors": errors[:10],
        "total_rows": len(rows),
    }


async def create_employee(db: AsyncSession, data: EmployeeCreate, user_id: int) -> dict[str, Any]:
    dupe = (await db.execute(
        select(Employee).where(func_lower_name(data.name))
    )).scalar_one_or_none()
    if dupe:
        raise ConflictException(f"An employee named '{data.name}' already exists")
    await _not_shared(db, data.name)
    employee = Employee(
        name=data.name.strip(),
        email=data.email,
        business_units=data.resolved_business_units(),
        title=data.title,
        active=data.active,
        **{**data.model_dump(include=EXTRA_FIELDS),
           "department": await _department_name(db, data.department),
           "country": _clean(data.country)},
    )
    db.add(employee)
    await db.flush()
    await db.refresh(employee)
    from app.services.history import employee_snapshot
    await log_audit(db, "employee.create", "settings", employee.id, employee.name, new_values=employee_snapshot(employee),
                    user_id=user_id, details=f"Added employee {employee.name}")
    return _serialize(employee)


async def update_employee(db: AsyncSession, employee_id: int, data: EmployeeUpdate, user_id: int) -> dict[str, Any]:
    employee = (await db.execute(select(Employee).where(Employee.id == employee_id))).scalar_one_or_none()
    if not employee:
        raise NotFoundException("Employee not found")
    from app.services.history import employee_snapshot
    before = employee_snapshot(employee)
    updates = data.model_dump(exclude_unset=True)
    if "name" in updates and updates["name"]:
        dupe = (await db.execute(
            select(Employee).where(func_lower_name(updates["name"]), Employee.id != employee_id)
        )).scalar_one_or_none()
        if dupe:
            raise ConflictException(f"An employee named '{updates['name']}' already exists")
        await _not_shared(db, updates["name"])
        updates["name"] = updates["name"].strip()
    resolved_bus = data.resolved_business_units()
    if resolved_bus is not None:
        updates["business_units"] = resolved_bus
    updates.pop("business_unit", None)
    if "department" in updates:
        updates["department"] = await _department_name(db, updates["department"])
    if "country" in updates:
        updates["country"] = _clean(updates["country"])
    for k, v in updates.items():
        setattr(employee, k, v)
    await db.flush()
    if "name" in updates:
        from app.services.asset import detach_employee_name
        await detach_employee_name(db, employee)
    await db.refresh(employee)
    await log_audit(db, "employee.update", "settings", employee.id, employee.name,
                    old_values=before, new_values=employee_snapshot(employee),
                    user_id=user_id, details=f"Updated employee {employee.name}")
    return _serialize(employee)


async def delete_employee(db: AsyncSession, employee_id: int, user_id: int) -> None:
    employee = (await db.execute(select(Employee).where(Employee.id == employee_id))).scalar_one_or_none()
    if not employee:
        raise NotFoundException("Employee not found")
    name = employee.name
    from app.services.collab import forget
    await forget(db, "employee", [employee_id])
    await db.delete(employee)
    await db.flush()
    await log_audit(db, "employee.delete", "settings", employee_id, name,
                    user_id=user_id, details=f"Deleted employee {name}")
