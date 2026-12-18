"""One email in several workspaces: a person who owns their own workspace is
invited into another company as a regular user, switches between them, and
keeps one password; admins elsewhere cannot take the account over."""
import re

import pytest

from app.core.config import get_settings

pytestmark = pytest.mark.asyncio(loop_scope="session")
EMAIL, PW = "nina@newco.example.com", "newco-password-1"


@pytest.fixture
def outbox(monkeypatch):
    sent = []

    async def fake_send(to, subject, html, text, workspace_id=None):
        sent.append({"to": to, "subject": subject, "text": text})
    monkeypatch.setattr("app.services.signup.send_email", fake_send)
    monkeypatch.setattr("app.api.v1.account.send_email", fake_send)
    monkeypatch.setattr(get_settings(), "SIGNUP_CHECK_MX", False)
    return sent


def _token(mail) -> str:
    return re.search(r"token=([\w-]+)", mail["text"]).group(1)


def _h(r) -> dict:
    assert r.status_code in (200, 201), r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _login(client, email, password, workspace_id=None):
    body = {"identifier": email, "password": password}
    if workspace_id:
        body["workspace_id"] = workspace_id
    return await client.post("/api/v1/auth/login", json=body)


async def _own_workspace(client, outbox):
    r = await client.post("/api/v1/auth/signup", json={"company_name": "NewCo", "name": "Nina", "email": EMAIL,
                                                       "password": PW, "accept_terms": True})
    assert r.status_code == 200, r.text
    return _h(await client.post("/api/v1/auth/signup/confirm", json={"token": _token(outbox[-1])}))


async def _invite_to_demo(client, outbox):
    demo = _h(await _login(client, "admin@example.com", "admin12345"))
    r = await client.post("/api/v1/users", json={"email": EMAIL.upper(), "username": "nina", "name": "Nina", "password": "admin-set-pass"}, headers=demo)
    assert r.status_code == 409 and "invite" in r.json()["detail"]["error"]["message"]
    r = await client.post("/api/v1/users", json={"email": EMAIL, "username": "nina", "name": "Nina"}, headers=demo)
    assert r.status_code == 201, r.text
    assert "usual" in outbox[-1]["text"]
    return demo, r.json()["id"], _token(outbox[-1])


async def test_owner_elsewhere_accepts_an_invitation_and_switches(client, outbox):
    own = await _own_workspace(client, outbox)
    demo_admin, demo_uid, token = await _invite_to_demo(client, outbox)
    info = (await client.get(f"/api/v1/auth/invitations/{token}")).json()
    assert info["existing_account"] and info["workspace_name"] and not info["mfa"]
    # Accepting needs their own password, not a new one.
    r = await client.post("/api/v1/auth/invitations/accept", json={"token": token, "password": "something-else-1"})
    assert r.status_code == 401
    in_demo = _h(await client.post("/api/v1/auth/invitations/accept", json={"token": token, "password": PW}))
    me = (await client.get("/api/v1/auth/me", headers=in_demo)).json()
    assert me["id"] == demo_uid and not me["is_superuser"]  # a regular user in Demo...
    assert (await client.post("/api/v1/auth/invitations/accept", json={"token": token, "password": PW})).status_code == 400

    spaces = (await client.get("/api/v1/auth/workspaces", headers=in_demo)).json()
    assert len(spaces) == 2 and sum(s["current"] for s in spaces) == 1
    newco = next(s for s in spaces if not s["current"])
    assert newco["is_admin"] and newco["plan"] == "free"  # ...and the admin of their own
    back = _h(await client.post("/api/v1/auth/switch-workspace", json={"workspace_id": newco["workspace_id"]}, headers=in_demo))
    assert (await client.get("/api/v1/auth/me", headers=back)).json()["is_superuser"]
    # Signing in picks a workspace; workspace_id picks a specific one.
    assert (await _login(client, EMAIL, PW)).status_code == 200
    r = await _login(client, EMAIL, PW, workspace_id=1)
    assert (await client.get("/api/v1/auth/me", headers=_h(r))).json()["id"] == demo_uid
    # Not a member: no switching in.
    assert (await client.post("/api/v1/auth/switch-workspace", json={"workspace_id": 99999}, headers=own)).status_code == 404


async def test_one_password_everywhere_and_admins_cannot_take_over(client, outbox):
    await _own_workspace(client, outbox)
    demo_admin, demo_uid, token = await _invite_to_demo(client, outbox)
    in_demo = _h(await client.post("/api/v1/auth/invitations/accept", json={"token": token, "password": PW}))
    # The Demo admin can no longer set this person's password or email.
    r = await client.put(f"/api/v1/users/{demo_uid}", json={"password": "taken-over-pass"}, headers=demo_admin)
    assert r.status_code == 409
    r = await client.put(f"/api/v1/users/{demo_uid}", json={"email": "other@example.com"}, headers=demo_admin)
    assert r.status_code == 409
    # Changing it in Demo changes it in NewCo too.
    r = await client.put("/api/v1/users/me/password", json={"current_password": PW, "new_password": "brand-new-pass-2"}, headers=in_demo)
    assert r.status_code in (200, 204), r.text
    spaces = (await client.get("/api/v1/auth/workspaces", headers=_h(await _login(client, EMAIL, "brand-new-pass-2", 1)))).json()
    newco = next(s for s in spaces if not s["current"])["workspace_id"]
    assert (await _login(client, EMAIL, "brand-new-pass-2", newco)).status_code == 200
    assert (await _login(client, EMAIL, PW, newco)).status_code == 401
    # A password reset (they own the email) also applies everywhere.
    assert (await client.post("/api/v1/auth/password-reset/request", json={"email": EMAIL})).status_code == 200
    reset = next(m for m in reversed(outbox) if "reset-password" in m["text"])
    r = await client.post("/api/v1/auth/password-reset/confirm", json={"token": _token(reset), "password": "after-reset-pass-3"})
    assert r.status_code == 200, r.text
    for ws in (1, newco):
        assert (await _login(client, EMAIL, "after-reset-pass-3", ws)).status_code == 200


async def test_admin_set_password_does_not_join_up(client, outbox):
    """An account an admin made with a password under someone's email stays apart from theirs."""
    await _own_workspace(client, outbox)
    # Before the person existed elsewhere? Simulate an old admin-made Demo row with another password.
    from app.core.security import hash_password
    from app.db.session import workspace_session
    from app.models.user import User
    async with workspace_session() as db:
        db.add(User(email=EMAIL, username="nina-old", name="Nina", hashed_password=hash_password("admin-knows-this")))
        await db.commit()
    known = _h(await _login(client, EMAIL, "admin-knows-this"))
    spaces = (await client.get("/api/v1/auth/workspaces", headers=known)).json()
    assert len(spaces) == 1  # cannot switch into NewCo with the admin-known password
    newco_id = None
    own = _h(await _login(client, EMAIL, PW))
    for s in (await client.get("/api/v1/auth/workspaces", headers=own)).json():
        newco_id = s["workspace_id"] if s["current"] else newco_id
    assert (await client.post("/api/v1/auth/switch-workspace", json={"workspace_id": newco_id}, headers=known)).status_code == 404


async def test_signed_in_person_creates_another_workspace(client, outbox):
    own = await _own_workspace(client, outbox)
    r = await client.post("/api/v1/auth/signup", json={"company_name": "Again", "name": "Nina", "email": EMAIL,
                                                       "password": PW, "accept_terms": True})
    assert r.status_code == 409 and "Create a workspace" in r.json()["detail"]["error"]["message"]
    second = _h(await client.post("/api/v1/auth/workspaces", json={"company_name": "Side Project"}, headers=own))
    plan = (await client.get("/api/v1/workspace/plan", headers=second)).json()
    assert plan["workspace"]["name"] == "Side Project" and plan["plan"] == "free"
    assert len((await client.get("/api/v1/auth/workspaces", headers=second)).json()) == 2
