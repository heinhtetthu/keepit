"""Lists and bulk jobs ask the database the same number of questions for 2 rows as for 12.

A page that reads one more row per item (an "N+1 query") passes every other test and only
gets slow with real data, so the number of statements is checked here.
"""
import pytest
from sqlalchemy import event

pytestmark = pytest.mark.asyncio(loop_scope="session")
API = "/api/v1"


async def _login(client):
    r = await client.post(f"{API}/auth/login", json={"identifier": "admin@example.com", "password": "admin12345"})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


class _Count:
    def __enter__(self):
        from app.db.session import engine
        self.engine, self.n = engine.sync_engine, 0
        event.listen(self.engine, "before_cursor_execute", self._one)
        return self

    def _one(self, conn, cursor, statement, params, context, many):
        self.n += 1

    def __exit__(self, *_):
        event.remove(self.engine, "before_cursor_execute", self._one)


async def _assets(client, h, prefix, n):
    out = []
    for i in range(n):
        r = await client.post(f"{API}/assets", headers=h, json={"asset_type": "Laptop", "serial_number": f"{prefix}-{i}"})
        assert r.status_code == 201, r.text
        out.append(r.json()["id"])
    return out


async def test_lists_and_bulk_jobs_do_not_query_per_row(client):
    h = await _login(client)
    person = (await client.post(f"{API}/employees", headers=h, json={"name": "Count Person"})).json()["id"]
    few, many = await _assets(client, h, "QC-FEW", 2), await _assets(client, h, "QC-MANY", 12)

    async def cost(method, url, **kw):
        with _Count() as c:
            r = await client.request(method, f"{API}{url}", headers=h, **kw)
        assert r.status_code < 300, r.text
        return c.n

    async def same(what, small, large):
        a, b = await cost(*small[:2], **small[2]), await cost(*large[:2], **large[2])
        # SQLAlchemy may split one insert or update into a few batches; twelve rows must not cost ten more statements.
        assert b <= a + 3, f"{what}: {a} statements for 2 rows, {b} for 12"

    def both(method, url, body):
        return (method, url, {"json": body(few)}), (method, url, {"json": body(many)})

    await same("bulk assign", *both("POST", "/assets/bulk-assign", lambda ids: {
        "items": [{"asset_id": i, "employee_id": person} for i in ids], "effective_date": "2026-01-05"}))
    await same("bulk update", *both("POST", "/assets/bulk-update", lambda ids: {"ids": ids, "location": "HQ"}))
    async def page(n):
        return await cost("GET", "/assets", params={"page_size": n, "repairs_max": 5, "assignments_min": 1})
    assert await page(2) == await page(14)
    await same("write off", *both("POST", "/assets/bulk-retire", lambda ids: {"ids": ids}))

    rt = (await client.post(f"{API}/record-types", headers=h, json={"name": "Counted Licences", "fields": [
        {"name": "Product", "field_type": "text"}, {"name": "Assignee", "field_type": "employee"}, {"name": "Email", "field_type": "email"}]})).json()
    assert (await client.put(f"{API}/record-types/{rt['id']}", headers=h, json={"track_ownership": True, "bulk_add": True})).status_code == 200
    product = next(f["id"] for f in rt["fields"] if f["name"] == "Product")

    def batch(n):
        return "POST", f"/records/by-type/{rt['id']}/bulk", {"json": {"values": [{"field_id": product, "value": "Suite"}],
                                                                      "rows": [{"holder": f"Seat {n}-{i}"} for i in range(n)]}}
    await same("bulk add", batch(2), batch(12))
    seats = [r["id"] for r in (await client.get(f"{API}/records/by-type/{rt['id']}", headers=h, params={"page_size": 50})).json()["items"]]
    assert len(seats) == 14

    def move(ids):
        return "POST", "/records/bulk/assignments", {"json": {"effective_date": "2027-01-05", "items": [{"record_id": i, "employee_id": person} for i in ids]}}
    await same("bulk seat change", move(seats[:2]), move(seats[2:]))
    await same("record list", ("GET", f"/records/by-type/{rt['id']}", {"params": {"page_size": 2}}),
               ("GET", f"/records/by-type/{rt['id']}", {"params": {"page_size": 50}}))
    await same("asset list", ("GET", "/assets", {"params": {"page_size": 2}}), ("GET", "/assets", {"params": {"page_size": 50}}))
    await same("trash", ("GET", "/trash", {"params": {"page_size": 2}}), ("GET", "/trash", {"params": {"page_size": 50}}))
    await same("audit log", ("GET", "/audit-logs", {"params": {"page_size": 5}}), ("GET", "/audit-logs", {"params": {"page_size": 50}}))
    await same("employees", ("GET", "/employees", {"params": {"page_size": 2}}), ("GET", "/employees", {"params": {"page_size": 50}}))

    before = await cost("GET", "/shared-accounts")
    for i in range(12):
        r = await client.post(f"{API}/shared-accounts", headers=h, json={"name": f"Shared {i}", "email": f"shared{i}@example.com", "responsible_ids": [person]})
        assert r.status_code == 201, r.text
    assert await cost("GET", "/shared-accounts") <= before + 3
