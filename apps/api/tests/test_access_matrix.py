"""Every access level and switch does exactly what the access catalogue says.

Each user gets one profile (Assets level, Records level, record-type grants,
switches) and is checked against representative endpoints. "allowed" means the
permission check passed (any status but 401/403); validation errors still count
as allowed because they happen after the access check.
"""
import secrets

import pytest
from tests.userhelp import add_user

pytestmark = pytest.mark.asyncio(loop_scope="session")

DENIED = (401, 403)


def _pw() -> str:
    return f"T{secrets.token_urlsafe(12)}9a!"


async def _admin(client):
    r = await client.post("/api/v1/auth/login", json={"identifier": "admin@example.com", "password": "admin12345"})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _user(client, h, name, profile):
    pw = _pw()
    u = await add_user(client, headers=h, json={"email": f"{name}@matrix-corp.com", "username": name, "name": name.title(), "password": pw})
    assert u.status_code == 201, u.text
    r = await client.put(f"/api/v1/users/{u.json()['id']}/access", headers=h, json=profile)
    assert r.status_code == 200, r.text
    login = await client.post("/api/v1/auth/login", json={"identifier": f"{name}@matrix-corp.com", "password": pw})
    assert login.status_code == 200, login.text
    return u.json()["id"], {"Authorization": f"Bearer {login.json()['access_token']}"}


def allowed(r):
    return r.status_code not in DENIED


def denied(r):
    return r.status_code in DENIED or r.status_code == 404


async def _setup(client, h):
    types = {t["name"]: t for t in (await client.get("/api/v1/record-types", headers=h)).json()}
    lic, dom, sub = types["License"], types["Domain"], types["Subscription"]

    async def rec(t, name):
        values = [{"field_id": f["id"], "value": "2027-01-01" if f["field_type"] == "date" else "x"} for f in t["fields"]
                  if f["required"] and f["field_type"] in ("text", "date", "email", "url")]
        r = await client.post(f"/api/v1/records/by-type/{t['id']}", headers=h, json={"name": name, "values": values})
        assert r.status_code == 201, r.text
        return r.json()["id"]
    emp = (await client.post("/api/v1/employees", headers=h, json={"name": "Matrix Person"})).json()
    asset = (await client.post("/api/v1/assets", headers=h, json={"asset_type": "Laptop", "brand": "Dell", "serial_number": "MX-1"})).json()
    return {"lic": lic["id"], "dom": dom["id"], "sub": sub["id"], "lic_rec": await rec(lic, "Matrix licence"),
            "dom_rec": await rec(dom, "matrix.example"), "sub_rec": await rec(sub, "Matrix sub"), "emp": emp["id"], "asset": asset["id"]}


async def test_assets_levels(client):
    h = await _admin(client)
    s = await _setup(client, h)
    a = s["asset"]
    _, none = await _user(client, h, "anone", {"assets": "none", "records": "none"})
    _, viewer = await _user(client, h, "aview", {"assets": "viewer"})
    _, editor = await _user(client, h, "aedit", {"assets": "editor"})
    _, manager = await _user(client, h, "amanage", {"assets": "manager"})

    get = lambda hh, p: client.get(f"/api/v1{p}", headers=hh)  # noqa: E731
    for p in ("/assets", f"/assets/{a}", "/borrows", "/documents", "/assets/repairs", "/reports/assets/inventory"):
        assert denied(await get(none, p)), p
        for who in (viewer, editor, manager):
            assert allowed(await get(who, p)), p
    # No access at all: not even the employee directory.
    assert denied(await get(none, "/employees"))

    async def create(hh, serial):
        return await client.post("/api/v1/assets", headers=hh, json={"asset_type": "Laptop", "serial_number": serial})
    assert denied(await create(viewer, "V-1"))
    assert allowed(await create(editor, "E-1")) and allowed(await create(manager, "M-1"))

    for hh, ok in ((viewer, False), (editor, True), (manager, True)):
        r = await client.patch(f"/api/v1/assets/{a}", headers=hh, json={"model": "Latitude"})
        assert allowed(r) is ok
        r = await client.post("/api/v1/borrows", headers=hh, json={"item_name": "Cable", "borrower_name": "Guest"})
        assert allowed(r) is ok, r.text
        r = await client.post(f"/api/v1/assets/{a}/repairs", headers=hh, json={"repair_date": "2026-01-02", "issue": "Fan"})
        assert allowed(r) is ok

    # Delete / restore, the employee directory and asset configuration are Manager only.
    for hh, ok in ((viewer, False), (editor, False), (manager, True)):
        assert allowed(await client.post("/api/v1/employees", headers=hh, json={"name": f"New {ok} {secrets.token_hex(2)}"})) is ok
        assert allowed(await client.post("/api/v1/reference/brand", headers=hh, json={"name": f"Brand {secrets.token_hex(3)}"})) is ok
    assert denied(await client.delete(f"/api/v1/assets/{a}", headers=editor))
    assert (await client.delete(f"/api/v1/assets/{a}", headers=manager)).status_code == 204
    assert denied(await client.post(f"/api/v1/assets/{a}/restore", headers=editor))
    assert allowed(await client.post(f"/api/v1/assets/{a}/restore", headers=manager))

    # Asset levels never open records, users or workspace settings.
    for hh in (viewer, editor, manager):
        assert denied(await get(hh, f"/records/by-type/{s['lic']}"))
        assert denied(await get(hh, "/record-types"))
        assert denied(await get(hh, "/reminders/rules"))
        assert denied(await get(hh, "/users"))
        assert denied(await client.put("/api/v1/settings/currency", headers=hh, json={"default_currency": "USD", "rates": {}}))
        assert denied(await get(hh, "/audit-logs"))


async def test_records_levels_and_grants(client):
    h = await _admin(client)
    s = await _setup(client, h)
    grants = [{"record_type_id": s["lic"], "access": "edit"}, {"record_type_id": s["dom"], "access": "view"}]
    _, viewer = await _user(client, h, "rview", {"records": "viewer", "grants": grants})
    _, editor = await _user(client, h, "redit", {"records": "editor", "grants": grants})
    _, manager = await _user(client, h, "rmanage", {"records": "manager", "grants": grants})
    _, nogrant = await _user(client, h, "rnogrant", {"records": "manager"})
    _, ignored = await _user(client, h, "rignored", {"records": "none", "grants": grants})
    get = lambda hh, p: client.get(f"/api/v1{p}", headers=hh)  # noqa: E731

    # Seeing records: granted types only; grants mean nothing without a Records level.
    for hh in (viewer, editor, manager):
        assert allowed(await get(hh, f"/records/by-type/{s['lic']}"))
        assert allowed(await get(hh, f"/records/{s['dom_rec']}"))
        assert denied(await get(hh, f"/records/by-type/{s['sub']}"))
        assert denied(await get(hh, f"/records/{s['sub_rec']}"))
        assert allowed(await get(hh, "/reminders/rules"))
        assert allowed(await get(hh, "/reports/forecast"))
        names = {t["id"] for t in (await get(hh, "/record-types")).json()}
        assert names == {s["lic"], s["dom"]}
    for hh in (nogrant, ignored):
        assert denied(await get(hh, f"/records/by-type/{s['lic']}"))
    assert denied(await get(ignored, "/record-types")) and denied(await get(ignored, "/reminders/rules"))

    async def create(hh, type_id):
        return await client.post(f"/api/v1/records/by-type/{type_id}", headers=hh, json={"name": "Try", "values": []})

    async def update(hh, rid):
        return await client.put(f"/api/v1/records/{rid}", headers=hh, json={"name": "Renamed"})
    # Viewer: read-only everywhere, even in an Edit type.
    assert denied(await create(viewer, s["lic"])) and denied(await update(viewer, s["lic_rec"]))
    # Editor and Manager: write in Edit types, read-only in View types.
    for hh in (editor, manager):
        assert allowed(await create(hh, s["lic"])) and allowed(await update(hh, s["lic_rec"]))
        assert denied(await create(hh, s["dom"])) and denied(await update(hh, s["dom_rec"]))
    # Export: Editor and Manager; Viewer may only run reports.
    assert denied(await get(viewer, f"/reports/{s['lic']}/excel"))
    assert allowed(await get(editor, f"/reports/{s['lic']}/excel"))
    # Archive / delete and reminder rules: Manager only, and only in Edit types.
    assert denied(await client.delete(f"/api/v1/records/{s['lic_rec']}", headers=editor))
    assert denied(await client.delete(f"/api/v1/records/{s['dom_rec']}", headers=manager))
    rule = {"record_type_id": s["lic"], "name": "Matrix 7d", "days_before": 7}
    assert denied(await client.post("/api/v1/reminders/rules", headers=editor, json=rule))
    assert allowed(await client.post("/api/v1/reminders/rules", headers=manager, json=rule))
    assert denied(await client.post("/api/v1/reminders/rules", headers=manager, json={**rule, "record_type_id": s["dom"]}))
    # Fields of granted Edit types: Manager. Brand-new record types: system administrators only.
    field = {"name": f"Matrix {secrets.token_hex(2)}", "field_type": "text"}
    assert denied(await client.post(f"/api/v1/record-types/{s['lic']}/fields", headers=editor, json=field))
    assert allowed(await client.post(f"/api/v1/record-types/{s['lic']}/fields", headers=manager, json=field))
    assert denied(await client.post(f"/api/v1/record-types/{s['dom']}/fields", headers=manager, json=field))
    assert denied(await client.post("/api/v1/record-types", headers=manager, json={"name": "Not allowed"}))
    assert (await client.delete(f"/api/v1/records/{s['lic_rec']}", headers=manager)).status_code == 204

    # Records levels never open assets, users or settings.
    for hh in (viewer, editor, manager):
        assert denied(await get(hh, "/assets")) and denied(await get(hh, "/borrows")) and denied(await get(hh, "/documents"))
        assert denied(await get(hh, "/users")) and denied(await get(hh, "/audit-logs"))


async def test_switches_and_system_admin(client):
    h = await _admin(client)
    s = await _setup(client, h)
    uid, ws = await _user(client, h, "wsadmin", {"workspace_admin": True})
    _, ai = await _user(client, h, "aionly", {"assistant": True})
    _, plain = await _user(client, h, "plain", {})
    get = lambda hh, p: client.get(f"/api/v1{p}", headers=hh)  # noqa: E731

    # Workspace admin: users, settings, currency, health; no assets, records or notifications.
    assert allowed(await get(ws, "/users"))
    assert allowed(await get(ws, "/reminders/bots"))  # Settings > Notifications reads bot names (tokens masked)
    assert allowed(await client.put("/api/v1/settings/currency", headers=ws, json={"default_currency": "USD", "rates": {}}))
    for p in ("/assets", f"/records/by-type/{s['lic']}", "/record-types", "/reminders/recipients", "/reminders/logs", "/audit-logs"):
        assert denied(await get(ws, p)), p
    # Only system administrators change anyone's access, including their own.
    assert denied(await client.put(f"/api/v1/users/{uid}/access", headers=ws, json={"assets": "manager", "workspace_admin": True}))
    assert (await get(h, f"/users/{uid}/access")).json()["assets"] == "none"

    # AI assistant: may use the AI; opens nothing else.
    status = (await get(ai, "/help/chat/status")).json()
    assert status.get("ai_allowed", True) is not False
    for p in ("/assets", "/record-types", "/users"):
        assert denied(await get(ai, p)), p
    # No access at all: only their own account.
    for p in ("/assets", "/employees", "/record-types", "/users", "/reminders/rules", "/reports/forecast", "/documents"):
        assert denied(await get(plain, p)), p
    assert (await get(plain, "/auth/me")).status_code == 200

    # System administrator: every type, audit logs and new record types.
    assert allowed(await get(h, f"/records/by-type/{s['sub']}"))
    assert allowed(await get(h, "/audit-logs"))
    assert allowed(await client.post("/api/v1/record-types", headers=h, json={"name": f"Admin type {secrets.token_hex(2)}"}))


async def test_access_changes_sign_the_user_out(client):
    """Changing someone's access ends their sessions at once; signing in again gives the new access."""
    h = await _admin(client)
    pw = _pw()
    u = (await add_user(client, headers=h, json={"email": "changer@matrix-corp.com", "username": "changer", "name": "Changer", "password": pw})).json()
    await client.put(f"/api/v1/users/{u['id']}/access", headers=h, json={"assets": "viewer"})

    async def sign_in():
        r = await client.post("/api/v1/auth/login", json={"identifier": "changer@matrix-corp.com", "password": pw})
        return {"Authorization": f"Bearer {r.json()['access_token']}"}
    uh = await sign_in()
    body = {"asset_type": "Laptop", "serial_number": "CH-1"}
    assert denied(await client.post("/api/v1/assets", headers=uh, json=body))
    await client.put(f"/api/v1/users/{u['id']}/access", headers=h, json={"assets": "editor"})
    assert (await client.get("/api/v1/assets", headers=uh)).status_code == 401  # old session revoked
    uh = await sign_in()
    assert allowed(await client.post("/api/v1/assets", headers=uh, json=body))
    await client.put(f"/api/v1/users/{u['id']}/access", headers=h, json={"assets": "none"})
    uh = await sign_in()
    assert denied(await client.get("/api/v1/assets", headers=uh))
