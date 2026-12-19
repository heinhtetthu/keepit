"""One-off import of the AssetWise and Renewly (records) backups into Keepit.

Run inside the backend container, with both backups restored into the same
PostgreSQL server as the databases `stage_assetwise` and `stage_records`:

    docker compose exec -T backend python - < scripts/import_legacy.py

It WIPES every Keepit table (except alembic_version) and then imports:
  * Renewly: record types, fields, options, records, values, assignments,
    renewals, reminder rules, logs, deliveries, recipients, saved views,
    business units, users (passwords keep working) and audit history.
  * AssetWise: reference lists, departments, employees, assets with their
    assignment / repair / maintenance / borrow history, IT log borrows,
    templates, serial settings, users and audit history.
Decisions (agreed with the owner, 2026-11-29):
  * Users merged by email. AssetWise-only users get a temporary password
    (written to backups/imported-user-temp-passwords.txt, mode 600) and must
    change it. The person in LEGACY_ADMIN_EMAIL is the only System Admin.
  * Employees merged by email, then by normalised name; AssetWise wins on
    conflicts, Renewly provides business units.
  * Telegram bot token, AI key and AssetWise documents are NOT imported.
  * AssetWise dates are UTC timestamps of Myanmar-local days; they are
    converted in Asia/Yangon.
"""
import asyncio
import json
import os
import re
import secrets
import string
from datetime import date, datetime, timezone
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import asyncpg

from app.core.security import hash_password
from app.services.audit import seal

YGN = ZoneInfo("Asia/Yangon")
OWNER_DSN = os.environ["MIGRATION_DATABASE_URL"].replace("postgresql+asyncpg://", "postgresql://")
# The one System Admin after the import: set LEGACY_ADMIN_EMAIL when running it.
ADMIN_EMAIL = os.environ["LEGACY_ADMIN_EMAIL"].strip().lower()
PLACEHOLDER_EMAILS = {"test@javelinservices.com"}
BU_ALIASES = {"okulus": "Okulus Offices"}
PASSWORD_FILE = "/tmp/imported-user-temp-passwords.txt"  # copied out to backups/ by the operator


def dsn_for(db: str) -> str:
    return re.sub(r"/[^/?]+(\?|$)", f"/{db}\\1", OWNER_DSN, count=1)


# ------------------------------------------------------------------ cleaning
def clean(v):
    """Trim text, collapse inner whitespace, turn blanks into None."""
    if v is None:
        return None
    if isinstance(v, str):
        v = re.sub(r"\s+", " ", v).strip()
        return v or None
    return v


def email(v):
    v = clean(v)
    return v.lower() if v and "@" in v else None


def norm_name(v):
    return re.sub(r"\s+", " ", re.sub(r"[^a-z ]", "", (v or "").lower())).strip()


def day(v) -> date | None:
    """AssetWise stores days as ISO timestamps of local midnight in UTC; read them in Yangon."""
    v = clean(v)
    if not v:
        return None
    if isinstance(v, date) and not isinstance(v, datetime):
        return v
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
            return date.fromisoformat(v)
        dt = datetime.fromisoformat(v.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            return dt.date()
        return dt.astimezone(YGN).date()
    except ValueError:
        return None


def ts(v) -> datetime | None:
    v = clean(v)
    if not v:
        return None
    if isinstance(v, datetime):
        return v
    try:
        dt = datetime.fromisoformat(v.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def bu(name):
    name = clean(name)
    return BU_ALIASES.get(name.lower(), name) if name else None


def jarr(v) -> list:
    if v is None:
        return []
    if isinstance(v, str):
        try:
            v = json.loads(v)
        except ValueError:
            return []
    return v if isinstance(v, list) else []


def jobj(v) -> dict:
    if v is None:
        return {}
    if isinstance(v, str):
        try:
            v = json.loads(v)
        except ValueError:
            return {}
    return v if isinstance(v, dict) else {}


def temp_password() -> str:
    alphabet = string.ascii_letters + string.digits
    return "Kp-" + "".join(secrets.choice(alphabet) for _ in range(14)) + "7!"


# ------------------------------------------------------------------ helpers
async def columns(con, table):
    rows = await con.fetch("select column_name, is_nullable from information_schema.columns where table_schema='public' and table_name=$1", table)
    return {r["column_name"]: r["is_nullable"] == "YES" for r in rows}


async def copy_table(src, dst, table, transform=None, order="id"):
    """Copy rows with the columns both sides share (ids kept)."""
    scols, dcols = await columns(src, table), await columns(dst, table)
    shared = [c for c in scols if c in dcols]
    rows = await src.fetch(f'select {", ".join(chr(34) + c + chr(34) for c in shared)} from {table} order by {order}')
    out = 0
    for r in rows:
        rec = dict(r)
        if transform:
            rec = transform(rec)
            if rec is None:
                continue
        cols = list(rec)
        await dst.execute(f'insert into {table} ({", ".join(chr(34) + c + chr(34) for c in cols)}) values ({", ".join(f"${i + 1}" for i in range(len(cols)))})',
                          *[json.dumps(v) if isinstance(v, (dict, list)) else v for v in rec.values()])
        out += 1
    return out


async def insert(dst, table, rec: dict, returning="id"):
    cols = list(rec)
    sql = f'insert into {table} ({", ".join(chr(34) + c + chr(34) for c in cols)}) values ({", ".join(f"${i + 1}" for i in range(len(cols)))})'
    vals = [json.dumps(v) if isinstance(v, (dict, list)) else v for v in rec.values()]
    if returning:
        return await dst.fetchval(sql + f" returning {returning}", *vals)
    await dst.execute(sql, *vals)


async def main():
    aw = await asyncpg.connect(dsn_for("stage_assetwise"))
    rc = await asyncpg.connect(dsn_for("stage_records"))
    k = await asyncpg.connect(OWNER_DSN)
    for con in (aw, rc, k):
        await con.set_type_codec("jsonb", encoder=lambda v: v, decoder=json.loads, schema="pg_catalog")
    report: dict[str, object] = {}
    notes: list[str] = []

    assert await k.fetchval("select version_num from alembic_version") == "0008", "Run migrations to 0008 first"

    async with k.transaction():
        # ---------------------------------------------------------- wipe
        tables = [r["tablename"] for r in await k.fetch("select tablename from pg_tables where schemaname='public' and tablename <> 'alembic_version'")]
        await k.execute("TRUNCATE " + ", ".join(f'"{t}"' for t in tables) + " RESTART IDENTITY CASCADE")

    # Permissions and system roles come from Keepit's own catalogue.
    from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
    from app.seed import sync_permissions_and_roles
    engine = create_async_engine(os.environ["MIGRATION_DATABASE_URL"])
    async with AsyncSession(engine) as s:
        await sync_permissions_and_roles(s)
        await s.commit()
    await engine.dispose()

    async with k.transaction():
        role_id = {r["name"]: r["id"] for r in await k.fetch("select id, name from roles")}

        # ---------------------------------------------------------- reference lists (AssetWise)
        kinds = {"reference_asset_types": "asset_type", "reference_brands": "brand", "reference_locations": "location",
                 "reference_regions": "region", "reference_vendors": "vendor"}
        n = 0
        for table, kind in kinds.items():
            seen = set()
            cols = await columns(aw, table)
            order = "sort_order, name" if "sort_order" in cols else "name"
            for r in await aw.fetch(f"select * from {table} order by {order}"):
                r = dict(r)
                name = clean(r["name"])
                if not name or name.lower() in seen:
                    continue
                seen.add(name.lower())
                await insert(k, "reference_items", {"kind": kind, "name": name, "sort_order": r.get("sort_order") or 0, "meta": {},
                                                    "created_at": r.get("created_at") or datetime.now(timezone.utc), "updated_at": r.get("updated_at") or datetime.now(timezone.utc),
                                                    "legacy_source": "assetwise", "legacy_id": r["id"]}, returning=None)
                n += 1
        report["reference items"] = n
        dept_names = []
        for r in await aw.fetch("select * from reference_departments order by name"):
            name = clean(r["name"])
            if name and name.lower() not in {d.lower() for d in dept_names}:
                dept_names.append(name)
                await insert(k, "departments", {"name": name, "created_at": r["created_at"], "updated_at": r["updated_at"]}, returning=None)
        report["departments"] = len(dept_names)
        dept_by_lower = {d.lower(): d for d in dept_names}

        for r in await aw.fetch("select * from asset_type_templates"):
            await insert(k, "asset_type_templates", {"asset_type": r["asset_type"], "attributes": r["attributes"] or [],
                                                     "created_at": r["created_at"], "updated_at": r["updated_at"]}, returning=None)
        for r in await aw.fetch("select * from asset_serial_settings"):
            await insert(k, "asset_serial_settings", {"asset_type": r["asset_type"], "enabled": r["enabled"], "format": r["format"] or "",
                                                      "next_number": r["next_number"] or 1, "reserved_number": r["reserved_number"],
                                                      "created_at": r["created_at"], "updated_at": r["updated_at"]}, returning=None)

        # ---------------------------------------------------------- business units (Renewly, ids kept)
        bus = {}
        for r in await rc.fetch("select * from business_units order by id"):
            name = bu(r["name"])
            if name.lower() in {b.lower() for b in bus.values()}:
                continue
            await insert(k, "business_units", {"id": r["id"], "name": name, "active": r["active"], "created_at": r["created_at"],
                                               "updated_at": r["updated_at"]}, returning=None)
            bus[r["id"]] = name
        report["business units"] = len(bus)

        # ---------------------------------------------------------- users
        rec_users = await rc.fetch("select * from users order by id")
        rec_roles = {r["user_id"]: r["name"] for r in await rc.fetch("select ur.user_id, r.name from user_roles ur join roles r on r.id = ur.role_id")}
        rec_types = {}
        for r in await rc.fetch("select user_id, record_type_id from user_record_type_access"):
            rec_types.setdefault(r["user_id"], []).append(r["record_type_id"])
        all_type_ids = [r["id"] for r in await rc.fetch("select id from record_types order by id")]
        aw_users = await aw.fetch("select * from users order by created_at")
        aw_emp_names = {email(r["email"]): clean(r["name"]) for r in await aw.fetch("select email, name from employees")}

        user_by_email: dict[str, int] = {}
        usernames: set[str] = set()
        access: dict[int, dict] = {}   # user id -> {"assets": level, "records": level, "workspace": bool, "assistant": bool, "types": {id: can_edit}}
        for u in rec_users:
            em = email(u["email"])
            usernames.add(u["username"].lower())
            await insert(k, "users", {
                "id": u["id"], "email": em, "username": u["username"], "name": clean(u["name"]) or em, "hashed_password": u["hashed_password"],
                "is_active": u["is_active"], "is_superuser": False, "last_login": u["last_login"], "session_version": u["session_version"] or 0,
                "mfa_secret": None, "mfa_pending_secret": None, "mfa_recovery_hashes": None, "avatar_base64": u["avatar_base64"],
                "avatar_mime": u["avatar_mime"], "must_change_password": False, "created_at": u["created_at"], "updated_at": u["updated_at"],
                "legacy_source": "renewly", "legacy_id": str(u["id"])}, returning=None)
            user_by_email[em] = u["id"]
            role = rec_roles.get(u["id"]) or ("Super Admin" if u["is_superuser"] else "Viewer")
            level = {"Super Admin": "manager", "Admin": "manager", "Editor": "editor", "Viewer": "viewer"}.get(role, "viewer")
            types = all_type_ids if role == "Super Admin" or u["is_superuser"] else rec_types.get(u["id"], [])
            access[u["id"]] = {"assets": None, "records": level, "workspace": role in ("Super Admin", "Admin"), "assistant": False,
                               "types": {t: level != "viewer" for t in types}}
            if u["mfa_secret"]:
                notes.append(f"{em}: authenticator was on in Renewly; it is off now (secret was encrypted with the old key).")

        temp_passwords = []
        aw_user_map: dict[str, int] = {}
        next_id = max([u["id"] for u in rec_users] or [0]) + 1
        for u in aw_users:
            em = email(u["email"])
            role = (u["role"] or "Viewer").strip()
            assets_level = {"System Admin": "manager", "IT Staff": "editor", "Viewer": "viewer"}.get(role, "viewer")
            if em in user_by_email:
                uid = user_by_email[em]
            else:
                uid = next_id
                next_id += 1
                base = re.sub(r"[^a-z0-9._-]", "", em.split("@")[0]) or f"user{uid}"
                name, i = base, 2
                while name in usernames:
                    name, i = f"{base}{i}", i + 1
                usernames.add(name)
                pw = temp_password()
                temp_passwords.append((em, name, pw))
                await insert(k, "users", {
                    "id": uid, "email": em, "username": name, "name": aw_emp_names.get(em) or em.split("@")[0].replace(".", " ").title(),
                    "hashed_password": hash_password(pw), "is_active": True, "is_superuser": False, "session_version": 0,
                    "must_change_password": True, "created_at": u["created_at"], "updated_at": u["updated_at"],
                    "legacy_source": "assetwise", "legacy_id": u["id"]}, returning=None)
                user_by_email[em] = uid
                access[uid] = {"assets": None, "records": None, "workspace": False, "assistant": False, "types": {}}
            aw_user_map[u["id"]] = uid
            a = access[uid]
            order = [None, "viewer", "editor", "manager"]
            a["assets"] = max(a["assets"], assets_level, key=lambda x: order.index(x))
            a["assistant"] = a["assistant"] or bool(u["assistant_access"])
            a["workspace"] = a["workspace"] or role == "System Admin"

        # The one System Admin, with full access to assets and records.
        admin_id = user_by_email.get(ADMIN_EMAIL)
        assert admin_id, f"{ADMIN_EMAIL} not found in either backup"
        await k.execute("update users set is_superuser = true where id = $1", admin_id)
        access[admin_id].update(assets="manager", records="manager", workspace=True, assistant=True, types={t: True for t in all_type_ids})

        level_role = {("assets", "viewer"): "Assets viewer", ("assets", "editor"): "Assets editor", ("assets", "manager"): "Assets manager",
                      ("records", "viewer"): "Records viewer", ("records", "editor"): "Records editor", ("records", "manager"): "Records manager"}
        for uid, a in access.items():
            names = [level_role[(scope, a[scope])] for scope in ("assets", "records") if a[scope]]
            names += ["Workspace admin"] if a["workspace"] else []
            names += ["AI assistant"] if a["assistant"] else []
            for name in names:
                await insert(k, "user_roles", {"user_id": uid, "role_id": role_id[name]}, returning=None)
        report["users"] = len(user_by_email)

        # ---------------------------------------------------------- employees
        rec_emps = await rc.fetch("select * from employees order by id")
        aw_emps = await aw.fetch("select * from employees order by created_at")
        aw_by_email, aw_by_name = {}, {}
        email_count: dict[str, int] = {}
        for e in aw_emps:
            em = email(e["email"])
            if em:
                email_count[em] = email_count.get(em, 0) + 1
            aw_by_name.setdefault(norm_name(e["name"]), e)
        for e in aw_emps:
            em = email(e["email"])
            if em and em not in PLACEHOLDER_EMAILS and email_count[em] == 1:
                aw_by_email[em] = e

        aw_emp_map: dict[str, int] = {}
        used_aw: set[str] = set()
        used_emails: set[str] = set()
        rec_emp_ids = set()
        merged = 0

        def aw_fields(e):
            regions = [clean(x) for x in jarr(e["regions"]) if clean(x)]
            dept = clean(e["department"])
            return {"title": clean(e["role"]), "gender": clean(e["gender"]), "regions": regions,
                    "department": dept_by_lower.get(dept.lower(), dept) if dept else None,
                    "country": "Myanmar" if regions else None, "join_date": day(e["join_date"]),
                    "resignation_date": day(e["resignation_date"]) if (e["status"] or "").lower() == "resigned" else None,
                    "active": (e["status"] or "Active").lower() != "resigned", "username": clean(e["username"]), "avatar_url": clean(e["avatar_url"])}

        def unique_email(em):
            if not em or em in PLACEHOLDER_EMAILS or em in used_emails:
                return None
            used_emails.add(em)
            return em

        for r in rec_emps:
            em = email(r["email"])
            match = aw_by_email.get(em) if em else None
            if match is not None and match["id"] in used_aw:
                notes.append(f"Renewly employee {clean(r['name'])} ({em}) shares a person with another Renewly row; kept as a separate employee.")
                match = None
            if match is None:
                cand = aw_by_name.get(norm_name(r["name"]))
                match = cand if cand is not None and cand["id"] not in used_aw else None
            units = []
            for x in jarr(r["business_units"]):
                x = bu(x)
                if x and x not in units:
                    units.append(x)
            row = {"id": r["id"], "name": clean(r["name"]), "email": em, "business_units": units, "regions": [], "title": clean(r["title"]),
                   "active": r["active"], "created_at": r["created_at"], "updated_at": r["updated_at"], "legacy_source": "renewly", "legacy_id": str(r["id"])}
            if match is not None:
                used_aw.add(match["id"])
                f = aw_fields(match)
                aw_email = email(match["email"])
                row.update({key: val for key, val in f.items() if val not in (None, []) or key in ("active", "resignation_date")})
                row["name"] = clean(match["name"]) or row["name"]
                if aw_email and aw_email in aw_by_email:
                    row["email"] = aw_email
                row["title"] = f["title"] or row["title"]
                row.update(legacy_source="assetwise", legacy_id=match["id"])
                aw_emp_map[match["id"]] = r["id"]
                merged += 1
            row["email"] = unique_email(row["email"])
            await insert(k, "employees", row, returning=None)
            rec_emp_ids.add(r["id"])

        next_emp = max(rec_emp_ids or {0}) + 1
        for e in aw_emps:
            if e["id"] in used_aw:
                continue
            f = aw_fields(e)
            em = email(e["email"])
            row = {"id": next_emp, "name": clean(e["name"]), "email": unique_email(em if em in aw_by_email or (em and email_count.get(em) == 1) else None),
                   "business_units": [], "created_at": e["created_at"], "updated_at": e["updated_at"], "legacy_source": "assetwise", "legacy_id": e["id"], **f}
            await insert(k, "employees", row, returning=None)
            aw_emp_map[e["id"]] = next_emp
            next_emp += 1
        report["employees"] = {"total": len(rec_emps) + len(aw_emps) - merged, "merged": merged,
                               "renewly only": len(rec_emps) - merged, "assetwise only": len(aw_emps) - merged}
        emp_name = {r["id"]: r["name"] for r in await k.fetch("select id, name from employees")}

        # ---------------------------------------------------------- assets + history (AssetWise)
        asset_map: dict[str, int] = {}
        counts = {"assets": 0, "assignments": 0, "repairs": 0, "maintenance": 0, "borrows": 0}
        borrow_ids: set[str] = set()
        skipped: dict[str, int] = {}

        def skip(kind):
            skipped[kind] = skipped.get(kind, 0) + 1

        for a in await aw.fetch("select * from assets order by created_at"):
            emp = aw_emp_map.get(a["employee_id"]) if a["employee_id"] else None
            status = a["assignment_status"] or ("Assigned" if emp else "Unassigned")
            if status == "Assigned" and not emp:
                status = "Unassigned"
            aid = await insert(k, "assets", {
                "asset_type": clean(a["type"]) or "Other", "other_type_name": clean(a["other_type_name"]), "brand": clean(a["brand"]),
                "model": clean(a["model"]), "serial_number": clean(a["serial_number"]), "location": clean(a["location"]),
                "specs": {key: (clean(v) if isinstance(v, str) else v) for key, v in jobj(a["specs"]).items() if (clean(v) if isinstance(v, str) else v is not None)},
                "purchase_date": day(a["purchase_date"]), "supplier": clean(a["supplier"]), "warranty_end_date": day(a["warranty_end_date"]),
                "employee_id": emp if status == "Assigned" else None, "assignment_status": status,
                "condition_status": a["condition_status"] or "Operational", "created_at": a["created_at"], "updated_at": a["updated_at"] or a["created_at"],
                "legacy_source": "assetwise", "legacy_id": a["id"]})
            asset_map[a["id"]] = aid
            counts["assets"] += 1
            name = " ".join(x for x in (clean(a["brand"]), clean(a["model"])) if x) or clean(a["type"]) or "Asset"

            for h in jarr(a["assignment_history"]):
                start = day(h.get("assignedFrom"))
                hemp = aw_emp_map.get(h.get("employeeId"))
                if not start or not (hemp or h.get("employeeName")):
                    skip("assignment without date or person")
                    continue
                await insert(k, "asset_assignments", {"asset_id": aid, "employee_id": hemp, "employee_name": emp_name.get(hemp) or clean(h.get("employeeName")),
                                                      "assigned_from": start, "assigned_to": day(h.get("assignedTo")), "remark": clean(h.get("remark") or h.get("notes")),
                                                      "legacy_source": "assetwise", "legacy_id": f"{a['id']}:{clean(h.get('id')) or len(skipped)}:{start}"}, returning=None)
                counts["assignments"] += 1
            for h in jarr(a["repair_history"]):
                when = day(h.get("repairDate") or h.get("date"))
                if not when:
                    skip("repair without date")
                    continue
                cost = h.get("cost")
                try:
                    cost = float(str(cost).replace(",", "")) if cost not in (None, "") else None
                except ValueError:
                    cost = None
                await insert(k, "asset_repairs", {"asset_id": aid, "repair_date": when, "issue": clean(h.get("issue")) or "Repair",
                                                  "status": "In Progress" if (h.get("status") or "").lower().startswith("in") else "Complete",
                                                  "cost": cost, "currency": clean(h.get("currency")), "vendor": clean(h.get("vendor")),
                                                  "warranty": clean(h.get("warranty")), "notes": clean(h.get("notes")),
                                                  "legacy_source": "assetwise", "legacy_id": f"{a['id']}:{clean(h.get('id'))}:{when}"}, returning=None)
                counts["repairs"] += 1
            for h in jarr(a["maintenance_log"]):
                when = day(h.get("maintenanceDate") or h.get("date"))
                if not when:
                    skip("maintenance without date")
                    continue
                await insert(k, "asset_maintenance", {"asset_id": aid, "maintenance_date": when, "asset_status": clean(h.get("assetStatus")),
                                                      "operating_system": clean(h.get("operatingSystem")), "body_condition": clean(h.get("bodyCondition")) or "Good",
                                                      "components": h.get("components") or [], "notes": clean(h.get("notes")),
                                                      "legacy_source": "assetwise", "legacy_id": f"{a['id']}:{clean(h.get('id'))}:{when}"}, returning=None)
                counts["maintenance"] += 1
            for h in jarr(a["borrow_history"]):
                bid = clean(h.get("id"))
                bemp = aw_emp_map.get(h.get("borrowedByEmployeeId"))
                when = day(h.get("borrowedDate"))
                if not when:
                    skip("borrow without date")
                    continue
                if bid:
                    borrow_ids.add(bid)
                await insert(k, "asset_borrows", {"asset_id": aid, "item_name": name, "employee_id": bemp,
                                                  "borrower_name": emp_name.get(bemp) or clean(h.get("borrowerName")) or "Unknown",
                                                  "borrower_email": email(h.get("borrowerEmail")), "borrowed_date": when,
                                                  "expected_return_date": day(h.get("expectedReturnDate")), "returned_date": day(h.get("returnedDate")),
                                                  "notes": clean(h.get("notes")), "legacy_source": "assetwise", "legacy_id": f"{a['id']}:{bid}:{when}"}, returning=None)
                counts["borrows"] += 1
        for b in await aw.fetch("select * from it_log_borrows order by created_at"):
            if b["id"] in borrow_ids:
                continue
            bemp = aw_emp_map.get(b["borrowed_by_employee_id"])
            when = day(b["borrowed_date"])
            if not when:
                skip("borrow without date")
                continue
            await insert(k, "asset_borrows", {"asset_id": asset_map.get(b["asset_id"]), "item_name": clean(b["item_name"]) or "Item", "employee_id": bemp,
                                              "borrower_name": emp_name.get(bemp) or clean(b["borrower_name"]) or "Unknown", "borrower_email": email(b["borrower_email"]),
                                              "borrowed_date": when, "expected_return_date": day(b["expected_return_date"]), "returned_date": day(b["returned_date"]),
                                              "notes": clean(b["notes"]), "created_at": b["created_at"], "updated_at": b["updated_at"],
                                              "legacy_source": "assetwise", "legacy_id": b["id"]}, returning=None)
            counts["borrows"] += 1
        # An asset marked Borrowed must have an open borrow.
        await k.execute("""update assets set assignment_status = 'Unassigned' where assignment_status = 'Borrowed'
                           and id not in (select asset_id from asset_borrows where returned_date is null and asset_id is not null and deleted_at is null)""")
        report.update(counts)

        # ---------------------------------------------------------- records side (Renewly, ids kept)
        report["record types"] = await copy_table(rc, k, "record_types", lambda r: {**r, "telegram_bot_id": None, "reminder_field_id": None})
        report["record fields"] = await copy_table(rc, k, "record_fields")
        for r in await rc.fetch("select id, reminder_field_id from record_types where reminder_field_id is not null"):
            await k.execute("update record_types set reminder_field_id = $1 where id = $2", r["reminder_field_id"], r["id"])
        report["field options"] = await copy_table(rc, k, "record_field_options")
        report["records"] = await copy_table(rc, k, "records", lambda r: {**r, "legacy_source": "renewly", "legacy_id": str(r["id"])})
        bu_field_ids = {r["id"] for r in await rc.fetch("select id from record_fields where field_type = 'business_unit'")}

        def fix_value(r):
            if r["field_id"] in bu_field_ids and isinstance(r["value"], dict):
                v = r["value"].get("value")
                r["value"] = {"value": [bu(x) for x in v] if isinstance(v, list) else bu(v)}
            return r
        report["record values"] = await copy_table(rc, k, "record_values", fix_value)
        report["seat assignments"] = await copy_table(rc, k, "record_assignments", lambda r: {
            **r, "employee_id": r["employee_id"] if r["employee_id"] in rec_emp_ids else None, "business_unit": bu(r["business_unit"])})
        report["renewals"] = await copy_table(rc, k, "record_renewals")
        report["reminder rules"] = await copy_table(rc, k, "reminder_rules")
        report["recipients"] = await copy_table(rc, k, "notification_recipients")
        report["reminder logs"] = await copy_table(rc, k, "reminder_logs")
        if (await columns(k, "reminder_deliveries")).get("bot_id"):
            report["reminder deliveries"] = await copy_table(rc, k, "reminder_deliveries", lambda r: {**r, "bot_id": None})
        else:
            notes.append("Reminder delivery attempts were skipped: each needs the Telegram bot, which was not imported.")
        report["saved views"] = await copy_table(rc, k, "saved_views", lambda r: {**r, "scope": "records"})
        for uid, a in access.items():
            for tid, can_edit in a["types"].items():
                await insert(k, "user_record_type_access", {"user_id": uid, "record_type_id": tid, "can_edit": can_edit}, returning=None)

        # ---------------------------------------------------------- settings
        settings = {r["key"]: r["value"] for r in await rc.fetch("select key, value from system_settings")}
        aws = {r["key"]: r["value"] for r in await aw.fetch("select key, value from app_settings")}
        keep = {"timezone": settings.get("timezone") or "Asia/Yangon", "default_currency": (aws.get("default_currency") or "USD").upper(), "app_name": "Keepit"}
        for key, value in keep.items():
            await insert(k, "system_settings", {"key": key, "value": value, "description": f"Imported {key.replace('_', ' ')}"}, returning=None)
        base = keep["default_currency"]
        rates = 0
        for r in await aw.fetch("select * from exchange_rates"):
            code = (r["currency_code"] or "").upper()
            if code and code != base and r["rate"] and r["rate"] > 0:
                await insert(k, "exchange_rates", {"currency": code, "base_currency": base, "rate": r["rate"],
                                                   "rate_date": (r["updated_at"] or r["created_at"]).astimezone(YGN).date(),
                                                   "note": "Imported from AssetWise", "created_by": admin_id}, returning=None)
                rates += 1
        report["exchange rates"] = rates

        # ---------------------------------------------------------- audit history
        entries = []
        for r in await rc.fetch("select * from audit_logs order by timestamp, id"):
            entries.append({"user_id": r["user_id"] if r["user_id"] in access else None, "action": r["action"], "entity_type": r["entity_type"],
                            "entity_id": r["entity_id"], "entity_name": r["entity_name"], "old_values": r["old_values"], "new_values": r["new_values"],
                            "details": r["details"], "ip_address": r["ip_address"], "timestamp": r["timestamp"]})
        aw_action = {"edit-asset": "asset.update", "create-asset": "asset.create", "unassign-asset": "asset.unassign", "delete-asset": "asset.delete",
                     "edit-employee": "employee.update", "create-employee": "employee.create", "deactivate-employee": "employee.update",
                     "reactivate-employee": "employee.update", "delete-employee": "employee.delete", "login": "login",
                     "log-repair": "asset_repair.create", "edit-repair": "asset_repair.update", "delete-repair": "asset_repair.delete",
                     "log-maintenance": "asset_maintenance.create", "edit-maintenance": "asset_maintenance.update",
                     "log-borrow-asset": "borrow.create", "log-it-borrow": "borrow.create", "return-borrowed-asset": "borrow.return",
                     "return-it-borrow": "borrow.return", "delete-it-borrow-log": "borrow.delete", "delete-asset-borrow-log": "borrow.delete",
                     "edit-asset-borrow-log": "borrow.update", "edit-it-borrow-log": "borrow.update", "delete-assignment-history": "asset_assignment.delete",
                     "generate-asset-serial": "asset_serial.update", "save-asset-serial-setting": "asset_serial.update",
                     "save-asset-type-template": "asset_template.update", "upload-document": "document.upload", "edit-document": "document.update",
                     "link-document": "document.link", "update-user-role": "user.access_update", "reset-user-password": "user.update",
                     "update-own-profile": "user.profile_update", "change-password": "user.update", "create-brand": "reference.create",
                     "create-asset_type": "reference.create", "delete-asset_type": "reference.delete", "update-vendor": "reference.update",
                     "update-app-name": "settings.update", "remove-favicon": "settings.branding_favicon_removed",
                     "login-failed": "login_failed", "retire-asset": "asset.update", "create-vendor": "reference.create",
                     "create-location": "reference.create", "create-region": "reference.create", "delete-vendor": "reference.delete",
                     "rename-asset_type": "reference.update", "rename-region": "reference.update", "create-user": "user.create",
                     "delete-user": "user.delete", "enable-2fa": "mfa.enable", "disable-2fa": "mfa.disable", "import-assets": "asset.import",
                     "import-assignment-history": "asset_assignment.import", "import-repair-history": "asset_repair.import",
                     "delete-document": "document.delete", "unlink-document": "document.unlink", "restore-it-borrow-log": "borrow.restore",
                     "update-favicon": "settings.branding_favicon", "update-assistant-settings": "settings.ai",
                     "toggle-assistant-access": "user.access_update", "delete-asset-type-template": "asset_template.delete"}
        etype = {"asset": "asset", "employee": "employee", "user": "user", "settings": "settings", "document": "document", "it-log": "borrow"}
        for r in await aw.fetch("select * from audit_logs order by created_at"):
            actor, target = jobj(r["actor"]), jobj(r["target"])
            act = r["action"] or "unknown"
            action = "asset.assign" if act.startswith("assign-asset-to-") else aw_action.get(act, f"assetwise.{act}"[:50])
            kind = etype.get(target.get("type"), target.get("type") or "assetwise")
            tid = target.get("id")
            entity_id = asset_map.get(tid) if kind == "asset" else aw_emp_map.get(tid) if kind == "employee" else aw_user_map.get(tid) if kind == "user" else None
            changes = (target.get("details") or {}).get("changes") or []
            old = {c.get("field") or c.get("label"): c.get("from") for c in changes if isinstance(c, dict)} or None
            new = {c.get("field") or c.get("label"): c.get("to") for c in changes if isinstance(c, dict)} or None
            who = aw_user_map.get(actor.get("id"))
            detail = target.get("description") or ""
            if not who and actor.get("displayName"):
                detail = f"{detail} (by {actor['displayName']})".strip()
            entries.append({"user_id": who, "action": action, "entity_type": kind[:100], "entity_id": entity_id,
                            "entity_name": clean(target.get("description")), "old_values": old, "new_values": new,
                            "details": (f"Imported from AssetWise: {act}. " + detail).strip()[:2000], "ip_address": None,
                            "timestamp": ts(r["timestamp"]) or r["created_at"]})
        entries.sort(key=lambda e: e["timestamp"])
        for i, e in enumerate(entries, start=1):
            e["id"], e["actor_snapshot"] = i, e["user_id"]
            seal_target = SimpleNamespace(**e)
            seal(seal_target)
            await insert(k, "audit_logs", {**e, "integrity": seal_target.integrity, "created_at": e["timestamp"], "updated_at": e["timestamp"]}, returning=None)
        report["audit entries"] = len(entries)

        # ---------------------------------------------------------- sequences
        for r in await k.fetch("""select c.relname as tbl, a.attname as col, pg_get_serial_sequence(quote_ident(c.relname), a.attname) as seq
                                  from pg_class c join pg_attribute a on a.attrelid = c.oid join pg_namespace n on n.oid = c.relnamespace
                                  where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0
                                  and pg_get_serial_sequence(quote_ident(c.relname), a.attname) is not null"""):
            await k.execute(f"select setval('{r['seq']}', coalesce((select max({r['col']}) from {r['tbl']}), 0) + 1, false)")

    if temp_passwords:
        os.makedirs(os.path.dirname(PASSWORD_FILE), exist_ok=True)
        fd = os.open(PASSWORD_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write("Temporary passwords for users imported from AssetWise. Each must set a new password at first sign-in.\n")
            f.write("Delete this file once everyone has signed in.\n\n")
            for em, name, pw in temp_passwords:
                f.write(f"{em}\tusername: {name}\tpassword: {pw}\n")
    report["temporary passwords written"] = len(temp_passwords)
    report["skipped"] = skipped
    print(json.dumps({"report": report, "notes": notes}, indent=2, default=str))
    for con in (aw, rc, k):
        await con.close()


asyncio.run(main())
