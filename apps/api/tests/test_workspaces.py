"""Workspaces (multi-company): one company can never see or change another's data.

API-level isolation is enforced by Postgres row-level security, which the
superuser test login skips, so those tests run only with RECORDS_TEST_RLS=1
(CI runs the suite both ways). The database-level test connects as the
keepit_app role itself and always runs.
"""
import os

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import create_async_engine

pytestmark = pytest.mark.asyncio(loop_scope="session")
RLS = os.getenv("RECORDS_TEST_RLS") == "1"
needs_rls = pytest.mark.skipif(not RLS, reason="isolation is enforced by row-level security; run with RECORDS_TEST_RLS=1")
ACME_PW = "acme-password-0001"


async def _login(client, ident="admin@example.com", password="admin12345"):
    r = await client.post("/api/v1/auth/login", json={"identifier": ident, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _acme(plan: str = "pro") -> int:
    """A second customer workspace with its own admin (Pro unless asked, so plan limits stay out of the way)."""
    from app.core.security import hash_password
    from app.db.session import AsyncSessionLocal
    from app.seed import provision_workspace
    async with AsyncSessionLocal() as db:
        ws, _ = await provision_workspace(db, "Acme Ltd", "acme", {
            "email": "owner@acme.example.com", "username": "acme.owner", "name": "Acme Owner", "hashed_password": hash_password(ACME_PW)})
        from app.db.session import use_workspace
        await use_workspace(db, None)  # only system jobs may change a workspace row
        ws.plan = plan
        await db.commit()
        return ws.id


async def test_new_workspace_gets_its_own_starter_data(client):
    from app.db.session import workspace_session
    from app.models.record_type import RecordType
    from app.models.reference import ReferenceItem
    acme = await _acme()
    for ws in (1, acme):
        async with workspace_session(ws) as db:
            slugs = set((await db.execute(select(RecordType.slug).where(RecordType.workspace_id == ws))).scalars())
            lists = (await db.execute(select(ReferenceItem.id).where(ReferenceItem.workspace_id == ws))).all()
        # The same record-type slugs exist in both workspaces: names are unique per workspace only.
        assert {"subscription", "domain", "license"} <= slugs
        assert lists


async def test_database_policies_keep_workspaces_apart(client):
    """Connect as keepit_app (no superuser bypass) and try to cross workspaces in SQL."""
    from urllib.parse import urlparse, urlunparse
    from app.db.rls import grant_statements, role_statements
    pw = "disposable-test-app-role-0001"
    acme = await _acme()
    owner_url = os.environ["RECORDS_TEST_DB"]
    owner = create_async_engine(owner_url)
    async with owner.begin() as conn:
        for sql in role_statements(pw) + grant_statements():
            await conn.execute(text(sql))
        acme_type = (await conn.execute(text("SELECT id FROM record_types WHERE workspace_id = :w LIMIT 1"), {"w": acme})).scalar_one()
        await conn.execute(text("SELECT set_config('app.workspace_id', :w, true)"), {"w": str(acme)})
        await conn.execute(text("INSERT INTO records (record_type_id, name, status, archived, created_at, updated_at) "
                                "VALUES (:t, 'acme-secret', 'active', false, now(), now())"), {"t": acme_type})
    await owner.dispose()

    u = urlparse(owner_url)
    app_engine = create_async_engine(urlunparse(u._replace(netloc=f"keepit_app:{pw}@{u.hostname}:{u.port or 5432}")))
    demo = text("SELECT set_config('app.workspace_id', '1', true), set_config('app.is_admin', 'on', true), "
                "set_config('app.user_id', (SELECT min(id)::text FROM users WHERE workspace_id = 1), true)")
    try:
        async with app_engine.connect() as conn:
            async with conn.begin():
                await conn.execute(demo)
                # Even a workspace admin of Demo sees none of Acme's rows, in any table.
                for table in ("records", "record_types", "users", "reference_items", "system_settings"):
                    leaked = (await conn.execute(text(f"SELECT count(*) FROM {table} WHERE workspace_id = :w"), {"w": acme})).scalar()  # nosec B608
                    assert leaked == 0, table
                assert (await conn.execute(text("UPDATE records SET name = 'pwned' WHERE name = 'acme-secret'"))).rowcount == 0
                assert (await conn.execute(text("DELETE FROM users WHERE workspace_id = :w"), {"w": acme})).rowcount == 0
            # Writing a row into another workspace is refused outright.
            with pytest.raises(Exception, match="row-level security"):
                async with conn.begin():
                    await conn.execute(demo)
                    await conn.execute(text("INSERT INTO records (workspace_id, record_type_id, name, status, archived, created_at, updated_at) "
                                            "VALUES (:w, :t, 'planted', 'active', false, now(), now())"), {"w": acme, "t": acme_type})
            # A signed-in user with no workspace in context sees nothing at all (fail closed).
            async with conn.begin():
                await conn.execute(text("SELECT set_config('app.user_id', '1', true)"))
                assert (await conn.execute(text("SELECT count(*) FROM records"))).scalar() == 0
                assert (await conn.execute(text("SELECT count(*) FROM users"))).scalar() == 0
            # Platform-wide rows: workspaces read the worker heartbeats, never write them.
            async with conn.begin():
                await conn.execute(text("SELECT set_config('app.workspace_id', '', true), set_config('app.user_id', '', true)"))
                await conn.execute(text("INSERT INTO system_settings (key, value, created_at, updated_at) "
                                        "VALUES ('worker_schedule_heartbeat', 'x', now(), now())"))
            async with conn.begin():
                await conn.execute(demo)
                assert (await conn.execute(text("SELECT count(*) FROM system_settings WHERE key = 'worker_schedule_heartbeat'"))).scalar() == 1
                assert (await conn.execute(text("UPDATE system_settings SET value = 'y' WHERE workspace_id IS NULL"))).rowcount == 0
    finally:
        await app_engine.dispose()


@needs_rls
async def test_api_never_crosses_workspaces(client):
    await _acme()
    demo = await _login(client)
    acme = await _login(client, "owner@acme.example.com", ACME_PW)

    # Acme creates data of every common kind.
    rt = await client.post("/api/v1/record-types", json={"name": "Acme Contracts", "fields": [{"name": "Renewal Date", "field_type": "date"}]}, headers=acme)
    assert rt.status_code == 201, rt.text
    rt = rt.json()
    rec = await client.post(f"/api/v1/records/by-type/{rt['id']}", json={
        "name": "Acme secret contract", "status": "active",
        "values": [{"field_id": rt["fields"][0]["id"], "value": "2027-03-01"}]}, headers=acme)
    assert rec.status_code == 201, rec.text
    emp = await client.post("/api/v1/employees", json={"name": "Acme Person", "email": "person@acme.example.com"}, headers=acme)
    assert emp.status_code == 201, emp.text
    asset = await client.post("/api/v1/assets", json={"asset_type": "Laptop", "serial_number": "ACME-0001"}, headers=acme)
    assert asset.status_code == 201, asset.text
    role = await client.post("/api/v1/users/roles", json={"name": "Acme auditors", "permission_ids": []}, headers=acme)
    assert role.status_code == 201, role.text
    acme_owner = (await client.get("/api/v1/auth/me", headers=acme)).json()["id"]

    # Demo's admin cannot read, list, search, change or delete any of it.
    for path in (f"/api/v1/records/{rec.json()['id']}", f"/api/v1/employees/{emp.json()['id']}",
                 f"/api/v1/assets/{asset.json()['id']}", f"/api/v1/record-types/{rt['id']}", f"/api/v1/users/{acme_owner}"):
        r = await client.get(path, headers=demo)
        assert r.status_code == 404, (path, r.status_code)
    assert (await client.put(f"/api/v1/users/{acme_owner}", json={"name": "Hijacked"}, headers=demo)).status_code == 404
    assert (await client.delete(f"/api/v1/employees/{emp.json()['id']}", headers=demo)).status_code == 404
    assert (await client.delete(f"/api/v1/assets/{asset.json()['id']}", headers=demo)).status_code == 404
    assert "Acme" not in (await client.get("/api/v1/record-types", headers=demo)).text
    assert "acme" not in (await client.get("/api/v1/users", headers=demo)).text.lower()
    assert "Acme" not in (await client.get("/api/v1/employees", headers=demo)).text
    assert "ACME-0001" not in (await client.get("/api/v1/assets", headers=demo)).text
    assert "Acme" not in (await client.get("/api/v1/search", params={"q": "Acme"}, headers=demo)).text
    assert "Acme auditors" not in (await client.get("/api/v1/users/roles", headers=demo)).text
    assert "Acme" not in (await client.get("/api/v1/audit", headers=demo)).text

    # And the other way round: Acme sees only its own people.
    users = (await client.get("/api/v1/users", headers=acme)).json()["items"]
    assert [u["username"] for u in users] == ["acme.owner"]

    # Built-in roles are shared, so no workspace may change them.
    system_role = next(r for r in (await client.get("/api/v1/users/roles", headers=acme)).json() if r["is_system"])
    assert (await client.put(f"/api/v1/users/roles/{system_role['id']}", json={"name": "Mine now"}, headers=acme)).status_code == 409

    # Settings are per workspace: Acme's colour does not repaint Demo.
    assert (await client.put("/api/v1/settings/branding", json={"primary_color": "#112233"}, headers=acme)).status_code == 200
    assert (await client.get("/api/v1/branding", headers=acme)).json()["primary_color"] == "#112233"
    assert (await client.get("/api/v1/branding", headers=demo)).json()["primary_color"] != "#112233"
    assert (await client.get("/api/v1/branding")).json()["primary_color"] != "#112233"  # signed out: the platform brand


@needs_rls  # without RLS a superuser sees both workspaces' settings at once
async def test_worker_runs_each_workspace_separately(client):
    from app.db.session import workspace_session
    from app.models.settings import SystemSetting
    from app.workers.scheduler import run_reminder_cycle
    acme = await _acme()
    for ws in (1, acme):  # both workspaces hold the same setting keys
        async with workspace_session(ws) as db:
            db.add(SystemSetting(key="timezone", value="Asia/Yangon"))
            await db.commit()
    await run_reminder_cycle()
    await run_reminder_cycle()  # the second run updates each workspace's own worker_last_run
    from app.db.session import AsyncSessionLocal
    async with AsyncSessionLocal() as db:
        rows = dict((await db.execute(select(SystemSetting.key, SystemSetting.value).where(
            SystemSetting.workspace_id.is_(None), SystemSetting.key.like("worker_schedule_%")))).all())
    assert rows.get("worker_schedule_success") and not rows.get("worker_schedule_failure")
    async with AsyncSessionLocal() as db:
        last_runs = (await db.execute(select(SystemSetting.workspace_id).where(SystemSetting.key == "worker_last_run"))).scalars().all()
    assert sorted(last_runs) == [1, acme]


async def test_platform_admin_is_created_only_from_the_command_line(client, capsys):
    from app.models.user import User
    from app.tools.create_platform_admin import create
    assert await create("Staff@Keepit.example.com", "keepit.staff", "Keepit Staff") == 0
    out = capsys.readouterr().out
    password = out.split("Temporary password:")[1].split()[0]
    from app.db.session import AsyncSessionLocal
    async with AsyncSessionLocal() as db:  # system context: staff live in their own workspace
        staff = (await db.execute(select(User).where(User.email == "staff@keepit.example.com"))).scalar_one()
        assert staff.is_platform_admin and staff.is_superuser and staff.must_change_password
        from app.models.workspace import STAFF_WORKSPACE_SLUG, Workspace
        home = await db.get(Workspace, staff.workspace_id)
        assert home.slug == STAFF_WORKSPACE_SLUG and home.is_internal
    # Running it again promotes (no new account, password untouched); a taken username is refused.
    assert await create("staff@keepit.example.com", "keepit.staff", None) == 0
    assert await create("other@keepit.example.com", "keepit.staff", None) == 1
    # A customer's email cannot become a staff account; a customer's username can be reused.
    assert await create("admin@example.com", "boss", None) == 1
    assert await create("allen@keepit.example.com", "admin", None, print_password=False) == 0
    assert "Temporary password" not in capsys.readouterr().out

    staff_headers = await _login(client, "staff@keepit.example.com", password)
    assert (await client.get("/api/v1/auth/me", headers=staff_headers)).status_code == 200
    # A customer's admin cannot edit, lock out or delete Keepit staff: staff live in their own
    # workspace (404 under RLS), and the account guard refuses it anyway (403).
    demo = await _login(client)
    assert (await client.put(f"/api/v1/users/{staff.id}", json={"is_active": False}, headers=demo)).status_code in (403, 404)
    assert (await client.delete(f"/api/v1/users/{staff.id}", headers=demo)).status_code in (403, 404)
    assert (await client.put(f"/api/v1/users/{staff.id}/record-type-access", json={"record_type_ids": []}, headers=demo)).status_code in (403, 404)


async def test_sign_in_is_by_email_and_usernames_are_per_workspace(client):
    await _acme()
    demo = await _login(client)
    acme = await _login(client, "owner@acme.example.com", ACME_PW)
    # A username no longer signs in (it is not unique across workspaces).
    r = await client.post("/api/v1/auth/login", json={"identifier": "admin", "password": "admin12345"})
    assert r.status_code == 401
    # Acme may have its own "admin" user, as Demo does.
    r = await client.post("/api/v1/users", json={"email": "admin@acme.example.com", "username": "admin", "name": "Acme admin",
                                                 "password": "acme-admin-pass-1"}, headers=acme)
    assert r.status_code == 201, r.text
    # But an email is one account everywhere: a clear refusal, even for a user Acme cannot see.
    r = await client.post("/api/v1/users", json={"email": "admin@example.com", "username": "someone", "name": "Dup",
                                                 "password": "acme-admin-pass-2"}, headers=acme)
    assert r.status_code == 409
    r = await client.post("/api/v1/users", json={"email": "admin@acme.example.com", "username": "dup", "name": "Dup",
                                                 "password": "demo-admin-pass-3"}, headers=demo)
    assert r.status_code == 409
