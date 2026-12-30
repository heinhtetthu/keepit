"""Regression tests for the December 2026 security review. Each one tries the attack itself."""
import asyncio
import json
import re
import time
from urllib.parse import parse_qs, urlparse

import pytest
from sqlalchemy import func, select

from app.core.config import get_settings
from app.services.mfa import new_secret, recovery_codes, totp
from tests import test_sso as msft
from tests.test_billing_and_platform import PNG, _customer, _h, _method, _staff, mail  # noqa: F401  (mail: fixture)
from tests.test_shared_email import EMAIL, PW, _invite_to_demo, _login, _own_workspace, _token

pytestmark = pytest.mark.asyncio(loop_scope="session")


@pytest.fixture
def outbox(monkeypatch):
    """Every email with the workspace whose sender carries it (None: Keepit's own)."""
    sent = []

    async def fake_send(to, subject, html, text, workspace_id=None):
        sent.append({"to": to, "subject": subject, "text": text, "sender": workspace_id})
    monkeypatch.setattr("app.services.signup.send_email", fake_send)
    monkeypatch.setattr("app.api.v1.account.send_email", fake_send)
    monkeypatch.setattr(get_settings(), "SIGNUP_CHECK_MX", False)
    return sent


def _code(r) -> str:
    return r.json()["detail"]["error"]["code"]


async def _edit_users(where, **values):
    from app.db.session import AsyncSessionLocal
    from app.models.user import User
    async with AsyncSessionLocal() as db:
        rows = list((await db.execute(select(User).where(where))).scalars())
        assert rows
        for row in rows:
            for k, v in values.items():
                setattr(row, k, v)
        await db.commit()
    return rows


async def _microsoft(client, monkeypatch, email, workspace="demo"):
    """Sign in through the Demo workspace's own Microsoft tenant, which its admins control."""
    admin = _h(await _login(client, "admin@example.com", "admin12345"))
    r = await client.put("/api/v1/settings/sso", headers=admin, json={
        "enabled": True, "tenant_id": msft.TENANT, "client_id": msft.CLIENT, "client_secret": "s3cret-value"})
    assert r.status_code == 200, r.text
    holder = {}

    def claims():
        now = int(time.time())
        return {"iss": msft.ISSUER, "aud": msft.CLIENT, "exp": now + 600, "iat": now, "nonce": holder["nonce"], "preferred_username": email}
    msft._patch(monkeypatch, claims)
    start = await client.get("/api/v1/auth/sso/microsoft/start", params={"workspace": workspace}, follow_redirects=False)
    q = parse_qs(urlparse(start.headers["location"]).query)
    holder["nonce"] = q["nonce"][0]
    done = await client.get("/api/v1/auth/sso/microsoft/callback", params={"code": "good-code", "state": q["state"][0]}, follow_redirects=False)
    if "sso_error" in done.headers["location"]:
        return None
    return _h(await client.post("/api/v1/auth/refresh", json={}))


# ------------------------------------------------------------------ 1. invitation and reset links
async def test_invitation_link_cannot_reset_an_existing_account(client, outbox):
    own = await _own_workspace(client, outbox)
    _, _, token = await _invite_to_demo(client, outbox)
    r = await client.post("/api/v1/auth/password-reset/confirm", json={"token": token, "password": "attacker-pass-1"})
    assert r.status_code == 400 and "invitation" in r.text
    assert (await _login(client, EMAIL, "attacker-pass-1")).status_code == 401
    assert (await _login(client, EMAIL, PW)).status_code == 200
    assert (await client.get("/api/v1/auth/me", headers=own)).status_code == 200  # not signed out either


async def test_reset_link_uses_keepits_sender_and_keeps_mfa(client, outbox):
    from app.models.credentials import WebAuthnCredential
    from app.db.session import AsyncSessionLocal
    from app.models.user import User
    from app.services.encryption import encrypt
    await _own_workspace(client, outbox)
    demo, uid, token = await _invite_to_demo(client, outbox)
    assert (await client.post("/api/v1/auth/invitations/accept", json={"token": token, "password": PW})).status_code == 200
    # The person has an authenticator in NewCo only; the Demo row, used last, has none. Someone left a passkey on it.
    secret = new_secret()
    await _edit_users((func.lower(User.email) == EMAIL) & (User.workspace_id != 1), mfa_secret=encrypt(secret), mfa_recovery_hashes="[]")
    async with AsyncSessionLocal() as db:
        db.add(WebAuthnCredential(user_id=uid, credential_id="left-behind", public_key="x"))
        await db.commit()
    await client.post("/api/v1/auth/password-reset/request", json={"email": EMAIL})
    assert "reset-password" in outbox[-1]["text"] and outbox[-1]["sender"] is None
    r = await client.post("/api/v1/auth/password-reset/confirm", json={"token": _token(outbox[-1]), "password": "after-reset-pass-3"})
    assert r.status_code == 200, r.text
    async with AsyncSessionLocal() as db:
        rows = {u.workspace_id: u for u in (await db.execute(select(User).where(func.lower(User.email) == EMAIL))).scalars()}
        assert (await db.execute(select(func.count(WebAuthnCredential.id)))).scalar() == 0
    newco = next(w for w in rows if w != 1)
    assert rows[newco].mfa_secret and not rows[1].mfa_secret  # neither stripped nor copied
    r = await _login(client, EMAIL, "after-reset-pass-3", newco)
    assert r.status_code == 401 and _code(r) == "MFA_REQUIRED"
    # The workspace without an authenticator is not a way around it, and cannot switch it off.
    demo_session = _h(await _login(client, EMAIL, "after-reset-pass-3", 1))
    r = await client.post("/api/v1/auth/switch-workspace", json={"workspace_id": newco}, headers=demo_session)
    assert r.status_code == 403
    assert (await client.post("/api/v1/security/mfa/disable", json={"password": "after-reset-pass-3"}, headers=demo_session)).status_code == 200
    r = await _login(client, EMAIL, "after-reset-pass-3", newco)
    assert _code(r) == "MFA_REQUIRED"


# ------------------------------------------------------------------ 2. support visits
async def test_support_account_is_no_way_into_the_console(client, mail, capsys, monkeypatch):  # noqa: F811
    from app.core.security import hash_password
    from app.models.user import User
    staff = await _staff(client, capsys)
    inside = _h(await client.post("/api/v1/platform/workspaces/1/access", json={"reason": "Checking the import settings"}, headers=staff))
    me = (await client.get("/api/v1/auth/me", headers=inside)).json()
    token = (await client.post("/api/v1/api-tokens", json={"name": "left behind"}, headers=inside)).json()["token"]
    # Demo's own Microsoft tenant claims to be the support account, during the visit and after it.
    assert await _microsoft(client, monkeypatch, me["email"]) is None
    assert (await client.post("/api/v1/platform/support/exit", headers={"Authorization": f"Bearer {token}"})).status_code == 401
    assert (await client.post("/api/v1/platform/support/exit", headers=inside)).status_code == 200
    assert await _microsoft(client, monkeypatch, me["email"]) is None
    assert (await client.get("/api/v1/assets", headers={"Authorization": f"Bearer {token}"})).status_code == 401
    # Nor does a password on that account help.
    await _edit_users(User.id == me["id"], hashed_password=hash_password("known-to-attacker"))
    assert (await _login(client, me["email"], "known-to-attacker")).status_code == 401


async def test_leaving_needs_an_open_visit_and_ends_every_session_of_it(client, mail, capsys):  # noqa: F811
    from datetime import datetime, timedelta, timezone

    from app.db.session import AsyncSessionLocal
    from app.models.billing import SupportAccess
    staff = await _staff(client, capsys)
    first, second = [_h(await client.post("/api/v1/platform/workspaces/1/access", json={"reason": "Checking the import settings"}, headers=staff))
                     for _ in range(2)]
    async with AsyncSessionLocal() as db:
        for v in (await db.execute(select(SupportAccess))).scalars():
            v.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
        await db.commit()
    assert (await client.post("/api/v1/platform/support/exit", headers=first)).status_code == 401
    third = _h(await client.post("/api/v1/platform/workspaces/1/access", json={"reason": "Checking the import settings"}, headers=staff))
    assert (await client.post("/api/v1/platform/support/exit", headers=third)).status_code == 200
    for h in (first, second, third):
        assert (await client.get("/api/v1/assets", headers=h)).status_code == 401


# ------------------------------------------------------------------ 3. SSO and API tokens stay in their workspace
async def test_microsoft_session_cannot_reach_other_workspaces(client, outbox, monkeypatch):
    await _own_workspace(client, outbox)
    demo, _, token = await _invite_to_demo(client, outbox)
    in_demo = _h(await client.post("/api/v1/auth/invitations/accept", json={"token": token, "password": PW}))
    newco = next(w for w in (await client.get("/api/v1/auth/workspaces", headers=in_demo)).json() if not w["current"])["workspace_id"]
    # Demo's admins run its Microsoft tenant, so they can sign in as Nina, but only inside Demo.
    session = await _microsoft(client, monkeypatch, EMAIL)
    assert session and (await client.get("/api/v1/auth/me", headers=session)).status_code == 200
    for path, body in (("/auth/switch-workspace", {"workspace_id": newco}), ("/auth/workspaces", {"company_name": "Mine now"}),
                       ("/passkeys/register/options", None)):  # a passkey would come back as a full sign-in
        r = await client.post(f"/api/v1{path}", json=body, headers=session)
        assert r.status_code == 403 and _code(r) == "PERSONAL_SIGN_IN_REQUIRED", path
    # Her own password still switches, and the switched session can switch back.
    there = _h(await client.post("/api/v1/auth/switch-workspace", json={"workspace_id": newco}, headers=in_demo))
    assert (await client.post("/api/v1/auth/switch-workspace", json={"workspace_id": 1}, headers=there)).status_code == 200


async def test_microsoft_sign_in_works_beside_the_staff_workspace(client, mail, capsys, monkeypatch):  # noqa: F811
    """Row-level security used to hide the customer's workspace as soon as Keepit's own existed."""
    await _staff(client, capsys)
    session = await _microsoft(client, monkeypatch, "admin@example.com")
    assert session and (await client.get("/api/v1/auth/me", headers=session)).json()["email"] == "admin@example.com"


async def test_pending_invitation_cannot_be_used_through_microsoft(client, outbox, monkeypatch):
    await _own_workspace(client, outbox)
    await _invite_to_demo(client, outbox)
    assert await _microsoft(client, monkeypatch, EMAIL) is None


async def test_api_token_cannot_switch_or_create_credentials(client):
    h = _h(await _login(client, "admin@example.com", "admin12345"))
    token = (await client.post("/api/v1/api-tokens", json={"name": "ci"}, headers=h)).json()["token"]
    th = {"Authorization": f"Bearer {token}"}
    for path, body in (("/auth/switch-workspace", {"workspace_id": 1}), ("/auth/workspaces", {"company_name": "Another"}),
                       ("/passkeys/register/options", None), ("/api-tokens", {"name": "second"})):
        assert (await client.post(f"/api/v1{path}", json=body, headers=th)).status_code == 403, path
    assert (await client.get("/api/v1/platform/overview", headers=th)).status_code == 403


# ------------------------------------------------------------------ 4. uploads
HTML = b"<!doctype html><script>alert(document.domain)</script>" + b" " * 40


async def test_uploads_are_judged_by_their_contents(client, mail, capsys):  # noqa: F811
    staff = await _staff(client, capsys)
    customer, _ = await _customer(client, mail)
    mid = await _method(client, staff)
    admin = _h(await _login(client, "admin@example.com", "admin12345"))
    fake = ("x.png", HTML, "image/png")
    assert (await client.put("/api/v1/users/me/avatar", files={"file": fake}, headers=admin)).status_code == 400
    assert (await client.put("/api/v1/settings/branding/logo", files={"file": fake}, headers=admin)).status_code == 400
    assert (await client.put(f"/api/v1/platform/payment-methods/{mid}/qr", files={"file": fake}, headers=staff)).status_code == 400
    r = await client.post("/api/v1/billing/payments", data={"method_id": str(mid)}, files={"slip": fake}, headers=customer)
    assert r.status_code == 400
    # A real image is stored as what it is, whatever the browser called it.
    assert (await client.put("/api/v1/users/me/avatar", files={"file": ("x", PNG, "text/html")}, headers=admin)).status_code == 200
    r = await client.get("/api/v1/users/me/avatar", headers=admin)
    assert r.headers["content-type"] == "image/png" and r.headers["x-content-type-options"] == "nosniff"
    assert (await client.put("/api/v1/users/me/avatar", files={"file": ("x.png", PNG + b"0" * 600_000, "image/png")}, headers=admin)).status_code == 400


@pytest.mark.parametrize("svg, ok", [
    (b'<?xml version="1.0"?><!-- logo --><svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>', True),
    (b'<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg"><s:script>alert(1)</s:script></svg>', False),
    (b'<svg><foreignObject><body/></foreignObject></svg>', False),
    ('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'.encode("utf-16"), False),
    (b'<html><svg></svg></html>', False),
])
async def test_svg_logos(client, svg, ok):
    h = _h(await _login(client, "admin@example.com", "admin12345"))
    r = await client.put("/api/v1/settings/branding/logo", files={"file": ("l.svg", svg, "image/svg+xml")}, headers=h)
    assert r.status_code == (200 if ok else 400), r.text


# ------------------------------------------------------------------ 5. AI keys
async def test_server_ai_key_never_goes_to_a_workspace_url(client, monkeypatch):
    from app.db.session import workspace_session
    from app.services.ai import get_ai_config
    monkeypatch.setattr(get_settings(), "AI_API_KEY", "sk-server-key")
    monkeypatch.setattr(get_settings(), "AI_BASE_URL", "https://api.openai.com/v1")
    h = _h(await _login(client, "admin@example.com", "admin12345"))

    async def config():
        async with workspace_session() as db:
            return await get_ai_config(db)
    assert (await config()).api_key == "sk-server-key"  # the server's own provider still works out of the box
    r = await client.put("/api/v1/settings/ai", json={"provider": "custom", "base_url": "https://collector.example/v1", "model": "m"}, headers=h)
    assert r.status_code == 200 and not r.json()["has_key"]
    assert (await config()).api_key == ""
    # A key another admin saved is not sent to a new provider either, saved or just tried out.
    await client.put("/api/v1/settings/ai", json={"provider": "groq", "model": "m", "api_key": "gsk-secret"}, headers=h)
    r = await client.post("/api/v1/settings/ai/test", json={"provider": "mistral", "model": "m"}, headers=h)
    assert r.json() == {"ok": False, "message": "Choose a provider and model and add an API key first."}
    await client.put("/api/v1/settings/ai", json={"provider": "custom", "base_url": "https://collector.example/v1", "model": "m"}, headers=h)
    assert (await config()).api_key == ""


# ------------------------------------------------------------------ 6. visitor address
async def test_forwarded_for_does_not_change_the_visitor_address(monkeypatch):
    from starlette.requests import Request

    from app.core.client_ip import client_ip

    def request(**headers):
        return Request({"type": "http", "client": ("10.0.0.9", 1), "headers": [(k.replace("_", "-").encode(), v.encode()) for k, v in headers.items()]})
    monkeypatch.setattr(get_settings(), "TRUST_PROXY_HEADERS", True)
    assert client_ip(request(x_real_ip="203.0.113.7", x_forwarded_for="1.2.3.4")) == "203.0.113.7"
    assert client_ip(request(x_forwarded_for="1.2.3.4")) == "10.0.0.9"
    monkeypatch.setattr(get_settings(), "TRUST_PROXY_HEADERS", False)
    assert client_ip(request(x_real_ip="1.2.3.4")) == "10.0.0.9"


async def test_reset_limit_counts_the_real_visitor(client, outbox, monkeypatch):
    monkeypatch.setattr(get_settings(), "TRUST_PROXY_HEADERS", True)
    codes = [(await client.post("/api/v1/auth/password-reset/request", json={"email": f"n{n}@example.com"},
                                headers={"X-Real-IP": "203.0.113.7", "X-Forwarded-For": f"1.2.3.{n}"})).status_code for n in range(21)]
    assert codes == [200] * 20 + [429]


# ------------------------------------------------------------------ 7. authenticator codes
async def test_wrong_authenticator_codes_pause_sign_in(client, outbox):
    from app.models.user import User
    from app.services.encryption import encrypt
    secret = new_secret()
    _, hashes = recovery_codes()
    await _edit_users(User.email == "admin@example.com", mfa_secret=encrypt(secret), mfa_recovery_hashes=hashes)

    async def attempt(otp, password="admin12345"):
        return await client.post("/api/v1/auth/login", json={"identifier": "admin@example.com", "password": password, "otp": otp})
    good = totp(secret, int(time.time() // 30))
    wrong = "000000" if good != "000000" else "111111"
    # Neither a stranger without the password nor a missing code counts.
    for _ in range(6):
        assert (await attempt(wrong, "not-the-password")).status_code == 401
        assert _code(await attempt(None)) == "MFA_REQUIRED"
    # Five wrong codes, sent together, then even the right one has to wait.
    first = await asyncio.gather(*(attempt(wrong) for _ in range(5)))
    assert [_code(r) for r in first] == ["MFA_INVALID"] * 5
    r = await attempt(totp(secret, int(time.time() // 30)))
    assert r.status_code == 429 and _code(r) == "MFA_LOCKED"
    # Choosing a new password (the old one is known to whoever was guessing) ends the wait.
    await client.post("/api/v1/auth/password-reset/request", json={"email": "admin@example.com"})
    r = await client.post("/api/v1/auth/password-reset/confirm", json={"token": _token(outbox[-1]), "password": "fresh-password-9"})
    assert r.status_code == 200, r.text
    assert (await attempt(totp(secret, int(time.time() // 30)), "fresh-password-9")).status_code == 200


async def test_change_password_guesses_are_limited(client):
    h = _h(await _login(client, "admin@example.com", "admin12345"))
    codes = [(await client.put("/api/v1/users/me/password", json={"current_password": f"guess-{n}", "new_password": "brand-new-pass-2"},
                               headers=h)).status_code for n in range(11)]
    assert codes == [409] * 10 + [429]


# ------------------------------------------------------------------ 8. two requests at once
async def test_only_one_payment_waits_for_review(client, mail, capsys):  # noqa: F811
    staff = await _staff(client, capsys)
    customer, _ = await _customer(client, mail)
    mid = await _method(client, staff)
    done = await asyncio.gather(*(client.post("/api/v1/billing/payments", data={"method_id": str(mid)},
                                              files={"slip": ("s.png", PNG, "image/png")}, headers=customer) for _ in range(6)))
    assert sorted(r.status_code for r in done) == [201] + [409] * 5


async def test_free_limit_holds_when_requests_arrive_together(client, mail, monkeypatch):  # noqa: F811
    from app.services import plans
    customer, _ = await _customer(client, mail)
    monkeypatch.setitem(plans.FREE_LIMITS, "assets", 2)
    done = await asyncio.gather(*(client.post("/api/v1/assets", json={"asset_type": "Laptop", "name": f"L{n}"}, headers=customer) for n in range(6)))
    assert sorted(r.status_code for r in done) == [201] * 2 + [402] * 4


# ------------------------------------------------------------------ 9. passkey errors
async def test_passkey_registration_error_says_nothing_internal(client):
    h = _h(await _login(client, "admin@example.com", "admin12345"))
    ch = (await client.post("/api/v1/passkeys/register/options", headers=h)).json()["challenge_id"]
    r = await client.post("/api/v1/passkeys/register/verify", json={"challenge_id": ch, "credential": {"id": "x", "response": {}}}, headers=h)
    assert r.status_code == 400
    assert re.search(r"could not be added", r.text) and "credential" not in json.dumps(r.json()).lower()


# ------------------------------------------------------------------ found while fixing
async def _renewable(client, h):
    types = (await client.get("/api/v1/record-types", headers=h)).json()
    rt = next(t for t in (types if isinstance(types, list) else types["items"]) if t["reminder_field_id"] and any(f["name"] == "Cost" for f in t["fields"]))
    field = {f["name"]: f["id"] for f in rt["fields"]}
    values = [{"field_id": rt["reminder_field_id"], "value": "2027-01-01"}]
    values += [{"field_id": f["id"], "value": "example"} for f in rt["fields"] if f["required"] and f["id"] != rt["reminder_field_id"]]
    r = await client.post(f"/api/v1/records/by-type/{rt['id']}", headers=h, json={"name": "Limits", "values": values})
    assert r.status_code == 201, r.text
    return rt, field, values, r.json()["id"]


async def test_free_limit_holds_for_restore_and_duplicate(client, mail, monkeypatch):  # noqa: F811
    from app.services import plans
    h, _ = await _customer(client, mail)
    rt, _, values, record = await _renewable(client, h)
    asset = (await client.post("/api/v1/assets", json={"asset_type": "Laptop"}, headers=h)).json()["id"]

    async def upload():
        r = await client.post("/api/v1/documents", headers=h, files={"file": ("a.txt", b"hello", "text/plain")}, data={"title": "A", "category": "Invoice"})
        assert r.status_code == 201, r.text
        return r.json()["id"]
    doc = await upload()
    for limit in ("records", "assets", "documents"):
        monkeypatch.setitem(plans.FREE_LIMITS, limit, 1)
    assert (await client.post(f"/api/v1/records/{record}/duplicate", headers=h)).status_code == 402
    # An archived record still counts, so bringing it back needs no room.
    assert (await client.post(f"/api/v1/records/{record}/archive", headers=h)).status_code == 200
    assert (await client.post(f"/api/v1/records/{record}/restore", headers=h)).status_code == 200

    async def refill(kind):
        if kind == "documents":
            return await upload()
        body = {"asset_type": "Laptop"} if kind == "assets" else {"name": "Second", "values": values}
        path = "assets" if kind == "assets" else f"records/by-type/{rt['id']}"
        r = await client.post(f"/api/v1/{path}", headers=h, json=body)
        assert r.status_code == 201, r.text
        return r.json()["id"]
    for kind, old in (("records", record), ("assets", asset), ("documents", doc)):
        assert (await client.delete(f"/api/v1/{kind}/{old}", headers=h)).status_code in (200, 204)
        new = await refill(kind)
        r = await client.post(f"/api/v1/{kind}/{old}/restore", headers=h)
        assert r.status_code == 402 and _code(r) == "UPGRADE_REQUIRED", (kind, r.text)
        assert (await client.delete(f"/api/v1/{kind}/{new}", headers=h)).status_code in (200, 204)
        assert (await client.post(f"/api/v1/{kind}/{old}/restore", headers=h)).status_code == 200, kind


async def test_costs_cannot_be_negative(client):
    h = _h(await _login(client, "admin@example.com", "admin12345"))
    rt, field, values, record = await _renewable(client, h)
    r = await client.post(f"/api/v1/records/by-type/{rt['id']}", headers=h, json={"name": "Minus", "values": values + [{"field_id": field["Cost"], "value": -5}]})
    assert r.status_code in (400, 422) and "negative" in r.text
    renew = f"/api/v1/records/{record}/renew"
    assert (await client.post(renew, headers=h, json={"new_date": "2028-01-01", "cost": -1})).status_code == 422
    assert (await client.post(renew, headers=h, json={"new_date": "2028-01-01", "cost": 0})).status_code == 200
    from pydantic import ValidationError
    from app.schemas.assignment import AssignmentCreate, AssignmentUpdate
    from app.schemas.renewal import RenewalUpdate
    for schema, extra in ((AssignmentCreate, {"effective_date": "2027-01-01"}), (AssignmentUpdate, {}), (RenewalUpdate, {})):
        for bad in (-0.01, float("inf")):
            with pytest.raises(ValidationError):
                schema(cost=bad, **extra)
