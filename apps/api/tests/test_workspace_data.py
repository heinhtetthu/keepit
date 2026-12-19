"""Settings > Your data: the owner's full export, closing a workspace, reopening it,
and the billing worker deleting it for good after 30 days."""
import io
import json
import re
import zipfile
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.core.config import get_settings
from tests.userhelp import add_user

pytestmark = pytest.mark.asyncio(loop_scope="session")
PDF = b"%PDF-1.4\n" + b"0" * 100


@pytest.fixture
def mail(monkeypatch):
    """Never send real email from tests: every sender is replaced."""
    sent = []

    async def fake_send(to, subject, html, text, workspace_id=None):
        sent.append({"to": to, "subject": subject, "text": text})
    for target in ("app.services.signup.send_email", "app.services.billing.send_email",
                   "app.services.data_export.send_email", "app.services.closure.send_email"):
        monkeypatch.setattr(target, fake_send)
    monkeypatch.setattr(get_settings(), "SIGNUP_CHECK_MX", False)
    return sent


@pytest.fixture
def files(tmp_path, monkeypatch):
    from app.services import data_export
    from app.services.documents.storage import LocalStorage, set_storage
    monkeypatch.setattr(data_export, "ROOT", tmp_path / "exports")
    set_storage(LocalStorage(str(tmp_path / "docs")))
    yield tmp_path
    set_storage(None)


def _h(r) -> dict:
    assert r.status_code in (200, 201), r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _owner(client, mail, email="owner@closeco.example.com", password="close-co-password") -> tuple[dict, int]:
    r = await client.post("/api/v1/auth/signup", json={"company_name": "Close Co", "name": "Cleo Owner", "email": email,
                                                       "password": password, "accept_terms": True})
    assert r.status_code == 200, r.text
    token = re.search(r"token=([\w-]+)", mail[-1]["text"]).group(1)
    h = _h(await client.post("/api/v1/auth/signup/confirm", json={"token": token}))
    ws = (await client.get("/api/v1/workspace/plan", headers=h)).json()["workspace"]["id"]
    return h, ws


async def _admin(client, owner, ws: int) -> dict:
    from app.db.session import AsyncSessionLocal
    from app.models.workspace import Workspace
    async with AsyncSessionLocal() as db:  # Pro, so a second user fits
        w = await db.get(Workspace, ws)
        w.plan, w.plan_expires_at = "pro", datetime.now(timezone.utc) + timedelta(days=365)
        await db.commit()
    r = await add_user(client, headers=owner, json={"email": "it@closeco.example.com", "username": "it", "name": "IT Admin",
                                                                "password": "close-co-admin-1", "is_superuser": True})
    assert r.status_code == 201, r.text
    return _h(await client.post("/api/v1/auth/login", json={"identifier": "it@closeco.example.com", "password": "close-co-admin-1"}))


async def test_owner_exports_everything(client, mail, files):
    from app.services.data_export import process_data_export
    h, ws = await _owner(client, mail)
    r = await client.post("/api/v1/employees", headers=h, json={"name": "Aye Aye", "email": "aye@closeco.example.com"})
    assert r.status_code == 201, r.text
    r = await client.post("/api/v1/assets", headers=h, json={"asset_type": "Laptop", "brand": "Dell", "model": "=cmd", "serial_number": "SN-9"})
    assert r.status_code == 201, r.text
    r = await client.post("/api/v1/documents", headers=h, files={"file": ("invoice.pdf", PDF, "application/pdf")}, data={"category": "Invoice"})
    assert r.status_code == 201, r.text

    # Other admins can't export or close; only the owner.
    other = await _admin(client, h, ws)
    assert (await client.post("/api/v1/workspace/exports", headers=other)).status_code == 403
    assert (await client.get("/api/v1/workspace/exports", headers=other)).status_code == 403

    r = await client.post("/api/v1/workspace/exports", headers=h)
    assert r.status_code == 202 and r.json()["status"] == "pending", r.text
    export_id = r.json()["id"]
    assert (await client.post("/api/v1/workspace/exports", headers=h)).status_code == 409  # one at a time
    assert (await client.get(f"/api/v1/workspace/exports/{export_id}/download", headers=h)).status_code == 400

    assert await process_data_export() is True
    assert await process_data_export() is False
    listed = (await client.get("/api/v1/workspace/exports", headers=h)).json()
    assert listed[0]["status"] == "ready" and listed[0]["size_bytes"] > 0
    assert mail[-1]["to"] == "owner@closeco.example.com" and mail[-1]["subject"] == "Your Keepit export is ready"
    assert "/settings/data" in mail[-1]["text"]
    # The file at rest is encrypted, not a readable ZIP.
    stored = (files / "exports" / f"{export_id}.enc").read_bytes()
    assert b"Aye Aye" not in stored and not stored.startswith(b"PK")

    r = await client.get(f"/api/v1/workspace/exports/{export_id}/download", headers=h)
    assert r.status_code == 200 and r.headers["content-type"] == "application/zip"
    assert "keepit-" in r.headers["content-disposition"]
    z = zipfile.ZipFile(io.BytesIO(r.content))
    names = set(z.namelist())
    for n in ("README.txt", "workspace.json", "assets.csv", "assets.json", "employees.csv", "records.json",
              "record_types.json", "documents.csv", "documents.json", "users.csv"):
        assert n in names, n
    assert any(n.startswith("records/") and n.endswith(".csv") for n in names)
    doc = json.loads(z.read("documents.json"))[0]
    assert z.read(doc["file_in_export"]) == PDF and "storage_key" not in doc
    assert "Aye Aye" in z.read("employees.csv").decode()
    assert "'=cmd" in z.read("assets.csv").decode()  # formula injection defused in CSV
    users = json.loads(z.read("users.json"))
    assert users and all("hashed_password" not in u and "mfa_secret" not in u for u in users)
    assert json.loads(z.read("workspace.json"))["workspace"]["id"] == ws

    # Another workspace can't see or download it.
    demo = _h(await client.post("/api/v1/auth/login", json={"identifier": "admin@example.com", "password": "admin12345"}))
    assert (await client.get(f"/api/v1/workspace/exports/{export_id}/download", headers=demo)).status_code == 404
    assert (await client.get("/api/v1/workspace/exports", headers=demo)).json() == []


async def test_close_reopen_and_delete_after_30_days(client, mail, files, capsys):
    from app.db.session import AsyncSessionLocal
    from app.models.audit import AuditLog
    from app.models.document import Document
    from app.models.user import User
    from app.models.workspace import Workspace
    from app.services.billing import run_billing_cycle

    from app.tools.create_platform_admin import create
    assert await create("ops@keepit.example.com", "ops", "Ops Person") == 0  # the staff workspace keeps the deletion record
    h, ws = await _owner(client, mail, email="boss@closeco.example.com", password="boss-close-password")
    r = await client.post("/api/v1/documents", headers=h, files={"file": ("contract.pdf", PDF, "application/pdf")}, data={"category": "Contract"})
    assert r.status_code == 201, r.text
    other = await _admin(client, h, ws)
    assert (await client.post("/api/v1/workspace/close", headers=other, json={"password": "close-co-admin-1"})).status_code == 403

    r = await client.post("/api/v1/workspace/close", headers=h, json={"password": "wrong password"})
    assert r.status_code == 403
    assert (await client.get("/api/v1/workspace/closure", headers=h)).json()["status"] == "active"

    r = await client.post("/api/v1/workspace/close", headers=h, json={"password": "boss-close-password"})
    assert r.status_code == 200, r.text
    closed = r.json()
    assert closed["status"] == "closed" and closed["retention_days"] == 30
    delete_after = datetime.fromisoformat(closed["delete_after"])
    assert timedelta(days=29) < delete_after - datetime.now(timezone.utc) <= timedelta(days=30)
    assert any(m["subject"] == "Your Keepit workspace is closed" for m in mail)

    # Closed at once: the app is locked for everyone, but the owner can still reopen or export.
    r = await client.get("/api/v1/assets", headers=h)
    assert r.status_code == 423 and r.json()["detail"]["error"]["code"] == "WORKSPACE_CLOSED"
    assert (await client.get("/api/v1/assets", headers=other)).status_code == 423
    plan = (await client.get("/api/v1/workspace/plan", headers=h)).json()
    assert plan["status"] == "closed" and plan["delete_after"]
    assert (await client.post("/api/v1/workspace/exports", headers=h)).status_code == 202
    assert (await client.post("/api/v1/workspace/close", headers=h, json={"password": "boss-close-password"})).status_code == 423

    # Reopen: everything is back.
    r = await client.post("/api/v1/workspace/reopen", headers=h)
    assert r.status_code == 200 and r.json()["status"] == "active" and r.json()["delete_after"] is None
    assert (await client.get("/api/v1/assets", headers=h)).status_code == 200

    # Close again; the worker does nothing until the 30 days are over.
    assert (await client.post("/api/v1/workspace/close", headers=h, json={"password": "boss-close-password"})).status_code == 200
    async with AsyncSessionLocal() as db:
        assert (await run_billing_cycle(db))["deleted"] == 0
        await db.commit()
        key = (await db.execute(select(Document.storage_key).where(Document.workspace_id == ws))).scalar_one()
    assert (files / "docs" / key).exists()

    # Three days before: one reminder.
    async with AsyncSessionLocal() as db:
        w = await db.get(Workspace, ws)
        w.delete_after = datetime.now(timezone.utc) + timedelta(days=2)
        await db.commit()
    before = len(mail)
    for _ in range(2):
        async with AsyncSessionLocal() as db:
            await run_billing_cycle(db)
            await db.commit()
    soon = [m["to"] for m in mail[before:] if m["subject"] == "Your closed Keepit workspace will be deleted soon"]
    assert "boss@closeco.example.com" in soon and len(soon) == len(set(soon))  # once, not every cycle

    # Time is up: deleted for good, with its users and files; other workspaces untouched.
    async with AsyncSessionLocal() as db:
        w = await db.get(Workspace, ws)
        w.delete_after = datetime.now(timezone.utc) - timedelta(minutes=1)
        await db.commit()
    async with AsyncSessionLocal() as db:
        assert (await run_billing_cycle(db))["deleted"] == 1
        await db.commit()
    async with AsyncSessionLocal() as db:
        assert await db.get(Workspace, ws) is None
        assert (await db.execute(select(User).where(User.workspace_id == ws))).first() is None
        assert (await db.execute(select(AuditLog).where(AuditLog.action == "platform.workspace_delete"))).first() is not None
        assert (await db.execute(select(Workspace).where(Workspace.is_demo.is_(True)))).first() is not None
    assert not (files / "docs" / key).exists()
    assert any(m["subject"] == "Your Keepit workspace has been deleted" for m in mail)
    r = await client.post("/api/v1/auth/login", json={"identifier": "boss@closeco.example.com", "password": "boss-close-password"})
    assert r.status_code == 401


async def test_demo_workspace_cannot_be_closed(client, mail):
    demo = _h(await client.post("/api/v1/auth/login", json={"identifier": "admin@example.com", "password": "admin12345"}))
    r = await client.post("/api/v1/workspace/close", headers=demo, json={"password": "admin12345"})
    assert r.status_code == 400
