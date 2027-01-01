"""One workspace as a PostgreSQL dump (Settings > Your data > SQL file).

pg_dump copies a whole database, every company in it and the values as they are
stored. This writes one workspace only: its tables, rows, keys and indexes as
plain SQL that loads into an empty PostgreSQL database, with protected values
(Secret fields, message texts) readable, because nobody else holds Keepit's
encryption keys.

Every table is either written or named in LEFT_OUT; a test fails when a new
table is in neither, so nothing is left out (or let out) by accident.
"""
import json
from datetime import date, datetime, timezone
from decimal import Decimal
from functools import lru_cache
from pathlib import Path

from sqlalchemy import LargeBinary, MetaData, Table, Text, and_, cast, func, or_, select
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import AddConstraint, CreateIndex, CreateTable

from app.core.exceptions import ValidationException
from app.db.base import Base
from app.db.session import AsyncSessionLocal, use_workspace
from app.services.encryption import PREFIX
from app.services.sensitive import unpack

# Keepit's own tables, sign-in material and work in progress.
LEFT_OUT = {
    "payment_methods", "plan_prices", "support_access",                 # Keepit's business, not the customer's
    "api_tokens", "auth_sessions", "password_reset_tokens", "signup_requests",
    "webauthn_challenges", "webauthn_credentials",                      # ways to sign in
    "rate_buckets", "report_jobs", "data_exports", "export_schedules",  # jobs, and the password of these files
}
# Tables without a workspace_id of their own.
SHARED = {"workspaces", "permissions", "role_permissions", "user_roles", "notification_recipient_bots"}
# Sign-in secrets inside tables that are written: the column stays, its value does not.
BLANK = {"users": {"hashed_password": "", "mfa_secret": None, "mfa_pending_secret": None, "mfa_pending_at": None,
                   "mfa_last_step": None, "mfa_recovery_hashes": None},
         "telegram_bots": {"bot_token": ""}}
BATCH = 200
_PG = postgresql.dialect()

HEADER = """-- Keepit database copy
-- Workspace: {name}
-- Made:      {when} UTC
--
-- Load it into a new, empty PostgreSQL database (version 15 or later):
--   createdb keepit_copy
--   psql -d keepit_copy -v ON_ERROR_STOP=1 -f {file}
--
-- It holds this workspace's rows, including what is in Trash, the activity log
-- and the values of Secret fields. Keep it somewhere safe.
-- Left out: passwords, authenticator and passkey secrets, API tokens, Telegram
-- bot tokens and the keys saved in Settings. Uploaded files are in the ZIP
-- export; the documents table holds their details.

SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
BEGIN;
"""


def one_line(text: str) -> str:
    """A name people typed, safe inside a comment: a line break would end the comment."""
    return " ".join("".join(c if c.isprintable() else " " for c in text).split())


@lru_cache
def copied_tables() -> list[Table]:
    """Our own copy of the written tables, free to change for the file."""
    import app.models  # noqa: F401  (registers every table)
    md = MetaData()
    for table in Base.metadata.sorted_tables:
        table.to_metadata(md)
    names = [t.name for t in Base.metadata.sorted_tables if t.name not in LEFT_OUT]
    for table in md.tables.values():
        if "workspace_id" in table.c:
            table.c.workspace_id.server_default = None  # Keepit's session setting means nothing elsewhere
    return [md.tables[n] for n in names]


def _quote(text: str) -> str:
    return "'" + text.replace("'", "''") + "'"


def literal(v) -> str:
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, Decimal)):
        return str(v)
    if isinstance(v, (datetime, date)):
        return _quote(v.isoformat())
    if isinstance(v, (bytes, memoryview)):
        return _quote("\\x" + bytes(v).hex())
    if isinstance(v, str):
        return _quote(v)
    raise TypeError(f"No SQL for {type(v).__name__}")


def _rows_of(table: Table, workspace_id: int):
    """Which rows of a table belong to the workspace, said in the query itself as well as by RLS."""
    t = Base.metadata.tables
    people = select(t["users"].c.id).where(t["users"].c.workspace_id == workspace_id, t["users"].c.support_for_id.is_(None),
                                           t["users"].c.is_platform_admin.is_(False))
    roles = select(t["roles"].c.id).where(or_(t["roles"].c.workspace_id == workspace_id, t["roles"].c.workspace_id.is_(None)))
    c = t[table.name].c
    match table.name:
        case "workspaces":
            return c.id == workspace_id
        case "permissions":
            return None
        case "roles":
            return c.id.in_(roles)
        case "role_permissions":
            return c.role_id.in_(roles)
        case "user_roles":
            return and_(c.user_id.in_(people), c.role_id.in_(roles))
        case "notification_recipient_bots":
            return c.bot_id.in_(select(t["telegram_bots"].c.id).where(t["telegram_bots"].c.workspace_id == workspace_id))
        case "users":
            return c.id.in_(people)
    rule = c.workspace_id == workspace_id
    # What Keepit's own people left behind in tables that need a person goes with them.
    for fk in t[table.name].foreign_keys:
        if fk.column.table.name == "users" and not fk.parent.nullable:
            rule = and_(rule, fk.parent.in_(people))
    return rule


def _readable(stored: str | None) -> str | None:
    """A record's value as JSON text, with a Secret field's value decrypted. Others stay exactly as stored."""
    value = json.loads(stored) if stored and '"secret"' in stored else None
    if isinstance(value, dict) and value.get("secret"):
        return json.dumps({"value": unpack(value)}, ensure_ascii=False)
    return stored


def _columns(table: Table, people: set[int]):
    """(how to write a value) for each column, in order."""
    out = []
    blank = BLANK.get(table.name, {})
    for col in table.columns:
        is_person = any(fk.column.table.name == "users" for fk in Base.metadata.tables[table.name].c[col.name].foreign_keys)
        if col.name in blank:
            out.append(lambda v, b=blank[col.name]: literal(b))
        elif is_person:
            out.append(lambda v: literal(v if v in people else None))
        elif table.name == "record_values" and col.name == "value":
            out.append(lambda v: literal(_readable(v)))
        elif table.name == "system_settings" and col.name == "value":
            out.append(lambda v: literal("" if v and v.startswith(PREFIX) else v))
        else:
            out.append(literal)
    return out


async def write_sql(workspace_id: int, dest: Path, file_name: str, max_bytes: int) -> None:
    """Write the workspace to ``dest``, as it is at one moment (a single snapshot)."""
    tables = copied_tables()
    async with AsyncSessionLocal() as db:
        await use_workspace(db, workspace_id)
        await db.connection(execution_options={"isolation_level": "REPEATABLE READ"})
        t = Base.metadata.tables
        name = (await db.execute(select(t["workspaces"].c.name).where(t["workspaces"].c.id == workspace_id))).scalar_one()
        people = set((await db.execute(select(t["users"].c.id).where(_rows_of(t["users"], workspace_id)))).scalars())
        with dest.open("w", encoding="utf-8", newline="") as out:
            out.write(HEADER.format(name=one_line(name), file=file_name, when=datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M")))
            for table in tables:
                ddl = CreateTable(table, include_foreign_key_constraints=[]).compile(dialect=_PG)
                out.write(f"\n{str(ddl).strip()};\n")
            for table in tables:
                source = t[table.name]
                # Large files (payment slips) are read a few at a time.
                batch = 5 if any(isinstance(c.type, LargeBinary) for c in source.c) else BATCH
                # JSON as the text Postgres holds: reading it into Python would turn 12.50 into 12.5.
                query = select(*(cast(c, Text) if isinstance(c.type, postgresql.JSONB) else c for c in source.c)).order_by(*source.primary_key.columns).execution_options(yield_per=batch)
                rule = _rows_of(table, workspace_id)
                write = _columns(table, people)
                head = f"\nINSERT INTO {table.name} ({', '.join(_PG.identifier_preparer.quote(c.name) for c in table.columns)}) VALUES\n"  # nosec B608 - names come from our own models; values go through literal()
                result = await db.stream(query if rule is None else query.where(rule))
                async for rows in result.partitions(batch):
                    out.write(head)
                    out.write(",\n".join("(" + ", ".join(w(v) for w, v in zip(write, row)) + ")" for row in rows))
                    out.write(";\n")
                    if out.tell() > max_bytes:
                        raise ValidationException("This workspace is too large to export here. Contact Keepit support for a full export.")
            # Links and indexes after the rows: tables refer to each other, and loading is faster.
            out.write("\n")
            for table in tables:
                for fk in sorted(table.foreign_key_constraints, key=lambda f: f.column_keys):
                    if fk.referred_table.name in LEFT_OUT:
                        continue
                    out.write(f"{str(AddConstraint(fk).compile(dialect=_PG)).strip()};\n")
                for index in sorted(table.indexes, key=lambda i: i.name):
                    if index.dialect_options["postgresql"]["using"] != "gin":  # search indexes need an extension
                        out.write(f"{str(CreateIndex(index).compile(dialect=_PG)).strip()};\n")
                if table.autoincrement_column is not None:
                    col = table.autoincrement_column.name
                    top = (await db.execute(select(func.max(t[table.name].c[col])).where(
                        *([r] if (r := _rows_of(table, workspace_id)) is not None else [])))).scalar()
                    if top:
                        out.write(f"SELECT setval(pg_get_serial_sequence('{table.name}', '{col}'), {top});\n")
            out.write("\nCOMMIT;\n")
        await db.rollback()
