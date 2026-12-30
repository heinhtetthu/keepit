"""One Trash for every kind, documents linked to several items, and who sees what."""
import json

import pytest

from tests.userhelp import add_user

pytestmark = pytest.mark.asyncio(loop_scope="session")
API = "/api/v1"


async def _login(client, email="admin@example.com", password="admin12345"):
    r = await client.post(f"{API}/auth/login", json={"identifier": email, "password": password})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _upload(client, h, name, links):
    r = await client.post(f"{API}/documents", headers=h, files={"file": (f"{name}.txt", b"total 100", "text/plain")},
                          data={"title": name, "category": "Invoice", "links": json.dumps(links)})
    assert r.status_code == 201, r.text
    return r.json()


async def test_document_links_and_trash(client):
    h = await _login(client)
    assets = [(await client.post(f"{API}/assets", headers=h, json={"asset_type": "Laptop", "brand": "Dell", "model": f"T{i}", "serial_number": f"TR-{i}"})).json() for i in range(3)]
    people = [(await client.post(f"{API}/employees", headers=h, json={"name": f"Trash Person {i}"})).json() for i in range(2)]
    links = [{"entity_type": "asset", "entity_id": a["id"]} for a in assets[:2]] + [{"entity_type": "employee", "entity_id": people[0]["id"]}]
    doc = await _upload(client, h, "Bulk repair invoice", links)
    assert [x["label"] for x in doc["links"]] == [assets[0]["display_name"], assets[1]["display_name"], "Trash Person 0"]
    for kind, i in (("asset", assets[1]["id"]), ("employee", people[0]["id"])):
        page = (await client.get(f"{API}/documents", headers=h, params={"entity_type": kind, "entity_id": i})).json()
        assert [d["id"] for d in page["items"]] == [doc["id"]] and page["items"][0]["links"][0]["label"]

    # The whole set is replaced in one save; leaving links out keeps them.
    r = await client.patch(f"{API}/documents/{doc['id']}", headers=h, json={"links": [links[0], {"entity_type": "asset", "entity_id": assets[2]["id"]}, {"entity_type": "employee", "entity_id": people[1]["id"]}]})
    assert r.status_code == 200, r.text
    assert {(x["entity_type"], x["entity_id"]) for x in r.json()["links"]} == {("asset", assets[0]["id"]), ("asset", assets[2]["id"]), ("employee", people[1]["id"])}
    assert len((await client.patch(f"{API}/documents/{doc['id']}", headers=h, json={"title": "Renamed"})).json()["links"]) == 3
    assert (await client.patch(f"{API}/documents/{doc['id']}", headers=h, json={"links": [{"entity_type": "asset", "entity_id": 999999}]})).status_code == 404

    # Deleted documents, assets and borrows are all in Trash, newest first, and come back from it.
    borrow = (await client.post(f"{API}/borrows", headers=h, json={"item_name": "HDMI cable", "borrower_name": "Guest", "borrowed_date": "2026-01-05"})).json()
    assert (await client.delete(f"{API}/assets/{assets[1]['id']}", headers=h)).status_code == 204
    assert (await client.delete(f"{API}/borrows/{borrow['id']}", headers=h)).status_code == 204
    assert (await client.delete(f"{API}/documents/{doc['id']}", headers=h)).status_code == 204
    trash = (await client.get(f"{API}/trash", headers=h)).json()
    assert [(i["kind"], i["name"]) for i in trash["items"][:3]] == [("document", "Renamed"), ("borrow", "HDMI cable → Guest"), ("asset", assets[1]["display_name"])]
    assert trash["items"][0]["purge_eligible_at"] is None
    assert (await client.post(f"{API}/documents/{doc['id']}/restore", headers=h)).status_code == 200
    assert (await client.post(f"{API}/borrows/{borrow['id']}/restore", headers=h)).status_code == 200
    assert (await client.post(f"{API}/assets/{assets[1]['id']}/restore", headers=h)).status_code == 200
    after = (await client.get(f"{API}/trash", headers=h)).json()
    assert after["total"] == trash["total"] - 3 and not any(i["kind"] == "document" and i["id"] == doc["id"] for i in after["items"])




async def test_trash_shows_only_what_you_may_open(client):
    h = await _login(client)
    asset = (await client.post(f"{API}/assets", headers=h, json={"asset_type": "Laptop", "serial_number": "TR-SEE"})).json()
    rt = (await client.post(f"{API}/record-types", headers=h, json={"name": "Trash Domains", "fields": [{"name": "Host", "field_type": "text"}]})).json()
    record = (await client.post(f"{API}/records/by-type/{rt['id']}", headers=h, json={"name": "secret.example.com", "status": "active", "values": []})).json()
    assert (await client.delete(f"{API}/assets/{asset['id']}", headers=h)).status_code == 204
    assert (await client.delete(f"{API}/records/{record['id']}", headers=h)).status_code in (200, 204)
    u = (await add_user(client, json={"email": "bin@corp.com", "username": "bin", "name": "Bin", "password": "viewer-pass-123456"}, headers=h)).json()

    async def seen(body):
        assert (await client.put(f"{API}/users/{u['id']}/access", json=body, headers=h)).status_code == 200
        r = await client.get(f"{API}/trash", headers=await _login(client, "bin@corp.com", "viewer-pass-123456"))
        return {(i["kind"], i["id"]) for i in r.json()["items"]}

    assert ("asset", asset["id"]) in await seen({"assets": "viewer", "records": "viewer"})
    assert ("record", record["id"]) not in await seen({"assets": "viewer", "records": "viewer"})  # the type is hidden
    assert ("record", record["id"]) in await seen({"assets": "none", "records": "viewer", "grants": [{"record_type_id": rt["id"], "access": "view"}]})
    assert not any(kind == "asset" for kind, _ in await seen({"assets": "none", "records": "viewer"}))
