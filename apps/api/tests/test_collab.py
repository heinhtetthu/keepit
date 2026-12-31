"""Teams, comments with mentions, tasks: who may see, write and hear about them."""
import secrets
from datetime import date, timedelta

import pytest
from tests.userhelp import add_user

pytestmark = pytest.mark.asyncio(loop_scope="session")
API = "/api/v1"


async def _login(client, identifier="admin@example.com", password="admin12345"):
    r = await client.post(f"{API}/auth/login", json={"identifier": identifier, "password": password})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _person(client, h, name, access):
    pw = f"T{secrets.token_urlsafe(10)}9a!"
    email = f"{name.lower()}@collab-corp.com"
    u = (await add_user(client, headers=h, json={"email": email, "username": name.lower(), "name": name, "password": pw})).json()
    r = await client.put(f"{API}/users/{u['id']}/access", headers=h, json=access)
    assert r.status_code == 200, r.text
    return u["id"], await _login(client, email, pw)


async def _bell(client, h):
    return (await client.get(f"{API}/inbox", headers=h)).json()["items"]


async def _asset(client, h, serial="COL-1"):
    return (await client.post(f"{API}/assets", headers=h, json={"asset_type": "Laptop", "brand": "Dell", "serial_number": serial})).json()["id"]


async def test_comments_and_mentions(client):
    h = await _login(client)
    ann, ann_h = await _person(client, h, "Ann", {"assets": "viewer"})
    bob, bob_h = await _person(client, h, "Bob", {"records": "viewer"})
    aid = await _asset(client, h)

    people = (await client.get(f"{API}/people", headers=h, params={"entity_type": "asset", "entity_id": aid})).json()["people"]
    can = {p["name"]: p["can_open"] for p in people}
    assert can["Ann"] is True and can["Bob"] is False

    # Ann can open assets and is told; Bob cannot, so he is not (and the writer hears about it).
    r = await client.post(f"{API}/comments", headers=h, json={"entity_type": "asset", "entity_id": aid,
        "body": f"@[Somebody Else](user:{ann}) and @[Bob](user:{bob}): update the location. @[Ghost](user:999999)"})
    assert r.status_code == 201, r.text
    c = r.json()
    assert f"@[Ann](user:{ann})" in c["body"] and "Somebody" not in c["body"]  # the real name, whatever was sent
    assert "@Ghost" in c["body"] and "999999" not in c["body"]
    assert c["not_notified"] == ["Bob"]
    bell = await _bell(client, ann_h)
    assert [i["kind"] for i in bell] == ["mention"] and bell[0]["link"] == f"/assets/{aid}?tab=discussion"
    assert "@Ann" in bell[0]["body"] and "(user:" not in bell[0]["body"]
    assert await _bell(client, bob_h) == []

    # Bob can neither read nor write there.
    assert (await client.get(f"{API}/discussion/asset/{aid}", headers=bob_h)).status_code == 403
    assert (await client.post(f"{API}/comments", headers=bob_h, json={"entity_type": "asset", "entity_id": aid, "body": "hi"})).status_code == 403

    # A reply reaches the people already in the conversation.
    reply = (await client.post(f"{API}/comments", headers=ann_h, json={"entity_type": "asset", "entity_id": aid, "body": "Done"})).json()
    assert [i["kind"] for i in await _bell(client, h) if i["kind"] in ("comment", "mention")] == ["comment"]

    # Only the author edits; the author or an administrator deletes.
    assert (await client.patch(f"{API}/comments/{c['id']}", headers=ann_h, json={"body": "x"})).status_code == 403
    assert (await client.delete(f"{API}/comments/{c['id']}", headers=ann_h)).status_code == 403
    edited = await client.patch(f"{API}/comments/{c['id']}", headers=h, json={"body": f"Again @[Ann](user:{ann})"})
    assert edited.status_code == 200 and edited.json()["edited_at"]
    assert len([i for i in await _bell(client, ann_h) if i["kind"] == "mention"]) == 1  # already told
    assert (await client.delete(f"{API}/comments/{reply['id']}", headers=h)).status_code == 204
    d = (await client.get(f"{API}/discussion/asset/{aid}", headers=ann_h)).json()
    assert [x["id"] for x in d["comments"]] == [c["id"]] and "Dell" in d["label"]
    assert (await client.post(f"{API}/comments", headers=h, json={"entity_type": "asset", "entity_id": aid, "body": "   "})).status_code == 400
    assert (await client.get(f"{API}/discussion/asset/999999", headers=h)).status_code == 404



async def test_replies_stay_in_their_thread(client):
    h = await _login(client)
    ann, ann_h = await _person(client, h, "Ann", {"assets": "viewer"})
    _, bob_h = await _person(client, h, "Bob", {"assets": "viewer"})
    aid, other = await _asset(client, h, "REP-1"), await _asset(client, h, "REP-2")

    async def say(who, body, parent=None, on=aid):
        return await client.post(f"{API}/comments", headers=who, json={"entity_type": "asset", "entity_id": on, "body": body, "parent_id": parent})

    async def thread():
        return (await client.get(f"{API}/discussion/asset/{aid}", headers=h)).json()["comments"]

    async def titles(who):
        return [i["title"].split(" on ")[0] for i in await _bell(client, who) if i["kind"] == "comment"]

    root = (await say(ann_h, "Who has the charger?")).json()
    assert root["parent_id"] is None
    first = (await say(bob_h, "I do", root["id"])).json()
    assert first["parent_id"] == root["id"]
    assert await titles(ann_h) == ["Bob replied to your comment"]
    # A reply to a reply joins the same thread, and both people it answers are told so.
    second = (await say(h, "Please return it", first["id"])).json()
    assert second["parent_id"] == root["id"]
    assert (await titles(bob_h))[0].endswith("replied to your comment") and (await titles(ann_h))[0].endswith("replied to your comment")

    # Only to a comment on the same item that is still there.
    assert (await say(h, "x", root["id"], on=other)).status_code == 404
    assert (await say(h, "x", 999999)).status_code == 404

    # Deleting a comment keeps what others replied: its text goes, its place stays.
    assert (await client.delete(f"{API}/comments/{root['id']}", headers=ann_h)).status_code == 204
    left = await thread()
    assert [(c["id"], c["removed"]) for c in left] == [(root["id"], True), (first["id"], False), (second["id"], False)]
    assert left[0]["body"] == "" and not left[0]["can_edit"] and not left[0]["can_delete"]
    assert (await say(h, "x", root["id"])).status_code == 404
    assert (await client.patch(f"{API}/comments/{root['id']}", headers=ann_h, json={"body": "back"})).status_code == 404
    assert (await say(bob_h, "Returned", first["id"])).json()["parent_id"] == root["id"]
    # With the last reply gone, nothing is left of the thread.
    for c in (await thread())[1:]:
        assert (await client.delete(f"{API}/comments/{c['id']}", headers=h)).status_code == 204
    assert await thread() == []


async def test_inbox_lists_mentions_of_me_and_my_teams(client):
    h = await _login(client)
    ann, ann_h = await _person(client, h, "Ann", {"assets": "viewer"})
    bob, bob_h = await _person(client, h, "Bob", {"assets": "viewer"})
    eve, eve_h = await _person(client, h, "Eve", {"records": "viewer"})
    team = (await client.post(f"{API}/teams", headers=h, json={"name": "Field", "member_ids": [ann, eve]})).json()["id"]
    aid = await _asset(client, h, "INB-1")

    async def say(body, who=h):
        r = await client.post(f"{API}/comments", headers=who, json={"entity_type": "asset", "entity_id": aid, "body": body})
        assert r.status_code == 201, r.text
        return r.json()["id"]

    async def inbox(who, **params):
        return (await client.get(f"{API}/mentions", headers=who, params=params)).json()

    async def unread(who):
        return (await client.get(f"{API}/tasks/counts", headers=who)).json()["mentions"]

    mine, ours = await say(f"@[Ann](user:{ann}) check this"), await say(f"@[Field](team:{team}) please look")
    await say("Nobody in particular")
    await say(f"@[Field](team:{team}) I am on it", ann_h)  # your own message is not in your inbox
    got = await inbox(ann_h)
    assert [(i["id"], i["to_me"], i["unread"]) for i in got["items"]] == [(ours, False, True), (mine, True, True)]
    assert got["items"][0]["link"] == f"/assets/{aid}?tab=discussion" and "INB-1" in got["items"][0]["entity_label"]
    assert await unread(ann_h) == 2
    assert (await inbox(bob_h))["total"] == 0
    assert (await inbox(eve_h))["total"] == 0 and await unread(eve_h) == 0  # on the team, but cannot open assets

    # Read in the inbox is read under the bell, and the other way round.
    assert (await client.post(f"{API}/mentions/read", headers=ann_h, json={"ids": [mine]})).status_code == 204
    assert [i["id"] for i in (await inbox(ann_h, unread=True))["items"]] == [ours]
    assert sum(not i["read"] for i in await _bell(client, ann_h) if i["kind"] == "mention") == 1
    await client.post(f"{API}/inbox/read", headers=ann_h, json={})
    assert await unread(ann_h) == 0 and (await inbox(ann_h))["total"] == 2

    # Joining a team shows what it was told before; a removed comment leaves the list.
    await client.put(f"{API}/teams/{team}", headers=h, json={"name": "Field", "member_ids": [ann, bob, eve]})
    assert (await inbox(bob_h))["total"] == 2
    assert (await client.delete(f"{API}/comments/{ours}", headers=h)).status_code == 204
    assert [i["id"] for i in (await inbox(ann_h))["items"]] == [mine]
    assert (await inbox(ann_h, q="check"))["total"] == 1 and (await inbox(ann_h, q="zzz"))["total"] == 0


async def test_record_comments_follow_type_access(client):
    h = await _login(client)
    rt = (await client.post(f"{API}/record-types", headers=h, json={"name": "Domains C", "fields": [{"name": "Note", "field_type": "text"}]})).json()
    rec = (await client.post(f"{API}/records/by-type/{rt['id']}", headers=h, json={"name": "a.example", "values": []})).json()
    ann, ann_h = await _person(client, h, "Ann", {"records": "editor"})
    body = {"entity_type": "record", "entity_id": rec["id"], "body": f"@[Ann](user:{ann}) look"}
    assert (await client.post(f"{API}/comments", headers=h, json=body)).json()["not_notified"] == ["Ann"]
    t = {"title": "Renew it", "entity_type": "record", "entity_id": rec["id"], "assignee_user_id": ann}
    r = await client.post(f"{API}/tasks", headers=h, json=t)
    assert r.status_code == 400 and "cannot open" in r.text
    assert (await client.get(f"{API}/discussion/record/{rec['id']}", headers=ann_h)).status_code in (403, 404)

    g = await client.put(f"{API}/users/{ann}/access", headers=h, json={"records": "viewer", "grants": [{"record_type_id": rt["id"], "access": "view"}]})
    assert g.status_code == 200, g.text
    ann_h = await _login_again(client, h, ann, "ann@collab-corp.com")
    task = await client.post(f"{API}/tasks", headers=h, json=t)
    assert task.status_code == 201, task.text
    assert task.json()["link"] == f"/records/{rt['slug']}/{rec['id']}?tab=discussion"
    assert [i["id"] for i in (await client.get(f"{API}/tasks", headers=ann_h)).json()["items"]] == [task.json()["id"]]

    # Access taken away: the task (and the record's name) disappears for them.
    await client.put(f"{API}/users/{ann}/access", headers=h, json={"records": "viewer", "grants": []})
    ann_h = await _login_again(client, h, ann, "ann@collab-corp.com")
    assert (await client.get(f"{API}/tasks", headers=ann_h)).json()["total"] == 0
    assert (await client.patch(f"{API}/tasks/{task.json()['id']}", headers=ann_h, json={"status": "done"})).status_code == 404


async def _login_again(client, h, user_id, email):
    """Access changes sign people out; sign in again with a fresh password."""
    import os
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import create_async_engine
    from app.core.security import hash_password
    pw = f"T{secrets.token_urlsafe(10)}9a!"
    engine = create_async_engine(os.environ["RECORDS_TEST_DB"])
    async with engine.begin() as conn:
        await conn.execute(text("UPDATE users SET hashed_password = :h WHERE id = :i"), {"h": hash_password(pw), "i": user_id})
    await engine.dispose()
    return await _login(client, email, pw)


async def test_teams_and_tasks(client):
    h = await _login(client)
    ann, ann_h = await _person(client, h, "Ann", {"assets": "editor"})
    bob, bob_h = await _person(client, h, "Bob", {"assets": "viewer"})
    eve, eve_h = await _person(client, h, "Eve", {"assets": "viewer"})
    assert (await client.post(f"{API}/teams", headers=ann_h, json={"name": "IT"})).status_code == 403
    team = (await client.post(f"{API}/teams", headers=h, json={"name": "IT", "member_ids": [ann, bob]})).json()
    assert [m["name"] for m in team["members"]] == ["Ann", "Bob"]
    assert (await client.post(f"{API}/teams", headers=h, json={"name": "it"})).status_code == 409
    assert (await client.post(f"{API}/teams", headers=h, json={"name": "X", "member_ids": [999999]})).status_code == 400
    aid = await _asset(client, h)

    t = (await client.post(f"{API}/tasks", headers=h, json={
        "title": "Add the invoice", "action": "add", "entity_type": "asset", "entity_id": aid, "assignee_team_id": team["id"],
        "due_date": (date.today() - timedelta(days=1)).isoformat()})).json()
    assert t["assignee_name"] == "IT" and t["can_edit"] and not t["mine"]
    for who in (ann_h, bob_h):
        assert [i["kind"] for i in await _bell(client, who)] == ["task"]
        counts = (await client.get(f"{API}/tasks/counts", headers=who)).json()
        assert counts["mine"] == 1 and counts["overdue"] == 1
    assert await _bell(client, eve_h) == [] and (await client.get(f"{API}/tasks", headers=eve_h)).json()["total"] == 0
    assert (await client.get(f"{API}/tasks", headers=eve_h, params={"scope": "all"})).json()["total"] == 1  # it is on an asset she can open

    # Team members move it along but cannot rewrite it; others cannot touch it.
    assert (await client.patch(f"{API}/tasks/{t['id']}", headers=eve_h, json={"status": "done"})).status_code == 403
    assert (await client.patch(f"{API}/tasks/{t['id']}", headers=bob_h, json={"title": "Nope"})).status_code == 403
    assert (await client.delete(f"{API}/teams/{team['id']}", headers=h)).status_code == 409
    done = (await client.patch(f"{API}/tasks/{t['id']}", headers=bob_h, json={"status": "done"})).json()
    assert done["status"] == "done" and done["completed_by_name"] == "Bob"
    assert any(i["kind"] == "task_done" for i in await _bell(client, h))
    assert (await client.get(f"{API}/tasks", headers=h, params={"scope": "created", "status": "done"})).json()["total"] == 1

    # Reopened and handed to one person.
    r = (await client.patch(f"{API}/tasks/{t['id']}", headers=h, json={"status": "open", "assignee_user_id": ann, "assignee_team_id": None})).json()
    assert r["assignee_name"] == "Ann" and r["completed_at"] is None
    assert (await client.get(f"{API}/tasks", headers=bob_h)).json()["total"] == 0
    assert (await client.delete(f"{API}/teams/{team['id']}", headers=h)).status_code == 204

    # The worker reminds the person once when it is late.
    from app.db.session import workspace_session
    from app.services.inbox import generate_for_all
    for _ in range(2):
        async with workspace_session() as db:
            await generate_for_all(db)
            await db.commit()
    assert len([i for i in await _bell(client, ann_h) if i["title"].startswith("Task overdue")]) == 1

    # A task about nothing in particular is only for the people in it.
    g = (await client.post(f"{API}/tasks", headers=ann_h, json={"title": "Tidy the store room", "action": "other", "assignee_user_id": bob})).json()
    assert g["link"] is None
    assert (await client.get(f"{API}/tasks", headers=bob_h)).json()["total"] == 1
    assert (await client.get(f"{API}/tasks", headers=eve_h, params={"scope": "all", "q": "store"})).json()["total"] == 0
    assert (await client.delete(f"{API}/tasks/{g['id']}", headers=bob_h)).status_code == 403
    assert (await client.delete(f"{API}/tasks/{g['id']}", headers=ann_h)).status_code == 204


async def test_deleted_employee_keeps_tasks_not_comments(client):
    h = await _login(client)
    e = (await client.post(f"{API}/employees", headers=h, json={"name": "Leaver"})).json()["id"]
    await client.post(f"{API}/comments", headers=h, json={"entity_type": "employee", "entity_id": e, "body": "Leaving soon"})
    await client.post(f"{API}/tasks", headers=h, json={"title": "Collect badge", "entity_type": "employee", "entity_id": e})
    assert (await client.delete(f"{API}/employees/{e}", headers=h)).status_code == 204
    t = (await client.get(f"{API}/tasks", headers=h, params={"scope": "created"})).json()["items"][0]
    assert t["entity_label"] == "Leaver" and t["entity_type"] is None and t["link"] is None


async def test_bulk_records(client):
    h = await _login(client)
    rt = (await client.post(f"{API}/record-types", headers=h, json={"name": "M365", "fields": [
        {"name": "Product Name", "field_type": "text", "required": True}, {"name": "Assigned To", "field_type": "employee"},
        {"name": "Email Address", "field_type": "email"}, {"name": "Business Unit", "field_type": "text"},
        {"name": "Cost", "field_type": "currency"}]})).json()
    f = {x["name"]: x["id"] for x in rt["fields"]}
    off = await client.post(f"{API}/records/by-type/{rt['id']}/bulk", headers=h, json={"rows": [{}]})
    assert off.status_code == 409 and "Bulk add is off" in off.text
    on = await client.put(f"{API}/record-types/{rt['id']}", headers=h, json={"track_ownership": True, "bulk_add": True})
    assert on.status_code == 200 and on.json()["bulk_add"] is True
    emp = {}
    for n in ("Alice", "Bo"):
        emp[n] = (await client.post(f"{API}/employees", headers=h, json={"name": n, "email": f"{n.lower()}@example.com", "business_units": [f"{n} Unit"]})).json()["id"]
    url = f"{API}/records/by-type/{rt['id']}/bulk"
    shared = [{"field_id": f["Product Name"], "value": "E3"}, {"field_id": f["Cost"], "value": 10}, {"field_id": f["Business Unit"], "value": "HQ"}]
    r = await client.post(url, headers=h, json={"values": shared, "rows": [
        {"employee_id": emp["Alice"]}, {"employee_id": emp["Bo"], "values": [{"field_id": f["Cost"], "value": 25}]},
        {"holder": "Contractor"}, {}, {}, {"employee_id": emp["Alice"]}]})
    assert r.status_code == 201, r.text
    assert [i["name"] for i in r.json()["items"]] == ["E3 - Alice", "E3 - Bo", "E3 - Contractor", "E3 - Unassigned", "E3 - Unassigned #2", "E3 - Alice #2"]

    async def vals(i):
        d = (await client.get(f"{API}/records/{r.json()['items'][i]['id']}", headers=h)).json()
        return {v["field_name"]: v["value"] for v in d["values"]}
    assert await vals(1) == {"Product Name": "E3", "Assigned To": "Bo", "Email Address": "bo@example.com", "Business Unit": "Bo Unit", "Cost": 25}
    unassigned = await vals(3)
    assert not unassigned.get("Assigned To") and unassigned["Business Unit"] == "HQ"
    hist = (await client.get(f"{API}/records/{r.json()['items'][0]['id']}/assignments", headers=h)).json()
    assert len(hist) == 1 and hist[0]["employee_id"] == emp["Alice"]
    assert len((await client.get(f"{API}/employees/{emp['Alice']}/holdings", headers=h)).json()) == 2

    # All or nothing, and the message names the row.
    before = (await client.get(f"{API}/records/by-type/{rt['id']}", headers=h)).json()["total"]
    bad = await client.post(url, headers=h, json={"values": shared, "rows": [{}, {"values": [{"field_id": f["Cost"], "value": "abc"}]}]})
    assert bad.status_code == 400 and "Row 2" in bad.text
    dup = await client.post(url, headers=h, json={"values": shared, "rows": [{"name": "New"}, {"name": "e3 - alice"}]})
    assert dup.status_code == 409 and "Row 2" in dup.text
    assert (await client.get(f"{API}/records/by-type/{rt['id']}", headers=h)).json()["total"] == before
    assert (await client.post(url, headers=h, json={"values": shared, "rows": []})).status_code == 422


async def test_bulk_add_needs_a_holder_field(client):
    h = await _login(client)
    rt = (await client.post(f"{API}/record-types", headers=h, json={"name": "Certs", "fields": [{"name": "Note", "field_type": "text"}]})).json()
    assert rt["bulk_add"] is False
    r = await client.put(f"{API}/record-types/{rt['id']}", headers=h, json={"bulk_add": True})
    assert r.status_code == 409 and "Employee field" in r.text
    assert (await client.post(f"{API}/records/by-type/{rt['id']}/bulk", headers=h, json={"base_name": "TLS", "rows": [{}]})).status_code == 409
