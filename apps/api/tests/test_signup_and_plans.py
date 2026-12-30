"""Self-service sign-up, email invitations and Free/Pro plan limits."""
import re

import pytest

from app.core.config import get_settings
from tests.userhelp import add_user

pytestmark = pytest.mark.asyncio(loop_scope="session")


@pytest.fixture
def outbox(monkeypatch):
    sent = []

    async def fake_send(to, subject, html, text, workspace_id=None):
        sent.append({"to": to, "subject": subject, "text": text})
    monkeypatch.setattr("app.services.signup.send_email", fake_send)
    monkeypatch.setattr(get_settings(), "SIGNUP_CHECK_MX", False)
    return sent


def _token(mail) -> str:
    return re.search(r"token=([\w-]+)", mail["text"]).group(1)


async def _signup(client, outbox, email="owner@newco.example.com", company="NewCo"):
    r = await client.post("/api/v1/auth/signup", json={"company_name": company, "name": "Nina Owner", "email": email,
                                                       "password": "newco-password-1", "accept_terms": True})
    assert r.status_code == 200, r.text
    r = await client.post("/api/v1/auth/signup/confirm", json={"token": _token(outbox[-1])})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def test_disposable_and_taken_emails_are_refused(client, outbox):
    body = {"company_name": "X Co", "name": "X", "password": "long-enough-pw", "accept_terms": True}
    r = await client.post("/api/v1/auth/signup", json={**body, "email": "a@mailinator.com"})
    assert r.status_code == 400 and "Temporary" in r.text
    r = await client.post("/api/v1/auth/signup", json={**body, "email": "a@inbox.yopmail.com"})
    assert r.status_code == 400
    r = await client.post("/api/v1/auth/signup", json={**body, "email": "admin@example.com"})
    assert r.status_code == 409
    r = await client.post("/api/v1/auth/signup", json={**body, "email": "someone@gmail.com", "accept_terms": False})
    assert r.status_code == 400
    assert outbox == []


async def test_signup_creates_a_free_workspace_owned_by_the_signer(client, outbox):
    h = await _signup(client, outbox)
    me = (await client.get("/api/v1/auth/me", headers=h)).json()
    assert me["email"] == "owner@newco.example.com" and me["is_superuser"]
    plan = (await client.get("/api/v1/workspace/plan", headers=h)).json()
    assert plan["plan"] == "free" and plan["workspace"]["name"] == "NewCo"
    assert plan["usage"]["users"] == 1 and plan["usage"]["assets"] == 0
    # The link works once; the new workspace sees none of Demo's data.
    r = await client.post("/api/v1/auth/signup/confirm", json={"token": _token(outbox[-1])})
    assert r.status_code == 400
    assert (await client.get("/api/v1/assets", headers=h)).json()["total"] == 0
    # Same company name again gets its own slug.
    await _signup(client, outbox, email="boss@newco2.example.com", company="NewCo")


async def test_new_workspace_starter_types_have_working_renewals(client, outbox):
    h = await _signup(client, outbox, email="owner@renewco.example.com", company="RenewCo")
    types = {t["slug"]: t for t in (await client.get("/api/v1/record-types", headers=h)).json()}
    assert set(types) >= {"subscription", "domain", "license"}
    for slug, days in {"license": [30, 7, 1, 0], "subscription": [7, 3, 1, 0], "domain": [7, 3, 1, 0]}.items():
        t = (await client.get(f"/api/v1/record-types/{types[slug]['id']}", headers=h)).json()
        field = next(f for f in t["fields"] if f["id"] == t["reminder_field_id"])
        assert field["name"] in ("Renewal Date", "Expiry Date")
        rules = (await client.get("/api/v1/reminders/rules", params={"record_type_id": t["id"]}, headers=h)).json()
        assert sorted((r["days_before"] for r in rules), reverse=True) == days


async def test_free_plan_limits_and_locked_features(client, outbox):
    h = await _signup(client, outbox)
    # One user only: inviting a second needs Pro.
    r = await add_user(client, json={"email": "two@newco.example.com", "username": "two", "name": "Two"}, headers=h)
    assert r.status_code == 402 and r.json()["detail"]["error"]["details"]["limit"] == "users"
    # 25 assets, then 402.
    from app.services import plans
    plans.FREE_LIMITS["assets"], cap = 2, plans.FREE_LIMITS["assets"]
    try:
        for n in range(2):
            r = await client.post("/api/v1/assets", json={"asset_type": "Laptop", "name": f"L{n}"}, headers=h)
            assert r.status_code == 201, r.text
        r = await client.post("/api/v1/assets", json={"asset_type": "Laptop", "name": "L3"}, headers=h)
        assert r.status_code == 402 and r.json()["detail"]["error"]["code"] == "UPGRADE_REQUIRED"
    finally:
        plans.FREE_LIMITS["assets"] = cap
    # Pro-only features.
    r = await client.post("/api/v1/api-tokens", json={"name": "ci"}, headers=h)
    assert r.status_code == 402 and r.json()["detail"]["error"]["details"]["feature"] == "api_tokens"
    r = await client.put("/api/v1/settings/branding", json={"primary_color": "#123456"}, headers=h)
    assert r.status_code == 402
    # The demo workspace is always Pro.
    demo = {"Authorization": "Bearer " + (await client.post("/api/v1/auth/login", json={
        "identifier": "admin@example.com", "password": "admin12345"})).json()["access_token"]}
    assert (await client.get("/api/v1/workspace/plan", headers=demo)).json()["plan"] == "pro"


async def test_invited_user_chooses_a_password(client, monkeypatch):
    sent = []

    async def fake_send(to, subject, html, text, workspace_id=None):
        sent.append({"to": to, "text": text})
    monkeypatch.setattr("app.services.signup.send_email", fake_send)
    r = await client.post("/api/v1/auth/login", json={"identifier": "admin@example.com", "password": "admin12345"})
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    r = await add_user(client, json={"email": "invitee@example.com", "username": "invitee", "name": "In Vitee"}, headers=h)
    assert r.status_code == 201, r.text
    uid = r.json()["id"]
    assert r.json()["invitation_pending"] and sent[-1]["to"] == "invitee@example.com"
    # Cannot sign in yet; a resend replaces the link.
    first = _token(sent[-1])
    assert (await client.post(f"/api/v1/users/{uid}/invitation", headers=h)).status_code == 200
    second = _token(sent[-1])
    assert (await client.post("/api/v1/auth/invitations/accept", json={"token": first, "password": "my-own-password"})).status_code == 400
    # An invitation link is not a password reset.
    assert (await client.post("/api/v1/auth/password-reset/confirm", json={"token": second, "password": "my-own-password"})).status_code == 400
    r = await client.post("/api/v1/auth/invitations/accept", json={"token": second, "password": "my-own-password"})
    assert r.status_code == 200, r.text
    r = await client.post("/api/v1/auth/login", json={"identifier": "invitee@example.com", "password": "my-own-password"})
    assert r.status_code == 200
    users = (await client.get("/api/v1/users", headers=h)).json()
    rows = users["items"] if isinstance(users, dict) else users
    assert not next(u for u in rows if u["id"] == uid)["invitation_pending"]
    assert (await client.post(f"/api/v1/users/{uid}/invitation", headers=h)).status_code == 409


async def test_signup_records_the_accepted_terms_version(client, outbox):
    from app.core.legal import LEGAL_VERSION
    body = {"company_name": "Terms Co", "name": "Tess", "email": "tess@termsco.example.com",
            "password": "terms-password-1", "accept_terms": True}
    # A tab opened before the terms changed is asked to reload instead of agreeing to text it never saw.
    r = await client.post("/api/v1/auth/signup", json={**body, "terms_version": "2000-01-01"})
    assert r.status_code == 400 and "terms were updated" in r.text
    r = await client.post("/api/v1/auth/signup", json={**body, "terms_version": LEGAL_VERSION})
    assert r.status_code == 200, r.text
    r = await client.post("/api/v1/auth/signup/confirm", json={"token": _token(outbox[-1])})
    assert r.status_code == 200, r.text
    from sqlalchemy import select
    from app.db.session import AsyncSessionLocal
    from app.models.workspace import Workspace
    async with AsyncSessionLocal() as db:
        ws = (await db.execute(select(Workspace).where(Workspace.name == "Terms Co"))).scalar_one()
        assert ws.terms_version == LEGAL_VERSION and ws.terms_accepted_at is not None
    assert (await client.get("/api/v1/auth/signup/plans")).json()["legal_version"] == LEGAL_VERSION
    assert (await client.get("/api/v1/legal")).json()["version"] == LEGAL_VERSION
