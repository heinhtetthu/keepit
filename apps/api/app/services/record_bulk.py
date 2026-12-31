"""Bulk add: many records that share most of their values, each with its own holder."""
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppException, ConflictException, ValidationException
from app.models.assignment import RecordAssignment
from app.models.employee import Employee
from app.models.record import Record
from app.models.shared_account import SharedAccount
from app.schemas.record import BulkRecordCreate, RecordCreate, RecordValueInput
from app.services import assignment as seats
from app.services.record import lock_type, new_record, save_records


def _message(e: AppException) -> str:
    return e.detail["error"]["message"] if isinstance(e.detail, dict) else str(e.detail)


async def bulk_create(db: AsyncSession, record_type_id: int, data: BulkRecordCreate, user_id: int) -> dict[str, Any]:
    """All rows in one transaction: if one is refused, nothing is saved and the message names the row.

    A row's values win over the shared ones. Picking an employee or shared account fills the type's holder,
    email and (when they have exactly one) business unit. Rows without a name are called
    "{product or base name} - {holder}", or "{base name} 1, 2, 3" on types without a holder.
    """
    record_type = await lock_type(db, record_type_id)
    if not record_type.bulk_add:
        raise ConflictException(f"Bulk add is off for {record_type.name}. It can be switched on under Record types.")
    assignee_f, email_f, bu_f = seats._assignee_field(record_type), seats._email_field(record_type), seats._bu_field(record_type)
    if not record_type.track_ownership:
        email_f = None  # elsewhere an email field is just a value like any other
    product_f = seats._find_field(seats.PRODUCT_NAMES, record_type)
    ids = {r.employee_id for r in data.rows if r.employee_id is not None}
    employees = {e.id: e for e in (await db.execute(select(Employee).where(Employee.id.in_(ids)))).scalars()} if ids else {}
    ids = {r.shared_account_id for r in data.rows if r.shared_account_id is not None}
    accounts = {a.id: a for a in (await db.execute(select(SharedAccount).where(SharedAccount.id.in_(ids)))).scalars()} if ids else {}
    if assignee_f is None and any(r.employee_id or r.shared_account_id or (r.holder or "").strip() for r in data.rows):
        raise ValidationException(f"{record_type.name} records have no holder field")

    # Names are unique per type, records in Trash included.
    taken = {n.lower() for n in (await db.execute(select(Record.name).where(Record.record_type_id == record_type_id))).scalars()}
    given: set[str] = set()
    for i, r in enumerate(data.rows, 1):
        name = (r.name or "").strip()
        if name and (name.lower() in taken or name.lower() in given):
            raise ConflictException(f"Row {i}: a record named '{name}' already exists in this record type"
                                    if name.lower() in taken else f"Row {i}: the name '{name}' is used twice")
        if name:
            given.add(name.lower())
    taken |= given

    def free_name(base: str) -> str:
        name, n = base, 1
        while name.lower() in taken:
            n += 1
            name = f"{base} #{n}"
        taken.add(name.lower())
        return name

    shared = {v.field_id: v.value for v in data.values}
    created: list[tuple[Record, seats.Holder | None]] = []
    for i, r in enumerate(data.rows, 1):
        employee = None
        if r.employee_id is not None:
            employee = employees.get(r.employee_id)
            if employee is None:
                raise ValidationException(f"Row {i}: that employee no longer exists")
        elif r.shared_account_id is not None:
            employee = accounts.get(r.shared_account_id)
            if employee is None:
                raise ValidationException(f"Row {i}: that shared account no longer exists")
        holder = employee.name if employee else (r.holder or "").strip() or None
        values = dict(shared)
        if assignee_f is not None:
            # The holder belongs to the row, never to the shared values.
            values[assignee_f.id] = holder
            if email_f is not None:
                values[email_f.id] = employee.email if employee else None
            if bu_f is not None and employee is not None and len(employee.business_units or []) == 1:
                values[bu_f.id] = employee.business_units[0]
        values.update({v.field_id: v.value for v in r.values})
        name = (r.name or "").strip()
        if not name:
            base = (data.base_name or "").strip() or str((product_f and values.get(product_f.id)) or record_type.name)
            if assignee_f is not None:
                product = str((product_f and values.get(product_f.id)) or base)
                name = free_name(f"{product} - {holder or seats.UNASSIGNED}"[:480])
            else:
                name = free_name(base[:480])
        try:
            record = new_record(record_type, RecordCreate(
                name=name, status=data.status,
                values=[RecordValueInput(field_id=k, value=v) for k, v in values.items() if v not in (None, "", [])]), user_id)
        except AppException as e:
            raise ValidationException(f"Row {i}: {_message(e)}")
        created.append((record, employee))
    await save_records(db, record_type, [r for r, _ in created], user_id)
    if record_type.track_ownership and assignee_f is not None:
        for record, employee in created:
            # First entry of "Who had it", linked to its holder straight away.
            entry: RecordAssignment = seats._baseline_entry(record, record_type)
            seats.link(entry, employee)
            entry.created_by = user_id
            db.add(entry)
        await db.flush()
    return {"created": len(created), "items": [{"id": r.id, "name": r.name} for r, _ in created]}
