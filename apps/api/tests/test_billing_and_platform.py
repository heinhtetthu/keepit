"""Manual payment (phase 4) and the platform admin console (phase 5)."""
import re
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.core.config import get_settings
from tests.userhelp import add_user

pytestmark = pytest.mark.asyncio(loop_scope="session")
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 64


@pytest.fixture
def mail(monkeypatch):
    sent = []

    async def fake_send(to, subject, html, text, workspace_id=None):
        sent.append({"to": to, "subject": subject, "text": text})
    for target in ("app.services.signup.send_email", "app.services.billing.send_email"):
        monkeypatch.setattr(target, fake_send)
    monkeypatch.setattr(get_settings(), "SIGNUP_CHECK_MX", False)
    monkeypatch.setattr(get_settings(), "PLATFORM_ADMIN_MFA", False)
    return sent


def _h(r) -> dict:
    assert r.status_code in (200, 201), r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _staff(client, capsys) -> dict:
    from app.tools.create_platform_admin import create
    assert await create("ops@keepit.example.com", "ops", "Ops Person") == 0
    pw = capsys.readouterr().out.split("Temporary password:")[1].split()[0]
    return _h(await client.post("/api/v1/auth/login", json={"identifier": "ops@keepit.example.com", "password": pw}))


async def _customer(client, mail, email="owner@acmepay.example.com") -> tuple[dict, int]:
    r = await client.post("/api/v1/auth/signup", json={"company_name": "Acme Pay", "name": "Ola Owner", "email": email,
                                                       "password": "acme-pay-password", "accept_terms": True})
    assert r.status_code == 200, r.text
    token = re.search(r"token=([\w-]+)", mail[-1]["text"]).group(1)
    h = _h(await client.post("/api/v1/auth/signup/confirm", json={"token": token}))
    ws = (await client.get("/api/v1/workspace/plan", headers=h)).json()["workspace"]["id"]
    return h, ws


async def _method(client, staff) -> int:
    r = await client.post("/api/v1/platform/payment-methods", json={"kind": "kbzpay", "label": "KBZPay", "account_name": "Keepit Co",
                                                                    "account_number": "09 000 000"}, headers=staff)
    assert r.status_code == 201, r.text
    mid = r.json()["id"]
    r = await client.put(f"/api/v1/platform/payment-methods/{mid}/qr", files={"file": ("qr.png", PNG, "image/png")}, headers=staff)
    assert r.status_code == 200 and r.json()["has_qr"]
    return mid


async def _pay(client, h, mid, ref="TX-1"):
    return await client.post("/api/v1/billing/payments", data={"method_id": str(mid), "reference": ref},
                             files={"slip": ("slip.png", PNG, "image/png")}, headers=h)


async def _set_workspace(ws_id: int, **values):
    from app.db.session import AsyncSessionLocal
    from app.models.workspace import Workspace
    async with AsyncSessionLocal() as db:
        w = await db.get(Workspace, ws_id)
        for k, v in values.items():
            setattr(w, k, v)
        await db.commit()


async def test_customer_pays_and_staff_approves(client, mail, capsys):
    staff = await _staff(client, capsys)
    customer, ws = await _customer(client, mail)
    mid = await _method(client, staff)
    info = (await client.get("/api/v1/billing", headers=customer)).json()
    assert info["price"]["amount"] == 2_000_000 and info["methods"][0]["has_qr"] and info["can_pay"]
    assert (await client.get(f"/api/v1/billing/methods/{mid}/qr", headers=customer)).content == PNG
    # Customers never reach the console.
    assert (await client.get("/api/v1/platform/payments", headers=customer)).status_code == 403
    # A bad file is refused; a good slip waits for review and staff are told.
    r = await client.post("/api/v1/billing/payments", data={"method_id": str(mid)}, files={"slip": ("x.exe", b"MZ", "application/x-msdownload")}, headers=customer)
    assert r.status_code == 400
    r = await _pay(client, customer, mid)
    assert r.status_code == 201 and r.json()["status"] == "pending" and r.json()["amount"] == 2_000_000
    assert any(m["to"] == "ops@keepit.example.com" and "Acme Pay" in m["subject"] for m in mail)
    assert (await _pay(client, customer, mid)).status_code == 409  # one at a time
    # A new price applies from the next payment, not the one already sent.
    assert (await client.post("/api/v1/platform/prices", json={"amount": 2_500_000, "note": "Inflation"}, headers=staff)).status_code == 201
    queue = (await client.get("/api/v1/platform/payments", headers=staff)).json()
    pid = next(p["id"] for p in queue if p["workspace_id"] == ws)
    assert (await client.get(f"/api/v1/platform/payments/{pid}/slip", headers=staff)).content == PNG
    r = await client.post(f"/api/v1/platform/payments/{pid}/approve", json={}, headers=staff)
    assert r.status_code == 200, r.text
    paid = r.json()
    assert paid["amount"] == 2_000_000 and re.fullmatch(r"KP-\d{4}-\d{5}", paid["receipt_number"])
    plan = (await client.get("/api/v1/workspace/plan", headers=customer)).json()
    assert plan["plan"] == "pro"
    assert datetime.fromisoformat(plan["expires_at"]) > datetime.now(timezone.utc) + timedelta(days=360)
    pdf = await client.get(f"/api/v1/billing/payments/{pid}/receipt", headers=customer)
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    assert any("approved" in m["text"] for m in mail if m["to"] == "owner@acmepay.example.com")
    # The next payment is at the new price; a rejected one says why.
    r = await _pay(client, customer, mid, "TX-2")
    assert r.json()["amount"] == 2_500_000
    r = await client.post(f"/api/v1/platform/payments/{r.json()['id']}/reject", json={"reason": "Slip is unreadable"}, headers=staff)
    assert r.status_code == 200 and r.json()["status"] == "rejected"


async def test_grace_then_archive_then_renewal_restores(client, mail, capsys, monkeypatch):
    from app.db.session import AsyncSessionLocal
    from app.services import billing, plans
    staff = await _staff(client, capsys)
    customer, ws = await _customer(client, mail, "owner@lapsed.example.com")
    mid = await _method(client, staff)
    await _set_workspace(ws, plan="pro", plan_expires_at=datetime.now(timezone.utc) + timedelta(days=1))
    for n in range(3):
        assert (await client.post("/api/v1/assets", json={"asset_type": "Laptop", "name": f"L{n}"}, headers=customer)).status_code == 201
    monkeypatch.setitem(plans.FREE_LIMITS, "assets", 2)
    # Ended two days ago: still Pro (grace), a notice goes out, nothing is archived.
    await _set_workspace(ws, plan_expires_at=datetime.now(timezone.utc) - timedelta(days=2))
    async with AsyncSessionLocal() as db:
        assert (await billing.run_billing_cycle(db))["archived"] == 0
        await db.commit()
    plan = (await client.get("/api/v1/workspace/plan", headers=customer)).json()
    assert plan["plan"] == "pro" and plan["in_grace"]
    assert (await client.get("/api/v1/assets", headers=customer)).status_code == 200
    # Grace over and over the Free limits: the whole workspace is archived (data kept).
    await _set_workspace(ws, plan_expires_at=datetime.now(timezone.utc) - timedelta(days=8))
    async with AsyncSessionLocal() as db:
        assert (await billing.run_billing_cycle(db))["archived"] == 1
        await db.commit()
    r = await client.get("/api/v1/assets", headers=customer)
    assert r.status_code == 423 and r.json()["detail"]["error"]["code"] == "WORKSPACE_ARCHIVED"
    assert (await client.get("/api/v1/workspace/plan", headers=customer)).json()["status"] == "archived"
    assert any("archived" in m["subject"] for m in mail if m["to"] == "owner@lapsed.example.com")
    # Renewing restores everything.
    pid = (await _pay(client, customer, mid)).json()["id"]
    assert (await client.post(f"/api/v1/platform/payments/{pid}/approve", json={}, headers=staff)).status_code == 200
    r = await client.get("/api/v1/assets", headers=customer)
    assert r.status_code == 200 and r.json()["total"] == 3


async def test_support_visit_suspension_and_console_guards(client, mail, capsys, monkeypatch):
    from app.db.session import AsyncSessionLocal
    from app.models.audit import AuditLog
    staff = await _staff(client, capsys)
    customer, ws = await _customer(client, mail, "owner@helpme.example.com")
    listed = (await client.get("/api/v1/platform/workspaces?search=helpme", headers=staff)).json()
    assert [w["id"] for w in listed] == [ws] and listed[0]["owner_email"] == "owner@helpme.example.com"
    assert (await client.get(f"/api/v1/platform/workspaces/{ws}", headers=staff)).json()["usage"]["users"] == 1
    # A reason is required; then staff work inside the workspace with full access.
    assert (await client.post(f"/api/v1/platform/workspaces/{ws}/access", json={"reason": "help"}, headers=staff)).status_code == 422
    inside = _h(await client.post(f"/api/v1/platform/workspaces/{ws}/access", json={"reason": "Customer asked for help with imports"}, headers=staff))
    me = (await client.get("/api/v1/auth/me", headers=inside)).json()
    assert me["is_superuser"] and me["support"]["reason"].startswith("Customer asked") and not me["is_platform_admin"]
    assert (await client.post("/api/v1/assets", json={"asset_type": "Laptop", "name": "Fixed by support"}, headers=inside)).status_code == 201
    assert (await client.get("/api/v1/platform/overview", headers=inside)).status_code == 403  # not the console
    users = (await client.get("/api/v1/users", headers=customer)).json()
    rows = users["items"] if isinstance(users, dict) else users
    assert all(not u["email"].startswith("keepit-support") for u in rows)  # hidden from the customer's user list
    async with AsyncSessionLocal() as db:
        log = (await db.execute(select(AuditLog).where(AuditLog.workspace_id == ws, AuditLog.action == "support.access"))).scalar_one()
        assert "Customer asked for help with imports" in log.details
    back = _h(await client.post("/api/v1/platform/support/exit", headers=inside))
    assert (await client.get("/api/v1/auth/me", headers=back)).json()["is_platform_admin"]
    assert (await client.get("/api/v1/assets", headers=inside)).status_code == 401  # the visit's session is over
    # Suspension locks the customer out; reactivation lets them back in.
    assert (await client.post(f"/api/v1/platform/workspaces/{ws}/status", json={"status": "suspended", "reason": "Unpaid invoice dispute"}, headers=back)).status_code == 200
    r = await client.get("/api/v1/assets", headers=customer)
    assert r.status_code == 423 and r.json()["detail"]["error"]["code"] == "WORKSPACE_SUSPENDED"
    assert (await client.post(f"/api/v1/platform/workspaces/{ws}/status", json={"status": "active", "reason": "Resolved"}, headers=back)).status_code == 200
    assert (await client.get("/api/v1/assets", headers=customer)).status_code == 200
    # Plan changes by hand are logged for the customer too.
    r = await client.post(f"/api/v1/platform/workspaces/{ws}/plan", json={"action": "extend", "days": 30, "reason": "Trial for a pilot"}, headers=back)
    assert r.status_code == 200 and r.json()["plan"] == "pro"
    # An authenticator app is required for the console.
    monkeypatch.setattr(get_settings(), "PLATFORM_ADMIN_MFA", True)
    r = await client.get("/api/v1/platform/overview", headers=back)
    assert r.status_code == 403 and r.json()["detail"]["error"]["code"] == "MFA_SETUP_REQUIRED"


async def test_support_visit_account_is_not_counted_as_an_admin(client, mail, capsys):
    staff = await _staff(client, capsys)
    customer, ws = await _customer(client, mail, "owner@countme.example.com")
    inside = _h(await client.post(f"/api/v1/platform/workspaces/{ws}/access", json={"reason": "Checking the import settings"}, headers=staff))
    await client.post("/api/v1/platform/support/exit", headers=inside)
    from app.db.session import AsyncSessionLocal
    from app.models.user import User
    async with AsyncSessionLocal() as db:
        rows = (await db.execute(select(User).where(User.is_superuser.is_(True), User.is_active.is_(True)))).scalars().all()
    # Plain test runs see every workspace's admins, RLS runs only this one's; either way the
    # support-visit account the visit left behind is not counted.
    assert any(u.support_for_id and u.workspace_id == ws for u in rows)
    admins = [u for u in rows if not u.support_for_id]
    checks = (await client.get("/api/v1/operations/checks", headers=customer)).json()
    mfa = next(c for c in (checks["checks"] if isinstance(checks, dict) else checks) if c["key"] == "mfa")
    total = int(mfa["detail"].split(" of ")[1].split()[0])
    assert total in (len(admins), len([u for u in admins if u.workspace_id == ws]))
    security = (await client.get("/api/v1/operations/security", headers=customer)).json()
    assert "One or more administrators have not enrolled an authenticator." in security["warnings"]


async def _second_admin(client, owner_headers, ws: int, email: str) -> tuple[int, dict]:
    """Another system administrator in the customer's workspace (made Pro so it may have two users)."""
    await _set_workspace(ws, plan="pro", plan_expires_at=datetime.now(timezone.utc) + timedelta(days=30))
    r = await add_user(client, json={"email": email, "username": email.split("@")[0], "name": "Second Admin",
                                                 "password": "second-admin-pass"}, headers=owner_headers)
    assert r.status_code in (200, 201), r.text
    uid = r.json()["id"]
    profile = (await client.get(f"/api/v1/users/{uid}/access", headers=owner_headers)).json()
    r = await client.put(f"/api/v1/users/{uid}/access", json={**profile, "superuser": True}, headers=owner_headers)
    assert r.status_code == 200, r.text
    return uid, _h(await client.post("/api/v1/auth/login", json={"identifier": email, "password": "second-admin-pass"}))


async def test_creator_is_owner_and_other_admins_cannot_remove_them(client, mail):
    owner, ws = await _customer(client, mail, "owner@ownedco.example.com")
    me = (await client.get("/api/v1/auth/me", headers=owner)).json()
    assert me["is_owner"] and me["is_superuser"]
    second_id, second = await _second_admin(client, owner, ws, "second@ownedco.example.com")
    # Another admin cannot delete, deactivate, edit or demote the owner.
    assert (await client.delete(f"/api/v1/users/{me['id']}", headers=second)).status_code in (403, 409)
    assert (await client.put(f"/api/v1/users/{me['id']}", json={"is_active": False}, headers=second)).status_code == 403
    assert (await client.put(f"/api/v1/users/{me['id']}", json={"name": "Taken Over"}, headers=second)).status_code == 403
    profile = (await client.get(f"/api/v1/users/{me['id']}/access", headers=second)).json()
    assert (await client.put(f"/api/v1/users/{me['id']}/access", json={**profile, "superuser": False}, headers=second)).status_code in (400, 403, 422)
    # Only the owner hands over ownership; then the old owner is an ordinary admin.
    assert (await client.post(f"/api/v1/users/{me['id']}/make-owner", headers=second)).status_code == 403
    r = await client.post(f"/api/v1/users/{second_id}/make-owner", headers=owner)
    assert r.status_code == 200 and r.json()["is_owner"]
    users = (await client.get("/api/v1/users", headers=second)).json()
    rows = users["items"] if isinstance(users, dict) else users
    assert [u["email"] for u in rows if u["is_owner"]] == ["second@ownedco.example.com"]


async def test_platform_admins_cannot_have_or_join_workspaces(client, mail, capsys):
    staff = await _staff(client, capsys)
    # No workspace of their own, by sign-up or from the account menu.
    r = await client.post("/api/v1/auth/signup", json={"company_name": "Staff Side Co", "name": "Ops", "email": "ops@keepit.example.com",
                                                       "password": "staff-own-workspace", "accept_terms": True})
    assert r.status_code == 409 and "platform admin" in r.json()["detail"]["error"]["message"]
    r = await client.post("/api/v1/auth/workspaces", json={"company_name": "Staff Side Co"}, headers=staff)
    assert "cannot have their own workspaces" in r.text
    assert r.status_code == 403
    # Customers cannot add or invite them.
    owner, ws = await _customer(client, mail, "owner@invitestaff.example.com")
    await _set_workspace(ws, plan="pro", plan_expires_at=datetime.now(timezone.utc) + timedelta(days=30))
    r = await add_user(client, json={"email": "ops@keepit.example.com", "username": "ops2", "name": "Ops"}, headers=owner)
    assert r.status_code == 409
    # The console lists them.
    admins = (await client.get("/api/v1/platform/admins", headers=staff)).json()
    assert any(a["email"] == "ops@keepit.example.com" and a["you"] for a in admins)


async def test_sign_in_pages_never_show_a_customer_workspace_branding(client):
    from app.db.session import AsyncSessionLocal, use_workspace
    from app.models.settings import SystemSetting
    from app.models.workspace import DEMO_WORKSPACE_ID
    async with AsyncSessionLocal() as db:
        await use_workspace(db, DEMO_WORKSPACE_ID)
        db.add(SystemSetting(key="brand_primary", value="#123456", description="test"))
        await db.commit()
    signed_out = (await client.get("/api/v1/branding")).json()
    assert signed_out["primary_color"] != "#123456"
    demo = await client.post("/api/v1/auth/login", json={"identifier": "admin@example.com", "password": "admin12345"})
    assert (await client.get("/api/v1/branding", headers=_h(demo))).json()["primary_color"] == "#123456"


async def test_light_dark_belongs_to_the_person_and_starts_light(client, mail):
    owner, _ = await _customer(client, mail, "owner@themeco.example.com")
    assert (await client.get("/api/v1/auth/me", headers=owner)).json()["theme"] == "light"
    r = await client.put("/api/v1/users/me/preferences", json={"theme": "dark"}, headers=owner)
    assert r.status_code == 200 and r.json()["theme"] == "dark"
    assert (await client.put("/api/v1/users/me/preferences", json={"theme": "purple"}, headers=owner)).status_code == 422
    # The same person in another workspace keeps the same choice.
    r = await client.post("/api/v1/auth/workspaces", json={"company_name": "Theme Side Co"}, headers=owner)
    assert r.status_code == 201, r.text
    assert (await client.get("/api/v1/auth/me", headers=_h(r))).json()["theme"] == "dark"


async def test_email_language_belongs_to_the_person_and_starts_in_english(client, mail):
    owner, _ = await _customer(client, mail, "owner@langco.example.com")
    assert (await client.get("/api/v1/auth/me", headers=owner)).json()["language"] == "en"
    r = await client.put("/api/v1/users/me/preferences", json={"language": "my"}, headers=owner)
    assert r.status_code == 200 and (r.json()["language"], r.json()["theme"]) == ("my", "light")
    assert (await client.put("/api/v1/users/me/preferences", json={"language": "xx"}, headers=owner)).status_code == 422
    # Changing only the theme leaves the language alone.
    assert (await client.put("/api/v1/users/me/preferences", json={"theme": "dark"}, headers=owner)).json()["language"] == "my"
    r = await client.post("/api/v1/auth/workspaces", json={"company_name": "Lang Side Co"}, headers=owner)
    assert r.status_code == 201, r.text
    side = _h(r)
    assert (await client.get("/api/v1/auth/me", headers=side)).json()["language"] == "my"
    # Changed in one workspace, changed in the other.
    await client.put("/api/v1/users/me/preferences", json={"language": "en"}, headers=side)
    assert (await client.get("/api/v1/auth/me", headers=owner)).json()["language"] == "en"


async def test_free_limits_are_set_in_the_console(client, mail, capsys):
    staff = await _staff(client, capsys)
    owner, _ = await _customer(client, mail, "owner@limits.example.com")
    assert (await client.put("/api/v1/platform/free-limits", json={"users": 1, "assets": 1, "records": 50, "record_types": 5, "documents": 10},
                             headers=owner)).status_code == 403
    r = await client.put("/api/v1/platform/free-limits", json={"users": 1, "assets": 1, "records": 50, "record_types": 5, "documents": 10}, headers=staff)
    assert r.status_code == 200 and r.json()["limits"]["assets"] == 1 and r.json()["defaults"]["assets"] == 25
    try:
        assert (await client.get("/api/v1/billing", headers=owner)).status_code == 200
        assert (await client.post("/api/v1/assets", json={"asset_type": "Laptop", "name": "One"}, headers=owner)).status_code == 201
        r = await client.post("/api/v1/assets", json={"asset_type": "Laptop", "name": "Two"}, headers=owner)
        assert r.status_code == 402 and "up to 1 asset" in r.text
    finally:
        await client.put("/api/v1/platform/free-limits", json={"users": 1, "assets": 25, "records": 50, "record_types": 5, "documents": 10}, headers=staff)


async def test_customers_never_see_keepit_sender_and_support_uses_staff_ai(client, mail, capsys):
    from app.api.deps import staff_workspace_id
    from app.db.session import AsyncSessionLocal, use_workspace
    from app.models.settings import SystemSetting
    from app.services.ai import get_ai_config
    from app.services.encryption import encrypt
    staff = await _staff(client, capsys)
    owner, ws = await _customer(client, mail, "owner@nosender.example.com")
    # Keepit's own sender, set in the console.
    async with AsyncSessionLocal() as db:
        await use_workspace(db, await staff_workspace_id(db))
        db.add_all([SystemSetting(key="email_api_key", value=encrypt("re_keepit_secret_key_1234"), description="t"),
                    SystemSetting(key="email_from", value="Keepit <hello@keepit.example.com>", description="t"),
                    SystemSetting(key="ai_provider", value="openai", description="t"),
                    SystemSetting(key="ai_api_key", value=encrypt("sk-staff-testing-key"), description="t")])
        await db.commit()
    seen = (await client.get("/api/v1/settings/email", headers=owner)).json()
    assert seen["source"] == "platform" and seen["configured"]
    assert seen["from_email"] is None and seen["key_hint"] is None and not seen["has_key"]
    # A support visit uses Keepit's AI key; the customer's settings page still shows their own (none).
    inside = _h(await client.post(f"/api/v1/platform/workspaces/{ws}/access", json={"reason": "Testing the AI assistant"}, headers=staff))
    assert (await client.get("/api/v1/settings/ai", headers=inside)).json()["has_key"] is False
    from app.core.security import decode_token
    uid = int(decode_token(inside["Authorization"].split()[1])["sub"])
    async with AsyncSessionLocal() as db:
        await use_workspace(db, ws)
        db.sync_session.info["rls"]["user_id"] = uid
        assert (await get_ai_config(db)).api_key == "sk-staff-testing-key"
        assert (await get_ai_config(db, own=True)).api_key != "sk-staff-testing-key"
    # Support visits cannot create workspaces, and their stand-in address is reserved.
    assert (await client.post("/api/v1/auth/workspaces", json={"company_name": "Support Side Co"}, headers=inside)).status_code == 403
    r = await client.post("/api/v1/auth/signup", json={"company_name": "Sneaky Co", "name": "X", "email": f"keepit-support-1-w{ws}@example.com",
                                                       "password": "sneaky-password-1", "accept_terms": True})
    assert r.status_code in (409, 422)


async def test_keepit_owner_invites_platform_admins(client, mail, capsys):
    owner = await _staff(client, capsys)
    assert (await client.get("/api/v1/auth/me", headers=owner)).json()["is_platform_owner"]
    # A customer email cannot become staff.
    await _customer(client, mail, "owner@custco.example.com")
    r = await client.post("/api/v1/platform/admins", json={"email": "owner@custco.example.com", "name": "Cust"}, headers=owner)
    assert r.status_code == 409
    r = await client.post("/api/v1/platform/admins", json={"email": "second@keepit.example.com", "name": "Second Staff"}, headers=owner)
    assert r.status_code == 201 and r.json()["invited"], r.text
    token = re.search(r"token=([\w-]+)", mail[-1]["text"]).group(1)
    joined = await client.post("/api/v1/auth/invitations/accept", json={"token": token, "password": "second-staff-password"})
    second = _h(joined)
    me = (await client.get("/api/v1/auth/me", headers=second)).json()
    assert me["is_platform_admin"] and not me["is_platform_owner"]
    # Only the owner adds or switches off staff, and the owner cannot be switched off.
    assert (await client.post("/api/v1/platform/admins", json={"email": "third@keepit.example.com", "name": "Third"}, headers=second)).status_code == 403
    admins = (await client.get("/api/v1/platform/admins", headers=owner)).json()
    ids = {a["email"]: a["id"] for a in admins}
    assert (await client.put(f"/api/v1/platform/admins/{ids['ops@keepit.example.com']}", json={"is_active": False}, headers=owner)).status_code == 409
    assert (await client.put(f"/api/v1/platform/admins/{ids['second@keepit.example.com']}", json={"is_active": False}, headers=owner)).status_code == 200
    assert (await client.get("/api/v1/auth/me", headers=second)).status_code == 401
    # A pending invitation can be withdrawn.
    r = await client.post("/api/v1/platform/admins", json={"email": "third@keepit.example.com", "name": "Third"}, headers=owner)
    assert (await client.delete(f"/api/v1/platform/admins/{r.json()['id']}", headers=owner)).status_code == 204


async def test_customers_never_see_the_servers_own_sender(client, mail, monkeypatch):
    from app.core.config import get_settings
    owner, _ = await _customer(client, mail, "owner@envsender.example.com")
    monkeypatch.setattr(get_settings(), "RESEND_API_KEY", "re_server_environment_key")
    monkeypatch.setattr(get_settings(), "RESEND_FROM_EMAIL", "Keepit <server@keepit.example.com>")
    seen = (await client.get("/api/v1/settings/email", headers=owner)).json()
    assert seen["source"] == "platform" and seen["from_email"] is None and seen["key_hint"] is None


async def test_public_plans_for_the_landing_page(client):
    r = await client.get("/api/v1/auth/signup/plans")
    assert r.status_code == 200
    body = r.json()
    assert body["free_limits"]["users"] >= 1 and body["pro"]["amount"] > 0 and body["pro"]["currency"] == "MMK"
    assert "sso" in body["pro_features"]


async def test_admin_mfa_can_be_switched_off_per_workspace(client, mail, capsys, monkeypatch):
    staff = await _staff(client, capsys)
    customer, ws = await _customer(client, mail, "owner@mfa.example.com")
    login = {"identifier": "owner@mfa.example.com", "password": "acme-pay-password"}
    monkeypatch.setattr(get_settings(), "REQUIRE_ADMIN_MFA", True)
    r = await client.post("/api/v1/auth/login", json=login)
    assert r.status_code == 403 and "authenticator app" in r.text
    url = f"/api/v1/platform/workspaces/{ws}/admin-mfa"
    assert (await client.post(url, json={"required": False, "reason": "Owner is locked out"}, headers=customer)).status_code == 403
    r = await client.post(url, json={"required": False, "reason": "Owner is locked out"}, headers=staff)
    assert r.status_code == 200 and r.json()["admin_mfa_required"] is False
    detail = (await client.get(f"/api/v1/platform/workspaces/{ws}", headers=staff)).json()
    assert detail["server_requires_admin_mfa"] and any("Owner is locked out" in (a["details"] or "") for a in detail["activity"])
    inside = _h(await client.post("/api/v1/auth/login", json=login))
    assert (await client.get("/api/v1/operations/security", headers=inside)).json()["admin_mfa_enforced"] is False
    # Another workspace of the same person still asks: they can neither switch to it nor be locked out by it.
    second = await client.post("/api/v1/auth/workspaces", json={"company_name": "Second Co"}, headers=inside)
    assert second.status_code == 201, second.text
    other = next(w for w in (await client.get("/api/v1/auth/workspaces", headers=inside)).json() if not w["current"])["workspace_id"]
    assert (await client.post("/api/v1/auth/switch-workspace", json={"workspace_id": other}, headers=inside)).status_code == 403
    again = _h(await client.post("/api/v1/auth/login", json=login))
    assert next(w for w in (await client.get("/api/v1/auth/workspaces", headers=again)).json() if w["current"])["workspace_id"] == ws
    assert (await client.post("/api/v1/auth/login", json={**login, "workspace_id": other})).status_code == 403
    # Back on: locked again.
    assert (await client.post(url, json={"required": True, "reason": "Everyone has one now"}, headers=staff)).status_code == 200
    assert (await client.post("/api/v1/auth/login", json=login)).status_code == 403


async def test_emails_use_the_persons_language_and_invitations_the_workspaces(client, mail):
    english = await client.post("/api/v1/auth/signup", json={"company_name": "Plain Co", "name": "Pat", "email": "pat@plain.example.com",
                                                             "password": "plain-co-password", "accept_terms": True})
    assert english.status_code == 200 and mail[-1]["subject"].startswith("Confirm your") and "lang=" not in mail[-1]["text"]
    r = await client.post("/api/v1/auth/signup", json={"company_name": "Shwe Trading", "name": "Aung Aung", "email": "aung@shwe.example.com",
                                                       "password": "shwe-co-password", "accept_terms": True, "language": "my"})
    assert r.status_code == 200 and "အတည်ပြု" in mail[-1]["subject"] and "lang=" not in mail[-1]["text"]
    token = re.search(r"token=([\w-]+)", mail[-1]["text"]).group(1)
    owner = _h(await client.post("/api/v1/auth/signup/confirm", json={"token": token}))
    # Reading the sign-up page in Burmese decides nothing for the account or the workspace: both start in English.
    assert (await client.get("/api/v1/auth/me", headers=owner)).json()["language"] == "en"
    assert (await client.get("/api/v1/settings", headers=owner)).json()["language"] == "en"
    assert (await client.put("/api/v1/settings", json={"language": "my"}, headers=owner)).json()["language"] == "my"
    ws = (await client.get("/api/v1/workspace/plan", headers=owner)).json()["workspace"]["id"]
    await _set_workspace(ws, plan="pro", plan_expires_at=datetime.now(timezone.utc) + timedelta(days=30))  # Free has one user
    invite = {"email": "su@shwe.example.com", "username": "susu", "name": "Su Su"}
    assert (await client.post("/api/v1/users", json=invite, headers=owner)).status_code == 201
    assert "ဖိတ်ကြား" in mail[-1]["subject"] and "lang=" not in mail[-1]["text"]
    # Changing the workspace's language changes the next invitation, not the owner's emails.
    assert (await client.put("/api/v1/settings", json={"language": "xx"}, headers=owner)).status_code == 422
    assert (await client.put("/api/v1/settings", json={"language": "en"}, headers=owner)).json()["language"] == "en"
    assert (await client.post("/api/v1/users", json={"email": "ko@shwe.example.com", "username": "koko", "name": "Ko Ko"}, headers=owner)).status_code == 201
    assert "invited you" in mail[-1]["subject"]
    assert (await client.get("/api/v1/auth/me", headers=owner)).json()["language"] == "en"


async def test_screen_language_is_per_device_not_per_account(client, mail):
    owner, _ = await _customer(client, mail, "owner@twodevices.example.com")
    first = lambda r: r.json()[0]["title"]  # noqa: E731
    english = first(await client.get("/api/v1/help/guide", headers=owner))
    # One device in Burmese; the next request, from another device, is in English again.
    assert first(await client.get("/api/v1/help/guide", headers={**owner, "X-Language": "my"})) != english
    assert first(await client.get("/api/v1/help/guide", headers=owner)) == english
    assert first(await client.get("/api/v1/help/guide", headers={**owner, "X-Language": "xx"})) == english
    hello = {"messages": [{"role": "user", "content": "hello"}]}
    burmese = (await client.post("/api/v1/help/chat", json=hello, headers={**owner, "X-Language": "my"})).text
    assert burmese != (await client.post("/api/v1/help/chat", json=hello, headers=owner)).text
    # Choosing Burmese emails does not turn any screen Burmese.
    await client.put("/api/v1/users/me/preferences", json={"language": "my"}, headers=owner)
    assert first(await client.get("/api/v1/help/guide", headers=owner)) == english
