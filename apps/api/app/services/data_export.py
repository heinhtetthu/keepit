"""Export all of a workspace's data (Settings > Your data).

The owner asks for an export; the worker builds a ZIP of CSV and JSON files
(assets, employees, records, documents and the lists around them) plus every
uploaded document file, keeps it encrypted under /exports/workspace, and emails
the owner a link to Settings > Your data, where it can be downloaded until it
expires (EXPORT_DAYS). Only the owner may ask for or download an export.
They can also ask for one SQL file instead (app/services/sql_export.py), or have
it sent to admins on Telegram (app/services/scheduled_export.py); the same worker
loop builds those.

The file is encrypted in chunks (a 4-byte length, then a Fernet token), so a
large workspace never has to fit in memory to be written or downloaded.
"""
import asyncio
import csv
import json
import logging
import os
import struct
import zipfile
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from html import escape
from io import StringIO
from pathlib import Path
from secrets import token_urlsafe
from typing import Iterator

from sqlalchemy import and_, inspect, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import ConflictException, ForbiddenException, NotFoundException, ValidationException
from app.db.session import AsyncSessionLocal, use_workspace
from app.models.data_export import DataExport
from app.models.user import User
from app.models.workspace import Workspace
from app.services.email import send_email
from app.services.encryption import cipher
from app.services.texts import N_, email_html, language_of, tr

logger = logging.getLogger("worker.data_export")

ROOT = Path("/exports/workspace")
EXPORT_DAYS = 7
CHUNK = 4 * 1024 * 1024
MAX_BYTES = 4 * 1024 * 1024 * 1024  # 4 GB: bigger workspaces are exported by Keepit support
LEASE = timedelta(minutes=30)
_ID_CHARS = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")


def artifact_path(export_id: str) -> Path:
    if not export_id or any(c not in _ID_CHARS for c in export_id):
        raise ValidationException("Invalid export id")
    return ROOT / f"{export_id}.enc"


def file_name(slug: str, kind: str, made: datetime) -> str:
    return f"keepit-{slug}-{made.strftime('%Y-%m-%d')}.{kind}"


def ensure_owner(user: User) -> None:
    """Exports and closing are for the workspace owner only (not other admins, not Keepit support)."""
    if not user.is_owner or user.support_for_id is not None:
        raise ForbiddenException("Only the workspace owner can do this")


def export_out(e: DataExport) -> dict:
    return {"id": e.id, "status": e.status, "error": e.error, "requested_by_name": e.requested_by_name, "kind": e.kind,
            "created_at": e.created_at, "finished_at": e.finished_at, "expires_at": e.expires_at, "size_bytes": e.size_bytes}


# ------------------------------------------------------------------ request
async def request_export(db: AsyncSession, user: User, kind: str = "zip") -> DataExport:
    ensure_owner(user)
    from app.services.throttle import limit
    await limit(db, f"data-export:{user.workspace_id}", maximum=5, seconds=86400)
    busy = (await db.execute(select(DataExport.id).where(DataExport.workspace_id == user.workspace_id,
                                                         DataExport.destination == "download",
                                                         DataExport.status.in_(("pending", "processing"))))).first()
    if busy:
        raise ConflictException("An export is already being prepared. We will email you when it is ready.")
    e = DataExport(id=token_urlsafe(24), requested_by_id=user.id, requested_by_name=user.name, status="pending", kind=kind,
                   expires_at=datetime.now(timezone.utc) + timedelta(days=EXPORT_DAYS))
    db.add(e)
    await db.flush()
    from app.services.audit import log_audit
    await log_audit(db, "workspace.export_request", "workspace", user.workspace_id, None, user_id=user.id,
                    details="Asked for an SQL file of all workspace data" if kind == "sql" else "Asked for an export of all workspace data")
    return e


async def list_exports(db: AsyncSession, workspace_id: int) -> list[DataExport]:
    return list((await db.execute(select(DataExport).where(DataExport.workspace_id == workspace_id,
                                                           DataExport.destination == "download",
                                                           DataExport.expires_at > datetime.now(timezone.utc))
                                  .order_by(DataExport.created_at.desc()).limit(10))).scalars())


async def get_ready(db: AsyncSession, workspace_id: int, export_id: str) -> DataExport:
    e = await db.get(DataExport, export_id)
    if e is None or e.workspace_id != workspace_id or e.destination != "download":
        raise NotFoundException("Export not found")
    if e.expires_at <= datetime.now(timezone.utc):
        raise ValidationException("This export has expired. Ask for a new one.")
    if e.status != "ready":
        raise ValidationException("This export is not ready yet")
    if not artifact_path(e.id).exists():
        raise NotFoundException("The export file is no longer available. Ask for a new one.")
    return e


def read_chunks(path: Path) -> Iterator[bytes]:
    """Decrypt an export file chunk by chunk (for a streaming download)."""
    f = cipher()
    with path.open("rb") as fh:
        while True:
            head = fh.read(4)
            if not head:
                return
            (n,) = struct.unpack(">I", head)
            yield f.decrypt(fh.read(n))


# ------------------------------------------------------------------ building the ZIP
_SKIP = {"workspace_id", "legacy_source", "legacy_id", "claim_token"}


def _plain(v):
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    if isinstance(v, Decimal):
        return str(v)
    return v


def _row(obj, skip: set[str] = frozenset()) -> dict:
    return {c.key: _plain(getattr(obj, c.key)) for c in inspect(obj).mapper.column_attrs if c.key not in _SKIP | set(skip)}


def _cell(v):
    if isinstance(v, (dict, list)):
        v = json.dumps(v, ensure_ascii=False) if isinstance(v, dict) or any(isinstance(x, (dict, list)) for x in v) \
            else ", ".join(str(x) for x in v)
    if v is None:
        return ""
    # Spreadsheet formula injection: text starting like a formula is shown as text.
    if isinstance(v, str) and v.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + v
    return v


def _csv(rows: list[dict], columns: list[str] | None = None) -> bytes:
    columns = columns or (list(rows[0].keys()) if rows else [])
    out = StringIO()
    w = csv.writer(out)
    w.writerow(columns)
    for r in rows:
        w.writerow([_cell(r.get(c)) for c in columns])
    return ("\ufeff" + out.getvalue()).encode()


def _json(data) -> bytes:
    return json.dumps(data, ensure_ascii=False, indent=2, default=_plain).encode()


def _safe_name(name: str) -> str:
    cleaned = "".join(c if c.isalnum() or c in " ._-()" else "_" for c in (name or "file")).strip(" .")
    return cleaned[:120] or "file"


README = """Keepit data export
==================

Workspace: {name}
Exported:  {when} (UTC), asked for by {by}

Every list is here twice: as CSV (opens in Excel, Numbers or Google Sheets) and
as JSON (exact values, for moving to another system).

  assets.*                 Assets, with assignments, repairs, maintenance and borrows
  employees.*              Employees, departments and business units
  records.json             Every record with all its field values
  records/<type>.csv       One spreadsheet per record type, one column per field
  record_types.json        Record types and their fields
  record_renewals.*        Renewal history; record_assignments.* the seat history
  documents.*              Document details and what each is linked to
  documents/               The uploaded files themselves, named <id>-<file name>
  comments.*, tasks.*      Comments and tasks; teams.* the groups they can be given to
  reference_items.*        Your lists (asset types, brands, locations, vendors...)
  users.*                  People who can sign in (no passwords or security keys)

Left out on purpose: passwords, authenticator and passkey secrets, API tokens,
Telegram bot tokens and the values of Secret fields (reveal those in Keepit).
"""


async def _collect(db: AsyncSession, ws: Workspace) -> list[tuple[str, bytes]]:
    from app.models.asset import Asset, AssetAssignment, AssetBorrow, AssetMaintenance, AssetRepair
    from app.models.assignment import RecordAssignment
    from app.models.business_unit import BusinessUnit
    from app.models.collab import Comment, Task, Team
    from app.models.department import Department
    from app.models.document import Document, DocumentLink
    from app.models.employee import Employee
    from app.models.record import Record, RecordValue
    from app.models.record_type import RecordField, RecordType
    from app.models.reference import ReferenceItem
    from app.models.shared_account import SharedAccount
    from app.models.renewal import RecordRenewal
    from app.services.sensitive import unpack

    files: list[tuple[str, bytes]] = []

    async def table(name: str, model, skip: set[str] = frozenset(), where=None) -> list[dict]:
        q = select(model).order_by(model.id)
        if where is not None:
            q = q.where(where)
        rows = [_row(o, skip) for o in (await db.execute(q)).scalars()]
        files.append((f"{name}.csv", _csv(rows)))
        files.append((f"{name}.json", _json(rows)))
        return rows

    for name, model in (("assets", Asset), ("asset_assignments", AssetAssignment), ("asset_repairs", AssetRepair),
                        ("asset_maintenance", AssetMaintenance), ("asset_borrows", AssetBorrow),
                        ("employees", Employee), ("departments", Department), ("business_units", BusinessUnit),
                        ("reference_items", ReferenceItem), ("record_renewals", RecordRenewal),
                        ("record_assignments", RecordAssignment), ("comments", Comment), ("tasks", Task)):
        await table(name, model)
    accounts = [{**_row(a), "responsible": [e.name for e in a.responsible]} for a in
                (await db.execute(select(SharedAccount).order_by(SharedAccount.id))).scalars()]
    files += [("shared_accounts.csv", _csv(accounts)), ("shared_accounts.json", _json(accounts))]
    teams = [{**_row(t), "members": [m.name for m in t.members]} for t in
             (await db.execute(select(Team).order_by(Team.id))).scalars()]
    files += [("teams.csv", _csv(teams)), ("teams.json", _json(teams))]

    user_cols = {"id", "name", "email", "username", "is_active", "is_superuser", "is_owner", "invitation_pending",
                 "last_login", "created_at", "updated_at"}
    users = [{k: v for k, v in _row(u).items() if k in user_cols} for u in (await db.execute(
        select(User).where(User.support_for_id.is_(None), User.is_platform_admin.is_(False)).order_by(User.id))).scalars()]
    files += [("users.csv", _csv(users)), ("users.json", _json(users))]

    # Record types with their fields, then records (flattened per type and in full).
    types = list((await db.execute(select(RecordType).order_by(RecordType.id))).scalars())
    fields = list((await db.execute(select(RecordField).order_by(RecordField.record_type_id, RecordField.display_order, RecordField.id))).scalars())
    by_type: dict[int, list] = {}
    for f in fields:
        by_type.setdefault(f.record_type_id, []).append(f)
    files.append(("record_types.json", _json([{**_row(t), "fields": [_row(f) for f in by_type.get(t.id, [])]} for t in types])))
    field_of = {f.id: f for f in fields}
    values: dict[int, dict[int, object]] = {}
    for v in (await db.execute(select(RecordValue))).scalars():
        f = field_of.get(v.field_id)
        if f is None or f.field_type == "secret":
            continue
        values.setdefault(v.record_id, {})[v.field_id] = unpack(v.value)
    records = list((await db.execute(select(Record).order_by(Record.record_type_id, Record.id))).scalars())
    full = []
    used_names: set[str] = set()
    for t in types:
        tfields = [f for f in by_type.get(t.id, []) if f.field_type != "secret"]
        labels, seen = [], set()
        for f in tfields:
            label = f.name if f.name not in seen else f"{f.name} ({f.slug})"
            seen.add(label)
            labels.append(label)
        base = ["id", "name", "status", "archived", "deleted_at", "created_at", "updated_at"]
        rows = []
        for r in (r for r in records if r.record_type_id == t.id):
            meta = _row(r)
            vals = values.get(r.id, {})
            rows.append({**{k: meta.get(k) for k in base}, **{lab: vals.get(f.id) for lab, f in zip(labels, tfields)}})
            full.append({**meta, "record_type": t.name, "values": {f.slug: vals.get(f.id) for f in tfields}})
        fname = _safe_name(t.slug or t.name)
        while fname in used_names:
            fname += f"-{t.id}"
        used_names.add(fname)
        files.append((f"records/{fname}.csv", _csv(rows, base + labels)))
    files.append(("records.json", _json(full)))

    # Documents: details and links, then the files themselves (added by the caller, one at a time).
    links: dict[int, list] = {}
    for link in (await db.execute(select(DocumentLink))).scalars():
        links.setdefault(link.document_id, []).append(f"{link.entity_type}:{link.entity_id}")
    docs = []
    for d in (await db.execute(select(Document).order_by(Document.id))).scalars():
        row = {k: v for k, v in _row(d).items() if k != "storage_key"}
        row["linked_to"] = links.get(d.id, [])
        row["file_in_export"] = f"documents/{d.id}-{_safe_name(d.file_name)}"
        docs.append(row)
    files += [("documents.csv", _csv(docs)), ("documents.json", _json(docs))]
    return files


async def _document_keys(db: AsyncSession) -> list[tuple[str, str]]:
    from app.models.document import Document
    return [(f"documents/{i}-{_safe_name(n)}", k) for i, n, k in
            (await db.execute(select(Document.id, Document.file_name, Document.storage_key).order_by(Document.id))).all()]


def _encrypt_file(src: Path, dst: Path) -> None:
    f = cipher()
    with src.open("rb") as fin, dst.open("wb") as fout:
        while chunk := fin.read(CHUNK):
            token = f.encrypt(chunk)
            fout.write(struct.pack(">I", len(token)))
            fout.write(token)
    os.chmod(dst, 0o600)


async def build_zip(workspace_id: int, export_id: str, requested_by: str, dest: Path) -> list[str]:
    """Write the ZIP to ``dest``; returns the document files that could not be read."""
    from app.services.documents.storage import get_storage
    missing: list[str] = []
    async with AsyncSessionLocal() as db:
        await use_workspace(db, workspace_id)
        ws = await db.get(Workspace, workspace_id)
        ws_name = ws.name
        now = datetime.now(timezone.utc)
        info = {"workspace": {"id": ws.id, "name": ws.name, "slug": ws.slug, "plan": ws.plan, "created_at": _plain(ws.created_at)},
                "exported_at": now.isoformat(), "requested_by": requested_by, "export_id": export_id, "format": 1}
        files = await _collect(db, ws)
        keys = await _document_keys(db)
        await db.rollback()
    storage = get_storage()
    with zipfile.ZipFile(dest, "w", compression=zipfile.ZIP_DEFLATED, allowZip64=True) as zf:
        zf.writestr("README.txt", README.format(name=ws_name, when=now.strftime("%Y-%m-%d %H:%M"), by=requested_by))
        zf.writestr("workspace.json", _json(info))
        for name, data in files:
            await asyncio.to_thread(zf.writestr, name, data)
        for name, key in keys:
            try:
                data = await storage.get(key)
            except Exception:
                missing.append(name)
                continue
            # Already-compressed formats (PDF, images, Office) gain little from deflate.
            await asyncio.to_thread(zf.writestr, zipfile.ZipInfo(name, date_time=now.timetuple()[:6]), data, zipfile.ZIP_STORED)
            if dest.stat().st_size > MAX_BYTES:
                raise ValidationException("This workspace is too large to export here. Contact Keepit support for a full export.")
        if missing:
            zf.writestr("MISSING_FILES.txt", "These document files could not be read and are not in this export:\n" + "\n".join(missing))
    return missing


async def process_data_export() -> bool:
    """Build one waiting export. Returns True if there was one."""
    now = datetime.now(timezone.utc)
    async with AsyncSessionLocal() as db, db.begin():
        e = (await db.execute(select(DataExport).where(DataExport.expires_at > now, or_(
            and_(DataExport.status == "pending", or_(DataExport.leased_until.is_(None), DataExport.leased_until <= now)),
            and_(DataExport.status == "processing", DataExport.leased_until < now)))
            .order_by(DataExport.created_at).with_for_update(skip_locked=True).limit(1))).scalar_one_or_none()
        if e is None:
            return False
        e.status, e.claim_token, e.leased_until = "processing", token_urlsafe(24), now + LEASE
        export_id, claim, ws_id, by_id, by_name = e.id, e.claim_token, e.workspace_id, e.requested_by_id, e.requested_by_name
        kind, destination, before = e.kind, e.destination, e.deliveries or []
        e.attempts += 1
        attempts = e.attempts
    ROOT.mkdir(parents=True, exist_ok=True)
    if destination == "telegram":
        await _send_to_telegram(export_id, claim, ws_id, attempts, before)
        return True
    tmp_zip, tmp_enc = ROOT / f"{export_id}.{claim}.zip.tmp", ROOT / f"{export_id}.{claim}.enc.tmp"
    error, size, expires = None, None, None
    try:
        if kind == "sql":
            from app.services.sql_export import write_sql
            async with AsyncSessionLocal() as db:
                await use_workspace(db, ws_id)
                slug = (await db.get(Workspace, ws_id)).slug
            await write_sql(ws_id, tmp_zip, file_name(slug, "sql", now), MAX_BYTES)
        else:
            await build_zip(ws_id, export_id, by_name, tmp_zip)
        size = tmp_zip.stat().st_size
        await asyncio.to_thread(_encrypt_file, tmp_zip, tmp_enc)
    except ValidationException as exc:
        error = exc.detail["error"]["message"]
    except Exception:
        logger.exception("Data export %s failed", export_id)
        error = N_("The export could not be built. Please try again; if it keeps failing, contact Keepit support.")
    finally:
        tmp_zip.unlink(missing_ok=True)
    async with AsyncSessionLocal() as db, db.begin():
        e = (await db.execute(select(DataExport).where(DataExport.id == export_id).with_for_update())).scalar_one_or_none()
        if e is not None and e.claim_token == claim:
            if error is None:
                os.replace(tmp_enc, artifact_path(export_id))
            e.status, e.error, e.size_bytes = ("failed", error, None) if error else ("ready", None, size)
            e.finished_at, e.leased_until, e.claim_token = datetime.now(timezone.utc), None, None
            expires = e.expires_at
    tmp_enc.unlink(missing_ok=True)
    await _tell_owner(ws_id, by_id, error, expires)
    return True


async def _send_to_telegram(export_id: str, claim: str, ws_id: int, attempts: int, before: list[dict]) -> None:
    from app.services import scheduled_export as sched
    try:
        problem, deliveries, size, retry = await sched.send_copy(export_id, ws_id, ROOT / f"{export_id}.{claim}")
    except ValidationException as exc:
        problem, deliveries, size, retry = exc.detail["error"]["message"], before, None, False
    except Exception:
        logger.exception("Database copy %s failed", export_id)
        problem, deliveries, size, retry = N_("The file could not be built"), None, None, True
    now = datetime.now(timezone.utc)
    async with AsyncSessionLocal() as db, db.begin():
        e = (await db.execute(select(DataExport).where(DataExport.id == export_id).with_for_update())).scalar_one_or_none()
        if e is None or e.claim_token != claim:
            return
        if deliveries is None:  # it broke part way: keep what was recorded after each sending
            deliveries = e.deliveries or []
        e.deliveries, e.error, e.size_bytes, e.claim_token, e.leased_until = deliveries, problem, size or e.size_bytes, None, None
        again = bool(problem and retry and attempts <= len(sched.RETRY_AFTER))
        if again:
            e.status, e.leased_until = "pending", now + sched.RETRY_AFTER[attempts - 1]
        else:
            e.status, e.finished_at = ("failed" if problem else "ready"), now
    await sched.record_sent(ws_id, before, deliveries)
    if problem and not again:
        await sched.tell_owner_it_failed(ws_id, problem, deliveries)


async def _tell_owner(workspace_id: int, user_id: int | None, error: str | None, expires: datetime | None) -> None:
    if user_id is None:
        return
    from app.services.billing import keepit_workspace_id
    async with AsyncSessionLocal() as db:
        await use_workspace(db, workspace_id)
        user = await db.get(User, user_id)
        ws = await db.get(Workspace, workspace_id)
        if user is None or not user.is_active or user.invitation_pending:
            return
        email, name, ws_name, lang = user.email, user.name, ws.name, language_of(user)
        await use_workspace(db, None)
        sender = await keepit_workspace_id(db)
    link = f"{get_settings().FRONTEND_URL.rstrip('/')}/settings/data"
    if error:
        subject = tr(lang, "Your Keepit export could not be built")
        body = tr(lang, "We could not build the export of {workspace}: {error}", workspace=ws_name, error=tr(lang, error))
    else:
        subject = tr(lang, "Your Keepit export is ready")
        body = tr(lang, "The export of all {workspace} data is ready. Download it from Settings > Your data "
                        "(sign in as the workspace owner). The link works until {until} UTC.",
                  workspace=ws_name, until=expires.strftime("%Y-%m-%d %H:%M"))
    try:
        button = tr(lang, "Open Settings") if error else tr(lang, "Download your export")
        await send_email(email, subject,
                         email_html(lang, f"<p>{tr(lang, 'Hi {name},', name=escape(name))}</p><p>{escape(body)}</p>"
                                          f"<p><a href=\"{escape(link)}\">{button}</a></p>"), f"{body}\n{link}", workspace_id=sender)
    except Exception:
        logger.exception("Could not email the export notice")


async def cleanup_exports() -> int:
    """Delete expired exports (rows and files) and stray temporary files."""
    now = datetime.now(timezone.utc)
    async with AsyncSessionLocal() as db, db.begin():
        rows = list((await db.execute(select(DataExport).where(DataExport.expires_at < now).limit(100)
                                      .with_for_update(skip_locked=True))).scalars())
        for e in rows:
            artifact_path(e.id).unlink(missing_ok=True)
            await db.delete(e)
    if ROOT.exists():
        for path in ROOT.glob("*.tmp"):
            if path.stat().st_mtime < now.timestamp() - 2 * 3600:
                path.unlink(missing_ok=True)
        for path in ROOT.glob("*.enc"):
            if path.stat().st_mtime < now.timestamp() - (EXPORT_DAYS + 1) * 86400:
                path.unlink(missing_ok=True)
    return len(rows)


async def export_loop():
    while True:
        try:
            await cleanup_exports()
            from app.services.scheduled_export import queue_due
            await queue_due()
            while await asyncio.wait_for(process_data_export(), timeout=LEASE.total_seconds() - 60):
                pass
        except Exception:
            logger.exception("Data export loop failed; it will retry")
        await asyncio.sleep(10)

