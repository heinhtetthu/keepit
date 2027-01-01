"""The SQL file (Settings > Your data): it loads into an empty PostgreSQL database, holds one
workspace only and no sign-in secrets, and goes to admins on Telegram when the owner says so."""
import json
import os
import re
from datetime import datetime, timedelta, timezone

import asyncpg
import pytest
from sqlalchemy import select

from tests.test_workspace_data import _admin, _h, _owner, files, mail  # noqa: F401  (fixtures)

pytestmark = pytest.mark.asyncio(loop_scope="session")
OWNER_PASSWORD = "close-co-password"
FILE_PASSWORD = "open-this-file-1"
ODD = "O'Brien \\ -- ; \n\"မြန်မာ\" :x"
URL = os.environ.get("RECORDS_TEST_DB", "").replace("postgresql+asyncpg", "postgresql")
COPY = "records_test_sql_copy"


async def _load(sql: str) -> asyncpg.Connection:
    """Load the file into a new database, as the README line in it says."""
    con = await asyncpg.connect(URL)
    await con.execute(f"DROP DATABASE IF EXISTS {COPY} WITH (FORCE)")
    await con.execute(f"CREATE DATABASE {COPY}")
    await con.close()
    copy = await asyncpg.connect(URL.rsplit("/", 1)[0] + f"/{COPY}")
    await copy.execute(sql)
    return copy


async def _company(client, mail) -> tuple[dict, int, dict]:  # noqa: F811
    """A Pro workspace with an awkward name, a secret, a bot and an admin who has Telegram."""
    h, ws = await _owner(client, mail)
    other = await _admin(client, h, ws)
    await _system_admin("it@closeco.example.com", True)
    r = await client.post("/api/v1/employees", headers=h, json={"name": ODD.replace("\n", " "), "email": "aye@closeco.example.com"})
    assert r.status_code == 201, r.text
    r = await client.post("/api/v1/assets", headers=h, json={"asset_type": "Laptop", "brand": "Dell", "serial_number": "SN-9", "notes": ODD,
                                                             "purchase_cost": "12.50"})
    assert r.status_code == 201, r.text
    t = (await client.post("/api/v1/record-types", headers=h, json={"name": "Keys", "fields": [
        {"name": "Recovery key", "field_type": "secret"}, {"name": "Note", "field_type": "text"}]})).json()
    fields = {f["name"]: f["id"] for f in t["fields"]}
    r = await client.post(f"/api/v1/records/by-type/{t['id']}", headers=h, json={"name": "Laptop key", "values": [
        {"field_id": fields["Recovery key"], "value": "111-222-SECRET"}, {"field_id": fields["Note"], "value": ODD}]})
    assert r.status_code == 201, r.text
    bot = (await client.post("/api/v1/reminders/bots", headers=h, json={"name": "Bot", "bot_token": "123456:AA-token"})).json()["id"]
    return h, ws, {"bot": bot, "other": other}


async def _system_admin(email: str, on: bool) -> None:
    from app.db.session import AsyncSessionLocal
    from app.models.user import User
    async with AsyncSessionLocal() as db, db.begin():
        (await db.execute(select(User).where(User.email == email))).scalar_one().is_superuser = on


async def _chat(client, h, bot, chat_id, user_id, name) -> int:
    r = await client.post("/api/v1/reminders/recipients", headers=h, json={"display_name": name, "telegram_chat_id": chat_id,
                                                                           "telegram_bot_ids": [bot], "user_id": user_id})
    assert r.status_code == 201, r.text
    return r.json()["id"]


async def test_every_table_is_written_or_left_out_on_purpose():
    from app import models  # noqa: F401
    from app.db.base import Base
    from app.services.sql_export import LEFT_OUT, SHARED, copied_tables
    every = set(Base.metadata.tables)
    assert LEFT_OUT <= every and SHARED <= every
    for table in Base.metadata.sorted_tables:
        if table.name not in LEFT_OUT | SHARED:
            assert "workspace_id" in table.c, f"{table.name}: say in app/services/sql_export.py whose rows these are, or leave it out"
    assert {t.name for t in copied_tables()} == every - LEFT_OUT
    # A column that sounds like a sign-in secret must be blanked before it may leave.
    from app.services.sql_export import BLANK
    for t in copied_tables():
        for c in t.columns:
            if re.search(r"password|token|secret|hash", c.name) and not c.name.startswith("must_") and c.name != "claim_token" and c.name != "file_hash":
                assert c.name in BLANK.get(t.name, {}), f"{t.name}.{c.name}"


async def test_owner_downloads_an_sql_file_that_loads(client, mail, files):  # noqa: F811
    from app.services.data_export import process_data_export
    h, ws, more = await _company(client, mail)
    assert (await client.post("/api/v1/workspace/exports", headers=more["other"], json={"kind": "sql"})).status_code == 403
    con = await asyncpg.connect(URL)
    await con.execute("""UPDATE audit_logs SET new_values = '{"cost": 12.50, "big": 12345678901234567890.10}' WHERE id = (SELECT max(id) FROM audit_logs WHERE workspace_id = $1)""", ws)
    await con.close()
    r = await client.post("/api/v1/workspace/exports", headers=h, json={"kind": "sql"})
    assert r.status_code == 202 and r.json()["kind"] == "sql", r.text
    url = f"/api/v1/workspace/exports/{r.json()['id']}/download"
    assert await process_data_export() is True
    assert b"SECRET" not in (files / "exports" / f"{r.json()['id']}.enc").read_bytes()

    # It holds Secret field values, so it asks for the password again.
    assert (await client.get(url, headers=h)).status_code == 403
    assert (await client.post(url, headers=h, json={"password": "wrong"})).status_code == 403
    r = await client.post(url, headers=h, json={"password": OWNER_PASSWORD})
    assert r.status_code == 200 and r.headers["content-disposition"].endswith('.sql"'), r.text
    sql = r.text
    for never in ("$argon2", "123456:AA-token", "enc:v1:", "admin@example.com"):
        assert never not in sql, never

    copy = await _load(sql)
    try:
        for table in await copy.fetch("SELECT table_name FROM information_schema.columns WHERE column_name = 'workspace_id' AND table_name <> 'roles'"):
            others = await copy.fetchval(f"SELECT count(*) FROM {table[0]} WHERE workspace_id IS DISTINCT FROM $1", ws)
            assert others == 0, table[0]
        assert await copy.fetchval("SELECT count(*) FROM workspaces") == 1
        asset = await copy.fetchrow("SELECT notes, purchase_cost, created_at FROM assets")
        assert asset["notes"] == ODD and str(asset["purchase_cost"]) == "12.50" and asset["created_at"].tzinfo
        values = {json.loads(v[0])["value"] for v in await copy.fetch("SELECT value FROM record_values")}
        assert values == {"111-222-SECRET", ODD}
        assert await copy.fetchval("SELECT count(*) FROM users") == 2
        assert await copy.fetchval("SELECT count(*) FROM users WHERE hashed_password <> ''") == 0
        assert await copy.fetchval("SELECT bot_token FROM telegram_bots") == ""
        assert await copy.fetchval("SELECT count(*) FROM audit_logs") > 3
        assert await copy.fetchval("SELECT count(*) FROM audit_logs WHERE new_values::text LIKE '%12345678901234567890.10%12.50%' OR new_values::text LIKE '%12.50%12345678901234567890.10%'") == 1
        # Every table has as many rows as Keepit has, links work, and new rows get free numbers.
        con = await asyncpg.connect(URL)
        for name in ("assets", "employees", "records", "record_values", "record_fields", "reference_items", "user_notifications"):
            assert await copy.fetchval(f"SELECT count(*) FROM {name}") == await con.fetchval(f"SELECT count(*) FROM {name} WHERE workspace_id = $1", ws), name
        await con.close()
        assert await copy.fetchval("SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND convalidated") > 40
        assert await copy.fetchval("INSERT INTO teams (workspace_id, name) VALUES ($1, 'New') RETURNING id", ws) >= 1
        before = await copy.fetchval("SELECT max(id) FROM employees")
        assert await copy.fetchval("INSERT INTO employees (workspace_id, name, active) VALUES ($1, 'New', true) RETURNING id", ws) == before + 1
    finally:
        await copy.close()
        con = await asyncpg.connect(URL)
        await con.execute(f"DROP DATABASE IF EXISTS {COPY} WITH (FORCE)")
        await con.close()


async def test_a_workspace_name_cannot_add_statements():
    from app.services.sql_export import one_line
    assert "\n" not in one_line("Nice\nDROP TABLE users;\r\u2028--") and one_line("Aye  Co") == "Aye Co"


@pytest.fixture
def telegram(monkeypatch):
    """Telegram that remembers the files; chats in ``refuse`` fail."""
    from app.services.notification import TelegramNotificationProvider
    state = {"sent": [], "refuse": set()}

    async def send_document(self, chat_id, path, filename, caption):
        if chat_id in state["refuse"]:
            return False, "Forbidden: bot was blocked by the user"
        state["sent"].append({"chat": chat_id, "token": self.token, "name": filename, "caption": caption, "data": path.read_bytes()})
        return True, None
    monkeypatch.setattr(TelegramNotificationProvider, "send_document", send_document)
    return state


async def _later(hours: float = 0) -> None:
    """Make waiting copies due now."""
    from app.db.session import AsyncSessionLocal
    from app.models.data_export import DataExport
    async with AsyncSessionLocal() as db, db.begin():
        for e in (await db.execute(select(DataExport).where(DataExport.status == "pending"))).scalars():
            e.leased_until = None


async def test_copies_go_to_chosen_admins_on_telegram(client, mail, files, telegram, tmp_path):  # noqa: F811
    import pyzipper
    from app.db.session import AsyncSessionLocal
    from app.models.data_export import ExportSchedule
    from app.services.data_export import process_data_export
    from app.services.scheduled_export import queue_due
    from tests.userhelp import add_user
    h, ws, more = await _company(client, mail)
    people = {u["email"]: u["id"] for u in (await client.get("/api/v1/users", headers=h)).json()["items"]}
    r = await add_user(client, headers=h, json={"email": "viewer@closeco.example.com", "username": "viewer", "name": "Viewer",
                                                "password": "close-co-viewer-1", "is_superuser": False})
    boss = await _chat(client, h, more["bot"], "1001", people["owner@closeco.example.com"], "Cleo's phone")
    it = await _chat(client, h, more["bot"], "1002", people["it@closeco.example.com"], "IT phone")
    viewer = await _chat(client, h, more["bot"], "1003", r.json()["id"], "Viewer phone")
    group = await _chat(client, h, more["bot"], "-1004", people["it@closeco.example.com"], "IT group")

    url = "/api/v1/workspace/export-schedule"
    assert (await client.get(url, headers=more["other"])).status_code == 403
    shown = (await client.get(url, headers=h)).json()
    assert not shown["enabled"] and {a["id"] for a in shown["admins"]} == {boss, it}  # no viewers, no groups
    # A bot nobody is connected to yet can be chosen; one that is switched off cannot.
    backup = (await client.post("/api/v1/reminders/bots", headers=h, json={"name": "Backup bot", "bot_token": "777:BB-token"})).json()["id"]
    off = (await client.post("/api/v1/reminders/bots", headers=h, json={"name": "Off bot", "bot_token": "888:CC-token", "active": False})).json()["id"]
    assert [b["id"] for b in (await client.get(url, headers=h)).json()["bots"]].count(off) == 0
    body = {"enabled": True, "every": "week", "weekday": 2, "hour": 9, "bot_id": backup, "recipient_ids": [boss, it, viewer, group],
            "file_password": FILE_PASSWORD, "password": OWNER_PASSWORD}
    assert (await client.put(url, headers=more["other"], json=body)).status_code == 403
    assert (await client.put(url, headers=h, json={**body, "password": "wrong"})).status_code == 403
    assert (await client.put(url, headers=h, json={**body, "file_password": ""})).status_code == 400
    assert (await client.put(url, headers=h, json={**body, "file_password": "short"})).status_code == 400
    for wrong in (None, off, 999999):
        assert (await client.put(url, headers=h, json={**body, "bot_id": wrong})).status_code == 400
    assert (await client.put(url, headers=h, json={**body, "recipient_ids": [viewer, group]})).status_code == 400
    r = await client.put(url, headers=h, json=body)
    assert r.status_code == 200, r.text
    saved = r.json()
    assert saved["bot_id"] == backup and "777:BB" not in r.text
    assert saved["recipient_ids"] == [boss, it] and saved["has_password"] and FILE_PASSWORD not in r.text
    assert datetime.fromisoformat(saved["next_run_at"]) > datetime.now(timezone.utc)
    con = await asyncpg.connect(URL)
    assert (await con.fetchval("SELECT password FROM export_schedules WHERE workspace_id = $1", ws)).startswith("enc:v1:")
    await con.close()

    # Not due yet; then due once, and the next time is set.
    assert await queue_due() == 0
    async with AsyncSessionLocal() as db, db.begin():
        (await db.execute(select(ExportSchedule))).scalar_one().next_run_at = datetime.now(timezone.utc) - timedelta(days=20)
    telegram["refuse"] = {"1002"}
    assert await queue_due() == 1 and await queue_due() == 0
    emails = len(mail)
    assert await process_data_export() is True
    assert [s["chat"] for s in telegram["sent"]] == ["1001"] and telegram["sent"][0]["token"] == "777:BB-token"
    assert not list((files / "exports").iterdir())  # Keepit keeps no copy
    assert await process_data_export() is False  # the other admin is tried again later, not at once

    sent = telegram["sent"][0]
    assert sent["name"].endswith(".zip") and FILE_PASSWORD not in sent["caption"] and "Close Co" in sent["caption"]
    (tmp_path / "got.zip").write_bytes(sent["data"])
    with pyzipper.AESZipFile(tmp_path / "got.zip") as z:
        name = z.namelist()[0]
        with pytest.raises(RuntimeError):
            z.read(name)
        z.setpassword(FILE_PASSWORD.encode())
        sql = z.read(name).decode()
    assert name.endswith(".sql") and "111-222-SECRET" in sql and sql.rstrip().endswith("COMMIT;")

    # Tried again only for who did not get it; after the last try the owner is told.
    for _ in range(3):
        await _later()
        assert await process_data_export() is True
    await _later()
    assert await process_data_export() is False
    assert [s["chat"] for s in telegram["sent"]] == ["1001"]
    told = [m for m in mail[emails:] if m["subject"] == "A Keepit database copy was not sent"]
    assert len(told) == 1 and told[0]["to"] == "owner@closeco.example.com" and "IT phone" in told[0]["text"]
    last = (await client.get(url, headers=h)).json()["history"][0]
    assert last["status"] == "failed" and {d["name"]: d["ok"] for d in last["deliveries"]} == {"Cleo's phone": True, "IT phone": False}
    assert (await client.get("/api/v1/workspace/exports", headers=h)).json() == []  # not in the downloads
    assert (await client.post(f"/api/v1/workspace/exports/{last['id']}/download", headers=h, json={"password": OWNER_PASSWORD})).status_code == 404

    # Send now. Someone who is no longer an admin does not get it.
    telegram["refuse"], telegram["sent"][:] = set(), []
    await _system_admin("it@closeco.example.com", False)
    assert (await client.post(f"{url}/send", headers=more["other"])).status_code == 403
    assert (await client.post(f"{url}/send", headers=h)).status_code == 202
    assert (await client.post(f"{url}/send", headers=h)).status_code == 409
    assert await process_data_export() is True
    assert [s["chat"] for s in telegram["sent"]] == ["1001"]

    # The bot is removed: nothing is sent with another one, and the owner is told.
    assert (await client.delete(f"/api/v1/reminders/bots/{backup}", headers=h)).status_code == 204
    assert (await client.post(f"{url}/send", headers=h)).status_code == 202
    assert await process_data_export() is True and len(telegram["sent"]) == 1
    shown = (await client.get(url, headers=h)).json()
    assert shown["bot_id"] is None and shown["enabled"] and "Choose another" in shown["history"][0]["error"]
    assert "Choose another" in mail[-1]["text"]
    assert (await client.put(url, headers=h, json={**body, "bot_id": more["bot"], "recipient_ids": [boss]})).status_code == 200

    # Off: nothing is due, and a waiting copy is not sent.
    assert (await client.post(f"{url}/send", headers=h)).status_code == 202
    r = await client.put(url, headers=h, json={"enabled": False})
    assert r.status_code == 200 and r.json()["next_run_at"] is None and not r.json()["enabled"]
    assert await process_data_export() is True and len(telegram["sent"]) == 1
    assert (await client.post(f"{url}/send", headers=h)).status_code == 400


async def test_too_large_for_telegram_is_said_once(client, mail, files, telegram, monkeypatch):  # noqa: F811
    from app.services import scheduled_export
    from app.services.data_export import process_data_export
    h, ws, more = await _company(client, mail)
    me = (await client.get("/api/v1/auth/me", headers=h)).json()["id"]
    chat = await _chat(client, h, more["bot"], "1001", me, "Phone")
    url = "/api/v1/workspace/export-schedule"
    assert (await client.put(url, headers=h, json={"enabled": True, "every": "day", "bot_id": more["bot"], "recipient_ids": [chat], "file_password": FILE_PASSWORD,
                                                   "password": OWNER_PASSWORD})).status_code == 200
    monkeypatch.setattr(scheduled_export, "TELEGRAM_MAX_FILE", 100)
    await client.post(f"{url}/send", headers=h)
    assert await process_data_export() is True
    assert not telegram["sent"] and "50 MB" in (await client.get(url, headers=h)).json()["history"][0]["error"]
    assert mail[-1]["subject"] == "A Keepit database copy was not sent"


async def test_free_workspaces_cannot_send(client, mail, files):  # noqa: F811
    h, _ = await _owner(client, mail)
    r = await client.put("/api/v1/workspace/export-schedule", headers=h, json={"enabled": True, "recipient_ids": [1], "file_password": FILE_PASSWORD,
                                                                              "password": OWNER_PASSWORD})
    assert r.status_code == 402


async def test_next_run():
    from app.models.data_export import ExportSchedule
    from app.services.scheduled_export import next_run
    now = datetime(2027, 1, 31, 3, 0, tzinfo=timezone.utc)  # Sunday 09:30 in Yangon

    def at(**kw):
        return next_run(ExportSchedule(**{"every": "day", "weekday": 0, "monthday": 1, "hour": 9, **kw}), "Asia/Yangon", now).isoformat()
    assert at() == "2027-02-01T02:30:00+00:00"
    assert at(hour=10) == "2027-01-31T03:30:00+00:00"
    assert at(every="week", weekday=6) == "2027-02-07T02:30:00+00:00"
    assert at(every="month", monthday=31) == "2027-02-28T02:30:00+00:00"  # a short month: its last day
    assert at(every="month", monthday=31, hour=10) == "2027-01-31T03:30:00+00:00"


async def test_the_file_reaches_telegram_as_a_document(tmp_path, monkeypatch):
    """The request itself, against a small server that stands in for Telegram."""
    import asyncio
    from app.core.config import get_settings
    from app.services.notification import TelegramNotificationProvider
    got = {}

    async def telegram_server(reader, writer):
        head = (await reader.readuntil(b"\r\n\r\n")).decode()
        size = int(re.search(r"content-length: (\d+)", head, re.I).group(1))
        got.update(line=head.splitlines()[0], body=await reader.readexactly(size))
        ok = b"blocked" not in got["line"].encode()
        body = b'{"ok":true}' if ok else b'{"ok":false,"description":"Forbidden: bot was blocked by the user"}'
        writer.write(b"HTTP/1.1 " + (b"200 OK" if ok else b"403 Forbidden") + b"\r\nContent-Length: %d\r\nConnection: close\r\n\r\n" % len(body) + body)
        await writer.drain()
        writer.close()
    server = await asyncio.start_server(telegram_server, "127.0.0.1", 0)
    monkeypatch.setattr(get_settings(), "TELEGRAM_API_URL", f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}")
    data = os.urandom(300_000)
    (tmp_path / "f").write_bytes(data)
    async with server:
        assert await TelegramNotificationProvider("1:AA").send_document("1001", tmp_path / "f", "keepit-x.zip", "မိတ္တူ") == (True, None)
        assert got["line"].startswith("POST /bot1:AA/sendDocument ") and data in got["body"]
        for part in (b'name="chat_id"\r\n\r\n1001', b'name="document"; filename="keepit-x.zip"', "မိတ္တူ".encode()):
            assert part in got["body"], part
        ok, error = await TelegramNotificationProvider("blocked").send_document("1001", tmp_path / "f", "keepit-x.zip", "x")
        assert not ok and "blocked" in error
