import secrets
from datetime import date, timedelta

import pytest
from tests.userhelp import add_user

pytestmark = pytest.mark.asyncio(loop_scope="session")
TODAY = date.today()


async def _login(client, identifier="admin@example.com", password="admin12345"):
    r = await client.post("/api/v1/auth/login", json={"identifier": identifier, "password": password})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def test_bell_notifications_follow_access(client):
    h = await _login(client)
    a = (await client.post("/api/v1/assets", headers=h, json={"asset_type": "Laptop", "serial_number": "INB-1",
                                                               "warranty_end_date": (TODAY + timedelta(days=10)).isoformat()})).json()
    await client.post("/api/v1/borrows", headers=h, json={"item_name": "Projector", "borrower_name": "Guest", "borrowed_date": (TODAY - timedelta(days=9)).isoformat(),
                                                          "expected_return_date": (TODAY - timedelta(days=2)).isoformat()})
    pw = f"T{secrets.token_urlsafe(10)}9a!"
    u = (await add_user(client, headers=h, json={"email": "bell@bell-corp.com", "username": "bell", "name": "Bell", "password": pw})).json()
    await client.put(f"/api/v1/users/{u['id']}/access", headers=h, json={"records": "viewer"})
    from app.db.session import workspace_session
    from app.services.inbox import generate_for_all
    async with workspace_session() as db:
        first = await generate_for_all(db)
        await db.commit()
        again = await generate_for_all(db)
        await db.commit()
    assert first >= 2 and again == 0  # each thing is notified once
    mine = (await client.get("/api/v1/inbox", headers=h)).json()
    kinds = {i["kind"] for i in mine["items"]}
    assert {"warranty", "borrow"} <= kinds and mine["unread"] >= 2
    assert any(i["link"] == f"/assets/{a['id']}" for i in mine["items"])
    # A records-only user hears nothing about assets.
    bh = await _login(client, "bell@bell-corp.com", pw)
    theirs = (await client.get("/api/v1/inbox", headers=bh)).json()
    assert not any(i["kind"] in ("warranty", "borrow", "loaner") for i in theirs["items"])
    first_id = mine["items"][0]["id"]
    assert (await client.post("/api/v1/inbox/read", json={"ids": [first_id]}, headers=bh)).json()["marked"] == 0  # not theirs
    assert (await client.post("/api/v1/inbox/read", json={"ids": [first_id]}, headers=h)).json()["marked"] == 1
    assert (await client.post("/api/v1/inbox/read", json={}, headers=h)).json()["marked"] >= 1
    assert (await client.get("/api/v1/inbox", params={"unread_only": True}, headers=h)).json()["unread"] == 0
