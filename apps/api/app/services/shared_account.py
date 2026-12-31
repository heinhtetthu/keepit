"""Shared accounts: generic holders such as hr@ or finance@ (docs/shared-accounts.md).

Records name their holder, so everything here keeps that name, the Email field and the
"Who had it" entries in step with the account.
"""
from collections import defaultdict
from collections.abc import Iterable
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictException, NotFoundException, ValidationException
from app.models.assignment import RecordAssignment
from app.models.employee import Employee
from app.models.record import Record, RecordValue
from app.models.record_type import RecordType
from app.models.shared_account import SharedAccount
from app.schemas.shared_account import ConvertRequest, SharedAccountIn, SharedAccountUpdate
from app.services import assignment as seats
from app.services.audit import log_audit

_VALUE = RecordValue.value["value"].astext


def _low(v: str | None) -> str:
    return (v or "").strip().lower()


def _row(a: SharedAccount, licenses: int | None) -> dict[str, Any]:
    return {"id": a.id, "name": a.name, "email": a.email, "business_unit": a.business_unit,
            "responsible": [{"id": e.id, "name": e.name, "active": e.active} for e in a.responsible], "needs_license": a.needs_license,
            "notes": a.notes, "licenses": licenses, "created_at": a.created_at}


def _snapshot(a: SharedAccount) -> dict[str, Any]:
    return {"name": a.name, "email": a.email, "business_unit": a.business_unit,
            "responsible": ", ".join(e.name for e in a.responsible) or None, "needs_license": a.needs_license, "notes": a.notes}


async def live_holders(db: AsyncSession, types: list[RecordType], only: set[str] | None = None) -> dict[int, tuple[str, str]]:
    """{record id: (holder, email)} of the live records of these types, in one query.
    `only`: just the values (lower case) that matter."""
    kinds: dict[int, int] = {}
    for rt in types:
        for i, f in enumerate((seats._assignee_field(rt), seats._email_field(rt))):
            if f is not None:
                kinds[f.id] = i
    if not kinds or only == set():
        return {}
    q = (select(RecordValue.record_id, RecordValue.field_id, _VALUE).join(Record, Record.id == RecordValue.record_id)
         .where(RecordValue.field_id.in_(kinds), Record.deleted_at.is_(None), Record.archived.is_(False)))
    if only is not None:
        q = q.where(func.lower(_VALUE).in_(only))
    out: dict[int, list[str]] = defaultdict(lambda: ["", ""])
    for record_id, field_id, value in (await db.execute(q)).all():
        out[record_id][kinds[field_id]] = (value or "").strip()
    return {k: (v[0], v[1]) for k, v in out.items()}


async def list_accounts(db: AsyncSession, allowed: list[int] | None, count: bool) -> list[dict[str, Any]]:
    """Every shared account with the number of licenses it holds (in the types this person sees)."""
    accounts = list((await db.execute(select(SharedAccount).order_by(func.lower(SharedAccount.name)))).scalars())
    if not count:
        return [_row(a, None) for a in accounts]
    who = {_low(x): a.id for a in accounts for x in (a.email, a.name)}
    held: dict[int, int] = defaultdict(int)
    for holder, email in (await live_holders(db, await seats.tracked_types(db, allowed), set(who))).values():
        for account_id in {who[_low(x)] for x in (holder, email) if _low(x) in who}:
            held[account_id] += 1
    return [_row(a, held[a.id]) for a in accounts]


async def _get(db: AsyncSession, account_id: int) -> SharedAccount:
    account = await db.get(SharedAccount, account_id)
    if account is None:
        raise NotFoundException("Shared account not found")
    return account


async def overview(db: AsyncSession, account_id: int, allowed: list[int] | None, count: bool) -> dict[str, Any]:
    account = await _get(db, account_id)
    held = await seats.holdings_for_employee(db, account, allowed) if count else []
    return {"account": _row(account, len(held) if count else None), "seats": held}


async def _check(db: AsyncSession, *, name: str | None = None, email: str | None = None, account_id: int | None = None) -> None:
    """Names and addresses are how licenses find their holder, so each belongs to one holder only."""
    if name is not None or email is not None:
        same = or_(*[func.lower(c) == _low(v) for c, v in ((SharedAccount.name, name), (SharedAccount.email, email)) if v])
        other = (await db.execute(select(SharedAccount).where(same, SharedAccount.id != (account_id or 0)).limit(1))).scalar_one_or_none()
        if other:
            raise ConflictException(f"The shared account '{other.name}' ({other.email}) already uses this name or address")
        same = or_(*[func.lower(c) == _low(v) for c, v in ((Employee.name, name), (Employee.email, email)) if v])
        person = (await db.execute(select(Employee).where(same).limit(1))).scalar_one_or_none()
        if person:
            raise ConflictException(f"'{person.name}' in Employees already uses this name or address. If it is not a person, "
                                    "delete it there first: its licenses keep the name and can then be linked here.")


async def create(db: AsyncSession, data: SharedAccountIn, user_id: int) -> SharedAccount:
    await _check(db, name=data.name, email=data.email)
    account = SharedAccount(**{**data.model_dump(exclude={"responsible_ids"}), "responsible": await _people(db, data.responsible_ids),
                               "business_unit": (data.business_unit or "").strip() or None,
                               "notes": (data.notes or "").strip() or None})
    db.add(account)
    await db.flush()
    await db.refresh(account)
    await log_audit(db, "shared_account.create", "shared_account", account.id, account.name, user_id=user_id,
                    new_values=_snapshot(account), details=f"Added shared account {account.name} ({account.email})")
    return account


async def _write_holder(db: AsyncSession, records: list[Record], types: dict[int, RecordType], names: dict[int, set[str]],
                        account: SharedAccount) -> None:
    """Put the account's name and address (and its unit, where none is set) on records it holds."""
    for r in records:
        rt = types[r.record_type_id]
        assignee_f, email_f, bu_f = seats._assignee_field(rt), seats._email_field(rt), seats._bu_field(rt)
        if assignee_f is not None:
            seats._set_field(r, assignee_f, account.name)
        if email_f is not None:
            seats._set_field(r, email_f, account.email)
        if bu_f is not None and account.business_unit and not seats._values_by_field(r, rt).get(bu_f.slug):
            seats._set_field(r, bu_f, account.business_unit)
        await seats._follow_name(db, r, rt, account.name, names[rt.id])
        r.updated_at = datetime.now(timezone.utc)


async def update_account(db: AsyncSession, account_id: int, data: SharedAccountUpdate, user_id: int) -> SharedAccount:
    account = await _get(db, account_id)
    before, old = _snapshot(account), {_low(account.name), _low(account.email)}
    changes = data.model_dump(exclude_unset=True)
    for k in ("name", "email", "needs_license"):
        if changes.get(k, "") is None:
            changes.pop(k)
    await _check(db, name=changes.get("name"), email=changes.get("email"), account_id=account_id)
    if (ids := changes.pop("responsible_ids", None)) is not None:
        account.responsible = await _people(db, ids, keep=account.responsible)
    for k, v in changes.items():
        setattr(account, k, ((v or "").strip() or None) if k in ("business_unit", "notes") else v)
    await db.flush()
    await db.refresh(account)
    if {_low(account.name), _low(account.email)} != old or before["name"] != account.name:
        # The new name reaches every license it holds, also in record types this person cannot open,
        # or those would lose their holder. So this step runs as a job of the workspace.
        from app.services.billing import in_workspace
        async with in_workspace(db, account.workspace_id):
            types = {rt.id: rt for rt in await seats.tracked_types(db)}
            held = [i for i, (holder, _) in (await live_holders(db, list(types.values()), old)).items() if _low(holder) in old]
            if held:
                records = await seats._get_records(db, held)
                await _write_holder(db, list(records.values()), types, await seats._names_in(db, types), account)
            await db.execute(update(RecordAssignment).where(RecordAssignment.shared_account_id == account.id)
                             .values(employee_name=account.name))
    await log_audit(db, "shared_account.update", "shared_account", account.id, account.name, user_id=user_id,
                    old_values=before, new_values=_snapshot(account), details=f"Updated shared account {account.name}")
    return account


async def delete_account(db: AsyncSession, account_id: int, user_id: int) -> None:
    """Licenses keep the name as a typed holder; "Who had it" keeps it too."""
    account = await _get(db, account_id)
    name = account.name
    await db.delete(account)
    await db.flush()
    await log_audit(db, "shared_account.delete", "shared_account", account_id, name, user_id=user_id,
                    details=f"Deleted shared account {name}")


# ---------------------------------------------------------------- responsible people
async def _people(db: AsyncSession, ids: list[int], keep: Iterable[Employee] = ()) -> list[Employee]:
    """The employees with these ids. Only somebody already responsible may have left."""
    people = list((await db.execute(select(Employee).where(Employee.id.in_(ids)))).scalars()) if ids else []
    if len(people) != len(set(ids)):
        raise ValidationException("A responsible person is not in Employees")
    kept = {e.id for e in keep}
    if gone := [e.name for e in people if not e.active and e.id not in kept]:
        raise ValidationException(f"{', '.join(gone)} no longer works here. Pick active employees to look after shared accounts.")
    return people


async def _looked_after(db: AsyncSession, employee_id: int) -> list[SharedAccount]:
    return list((await db.execute(select(SharedAccount).where(SharedAccount.responsible.any(Employee.id == employee_id))
                                  .order_by(func.lower(SharedAccount.name)))).scalars())


async def looked_after_by(db: AsyncSession, employee_id: int) -> list[dict[str, Any]]:
    """`others`: the active people who also look after it."""
    return [{"id": a.id, "name": a.name, "email": a.email, "others": [e.name for e in a.responsible if e.active and e.id != employee_id]}
            for a in await _looked_after(db, employee_id)]


async def hand_over_from(db: AsyncSession, employee: Employee, to_id: int | None, leaving: bool, user_id: int | None) -> int:
    """Offboarding: someone else takes this person's place. Without anyone, they are only taken off
    the accounts others still look after; the rest keep their name, so it shows that someone is missing."""
    if to_id == employee.id:
        raise ValidationException("Pick someone other than the person who is leaving")
    if to_id is None and not leaving:
        return 0
    to = (await _people(db, [to_id]))[0] if to_id is not None else None
    done = []
    for a in await _looked_after(db, employee.id):
        others = [e for e in a.responsible if e.id != employee.id]
        if to is None and not any(e.active for e in others):
            continue
        a.responsible = others + ([to] if to and to not in others else [])
        done.append(a.name)
    if done:
        await db.flush()
        await log_audit(db, "shared_account.hand_over", "shared_account", None, None, user_id=user_id,
                        details=f"{', '.join(done)[:900]}: {employee.name} replaced by {to.name}" if to
                        else f"{', '.join(done)[:900]}: {employee.name} removed, others still look after them")
    return len(done) if to else 0


async def hand_over_many(db: AsyncSession, ids: list[int], to_ids: list[int], replace: bool, user_id: int) -> int:
    """Set or add the people responsible for several accounts."""
    people = await _people(db, to_ids)
    accounts = list((await db.execute(select(SharedAccount).where(SharedAccount.id.in_(ids)))).scalars())
    for a in accounts:
        a.responsible = people if replace else [*a.responsible, *(e for e in people if e not in a.responsible)]
    if accounts:
        await db.flush()
        await log_audit(db, "shared_account.hand_over", "shared_account", None, None, user_id=user_id,
                        details=f"{', '.join(a.name for a in accounts)[:900]} now {'' if replace else 'also '}looked after by {', '.join(e.name for e in people)}")
    return len(accounts)


# ---------------------------------------------------------------- typed holders
async def _typed(db: AsyncSession, allowed: list[int] | None) -> dict[tuple[str, str], list[tuple[int, str, str]]]:
    """Holders that were typed in, by (holder, email) in lower case: [(record id, holder, email)]."""
    people = (await db.execute(select(Employee.name, Employee.email))).all()
    known = {_low(x) for row in people for x in row if x} | {_low(n) for n in (await db.execute(select(SharedAccount.name))).scalars()}
    out: dict[tuple[str, str], list[tuple[int, str, str]]] = defaultdict(list)
    for record_id, (holder, email) in (await live_holders(db, await seats.tracked_types(db, allowed))).items():
        if holder and holder != seats.UNASSIGNED and _low(holder) not in known and _low(email) not in known:
            out[_low(holder), _low(email)].append((record_id, holder, email))
    return out


async def typed_holders(db: AsyncSession, allowed: list[int] | None) -> list[dict[str, Any]]:
    accounts = {_low(a.email): a for a in (await db.execute(select(SharedAccount))).scalars()}
    out = []
    for (low, low_email), rows in (await _typed(db, allowed)).items():
        account = accounts.get(low_email) or accounts.get(low)
        _, holder, email = rows[0]
        out.append({"holder": holder, "email": email or (holder if "@" in holder else None), "licenses": len(rows),
                    "account_id": account.id if account else None, "account_name": account.name if account else None})
    return sorted(out, key=lambda x: x["holder"].lower())


async def convert(db: AsyncSession, data: ConvertRequest, allowed: list[int] | None, user_id: int) -> dict[str, int]:
    """Give typed holders a shared account. Dates, costs and earlier holders in "Who had it" stay as they are."""
    typed = await _typed(db, allowed)
    created = linked = 0
    types = {rt.id: rt for rt in await seats.tracked_types(db, allowed)}
    editable = select(Record.id).where(Record.record_type_id.in_(types))
    names = await seats._names_in(db, types)
    for item in data.items:
        low = _low(item.holder)
        # The list shows an address typed as the holder as its email too.
        key = next((k for k in ((low, _low(item.holder_email)), (low, "")) if k in typed
                    and (k[1] == _low(item.holder_email) or low == _low(item.holder_email))), None)
        if key is None:
            raise ConflictException(f"'{item.holder}' no longer holds a license under that name. Refresh and try again.")
        rows = typed.pop(key)
        if item.account_id is not None:
            account = await _get(db, item.account_id)
        elif item.account is not None:
            account = await create(db, item.account, user_id)
            created += 1
        else:
            raise ValidationException(f"Say which shared account '{item.holder}' is")
        ids = [r[0] for r in rows]
        records = list((await seats._get_records(db, ids)).values())
        await seats._latest_for(db, records, types)  # adds the first entry where there is none
        # Earlier entries under the same typed name are this account too, unless another
        # address was typed with that name: then only the entries on these licenses are certain.
        same_name = any(k[0] == low for k in typed)
        await db.execute(update(RecordAssignment).where(
            RecordAssignment.employee_id.is_(None), RecordAssignment.shared_account_id.is_(None),
            func.lower(func.btrim(RecordAssignment.employee_name)) == low[:200],
            RecordAssignment.record_id.in_(ids if same_name else editable),
        ).values(shared_account_id=account.id, employee_name=account.name).execution_options(synchronize_session=False))
        await _write_holder(db, records, types, names, account)
        linked += len(ids)
    await log_audit(db, "shared_account.convert", "shared_account", None, None, user_id=user_id,
                    details=f"{', '.join(i.holder for i in data.items)[:900]}: {linked} license(s) linked to shared accounts")
    return {"created": created, "linked": linked}
