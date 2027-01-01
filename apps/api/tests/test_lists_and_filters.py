"""Layered locations and regions, why assets were written off, and filters on how long a history is."""
from datetime import date, timedelta

import pytest

pytestmark = pytest.mark.asyncio(loop_scope="session")
API = "/api/v1"
TODAY = date.today()


async def _login(client):
    r = await client.post(f"{API}/auth/login", json={"identifier": "admin@example.com", "password": "admin12345"})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _ok(client, h, method, url, status=(200, 201, 204), **kw):
    r = await client.request(method, f"{API}{url}", headers=h, **kw)
    assert r.status_code in status, f"{method} {url}: {r.status_code} {r.text}"
    return r.json() if r.content else None


async def _asset(client, h, serial, **kw):
    return await _ok(client, h, "POST", "/assets", json={"asset_type": "Laptop", "serial_number": serial, **kw})


async def _found(client, h, **params):
    return {a["serial_number"] for a in (await _ok(client, h, "GET", "/assets", params={"page_size": 200, **params}))["items"]}


async def _paths(client, h, kind):
    return [i["path"] for i in (await _ok(client, h, "GET", "/reference"))[kind]]


async def test_locations_have_layers(client):
    h = await _login(client)
    hq = await _ok(client, h, "POST", "/reference/location", json={"name": "HQ (Yangon)"})
    assert hq["path"] == "HQ (Yangon)" and hq["parent_id"] is None
    cabinet = await _ok(client, h, "POST", "/reference/location", json={"name": "IT Cabinet", "parent_id": hq["id"]})
    assert cabinet["path"] == "HQ (Yangon) > IT Cabinet"
    # Pasting a path adds the layers that are missing, once.
    added = await _ok(client, h, "POST", "/reference/location/bulk", json={"names": [
        "Base_1 > Filing Cabinet > First drawer", "Base_1 > Filing Cabinet > Second drawer", "base_1 > filing cabinet > first drawer"]})
    assert added["added"] == 2
    paths = await _paths(client, h, "location")
    i = paths.index("Base_1")
    assert paths[i:i + 4] == ["Base_1", "Base_1 > Filing Cabinet", "Base_1 > Filing Cabinet > First drawer", "Base_1 > Filing Cabinet > Second drawer"]
    # The same name is fine in two places, not twice in one.
    await _ok(client, h, "POST", "/reference/location", json={"name": "Filing Cabinet", "parent_id": hq["id"]})
    await _ok(client, h, "POST", "/reference/location", status=(409,), json={"name": "it cabinet", "parent_id": hq["id"]})
    # Flat lists keep ">" as text and refuse layers.
    brand = await _ok(client, h, "POST", "/reference/brand", json={"name": "A > B"})
    assert brand["path"] == brand["name"] == "A > B"
    await _ok(client, h, "POST", "/reference/brand", status=(400,), json={"name": "Inner", "parent_id": brand["id"]})
    await _ok(client, h, "POST", "/reference/location", status=(400,), json={"name": " > ".join("abcdefghijkl")})


async def test_a_location_filter_finds_what_is_inside_and_renames_follow(client):
    h = await _login(client)
    await _ok(client, h, "POST", "/reference/location/bulk", json={"names": [
        "Base_1 > Filing Cabinet > First drawer", "HQ (Yangon) > IT Cabinet", "HQ (Yangon) > Filing Cabinet"]})
    await _asset(client, h, "LOC-TOP", location="Base_1")
    await _asset(client, h, "LOC-DRAWER", location="Base_1 > Filing Cabinet > First drawer")
    await _asset(client, h, "LOC-OTHER", location="BaseX1 > Filing Cabinet")  # "_" is not a wildcard
    gone = await _asset(client, h, "LOC-TRASH", location="Base_1 > Filing Cabinet")
    await _ok(client, h, "DELETE", f"/assets/{gone['id']}")
    assert await _found(client, h, location="Base_1") == {"LOC-TOP", "LOC-DRAWER"}
    assert await _found(client, h, location="Base_1 > Filing Cabinet") == {"LOC-DRAWER"}

    items = {i["path"]: i for i in (await _ok(client, h, "GET", "/reference"))["location"]}
    used = await _ok(client, h, "GET", "/reference/location/usage")
    assert used["base_1"] == {"assets": 1} and used["base_1 > filing cabinet"] == {"assets": 1} and "hq (yangon)" not in used
    await _ok(client, h, "PUT", f"/reference/location/{items['Base_1']['id']}", json={"name": "Mandalay"})
    assert await _found(client, h, location="Mandalay") == {"LOC-TOP", "LOC-DRAWER"}
    back = await _ok(client, h, "POST", f"/assets/{gone['id']}/restore")
    assert back["location"] == "Mandalay > Filing Cabinet"
    await _ok(client, h, "PUT", f"/reference/location/{items['Base_1']['id']}", status=(400,), json={"name": "A > B"})

    # Moving takes everything inside along; a place cannot go inside itself.
    cabinet = items["Base_1 > Filing Cabinet"]["id"]
    await _ok(client, h, "POST", "/reference/location/move", status=(400,), json={"ids": [items["Base_1"]["id"]], "parent_id": cabinet})
    await _ok(client, h, "POST", "/reference/location/move", status=(409,), json={"ids": [cabinet], "parent_id": items["HQ (Yangon)"]["id"]})
    assert (await _ok(client, h, "POST", "/reference/location/move", json={"ids": [cabinet], "parent_id": None}))["moved"] == 1
    assert await _found(client, h, location="Filing Cabinet") == {"LOC-DRAWER", "LOC-TRASH"}

    # Deleting a place deletes what is inside, unless something is still kept there.
    await _ok(client, h, "DELETE", f"/reference/location/{cabinet}", status=(409,))
    await _ok(client, h, "DELETE", f"/reference/location/{items['HQ (Yangon)']['id']}")
    assert not [p for p in await _paths(client, h, "location") if p.startswith("HQ (Yangon)")]


async def test_places_are_dragged_to_a_position(client):
    h = await _login(client)
    await _ok(client, h, "POST", "/reference/location/bulk", json={"names": ["DragA > One", "DragA > Two", "DragA > Three", "DragB", "DragC"]})
    items = {i["path"]: i["id"] for i in (await _ok(client, h, "GET", "/reference"))["location"]}
    await _asset(client, h, "DRAG-1", location="DragA > Two")

    async def move(ids, parent, status=(200,), **kw):
        return await _ok(client, h, "POST", "/reference/location/move", status=status, json={"ids": [items[i] for i in ids], "parent_id": parent and items[parent], **kw})

    async def order():
        return [p for p in await _paths(client, h, "location") if p.startswith("Drag") or p == "Two"]

    assert (await move(["DragA > Three"], "DragA", before_id=items["DragA > One"]))["moved"] == 0
    assert await order() == ["DragA", "DragA > Three", "DragA > One", "DragA > Two", "DragB", "DragC"]
    await move(["DragA > Two"], None, before_id=items["DragB"])  # out of it, right below
    assert await order() == ["DragA", "DragA > Three", "DragA > One", "Two", "DragB", "DragC"]
    assert await _found(client, h, location="Two") == {"DRAG-1"}
    await move(["DragA"], None, before_id=None)
    assert await order() == ["Two", "DragB", "DragC", "DragA", "DragA > Three", "DragA > One"]
    await move(["DragC", "DragA > Three"], "DragB", before_id=None)  # several at once, in the order of the list
    assert await order() == ["Two", "DragB", "DragB > DragC", "DragB > Three", "DragA", "DragA > One"]
    await move(["DragA"], "DragB", status=(400,), before_id=items["Two"] if "Two" in items else items["DragA > Two"])  # not in DragB
    await move(["DragA"], None, status=(400,), before_id=items["DragA"])


async def test_a_place_is_duplicated_with_what_is_inside(client):
    h = await _login(client)
    await _ok(client, h, "POST", "/reference/location/bulk", json={"names": ["Dup > Cabinet > Drawer 1", "Dup > Cabinet > Drawer 3", "Dup > Shelf"]})
    items = {i["path"]: i["id"] for i in (await _ok(client, h, "GET", "/reference"))["location"]}
    await _asset(client, h, "DUP-1", location="Dup > Cabinet > Drawer 1")

    async def copy(path, status=(201,)):
        return await _ok(client, h, "POST", "/reference/location/duplicate", status=status, json={"id": items[path]})

    assert (await copy("Dup > Cabinet > Drawer 1"))["name"] == "Drawer 2"
    assert (await copy("Dup > Cabinet > Drawer 1"))["name"] == "Drawer 4"
    assert (await copy("Dup > Cabinet"))["path"] == "Dup > Cabinet 2"
    inside = [f"Drawer {n}" for n in (1, 4, 2, 3)]
    assert [p for p in await _paths(client, h, "location") if p.startswith("Dup")] == [
        "Dup", "Dup > Cabinet", *[f"Dup > Cabinet > {d}" for d in inside], "Dup > Cabinet 2", *[f"Dup > Cabinet 2 > {d}" for d in inside], "Dup > Shelf"]
    assert await _found(client, h, location="Dup > Cabinet 2") == set()  # the assets stay where they are
    assert await _found(client, h, location="Dup > Cabinet") == {"DUP-1"}
    await _ok(client, h, "POST", "/reference/location/duplicate", status=(404,), json={"id": 999999})
    brand = await _ok(client, h, "POST", "/reference/brand", json={"name": "Dup brand"})
    await _ok(client, h, "POST", "/reference/brand/duplicate", status=(400,), json={"id": brand["id"]})


async def test_employee_regions_follow_their_list(client):
    h = await _login(client)
    await _ok(client, h, "POST", "/reference/region/bulk", json={"names": ["India > Kolkata", "India > Delhi", "Myanmar"]})
    emp = await _ok(client, h, "POST", "/employees", json={"name": "Region Person", "regions": ["Myanmar", "India > Kolkata"]})
    items = {i["path"]: i for i in (await _ok(client, h, "GET", "/reference"))["region"]}
    await _ok(client, h, "PUT", f"/reference/region/{items['India']['id']}", json={"name": "Bharat"})
    assert (await _ok(client, h, "GET", f"/employees/{emp['id']}"))["employee"]["regions"] == ["Myanmar", "Bharat > Kolkata"]
    await _ok(client, h, "POST", "/reference/region/move", json={"ids": [items["India > Kolkata"]["id"]], "parent_id": items["Myanmar"]["id"]})
    assert (await _ok(client, h, "GET", f"/employees/{emp['id']}"))["employee"]["regions"] == ["Myanmar", "Myanmar > Kolkata"]
    assert (await _ok(client, h, "GET", "/reference/region/usage")) == {"myanmar": {"employees": 1}, "myanmar > kolkata": {"employees": 1}}


async def test_write_off_says_why(client):
    h = await _login(client)
    assert "Given away" in await _paths(client, h, "write_off_reason")
    a, b, c = [await _asset(client, h, f"WO-{i}") for i in range(3)]
    off = await _ok(client, h, "POST", f"/assets/{a['id']}/retire", json={"write_off_reason": "Lost", "write_off_note": "Left in a taxi", "written_off_on": "2026-01-05"})
    assert (off["condition_status"], off["write_off_reason"], off["write_off_note"], off["written_off_on"]) == ("Written-Off", "Lost", "Left in a taxi", "2026-01-05")
    await _ok(client, h, "POST", "/assets/bulk-retire", json={"ids": [b["id"]], "write_off_reason": "Given away"})
    plain = await _ok(client, h, "POST", f"/assets/{c['id']}/retire")  # older clients send nothing
    assert plain["write_off_reason"] is None and plain["written_off_on"]
    await _ok(client, h, "PATCH", f"/assets/{c['id']}", status=(400,), json={"written_off_on": (TODAY + timedelta(days=5)).isoformat()})
    assert await _found(client, h, write_off_reason="Lost,Given away") == {"WO-0", "WO-1"}
    assert await _found(client, h, write_off_reason="none", q="WO-") == {"WO-2"}
    # A reason in use can't be deleted; an asset back in use has none.
    lost = next(i for i in (await _ok(client, h, "GET", "/reference"))["write_off_reason"] if i["name"] == "Lost")
    await _ok(client, h, "DELETE", f"/reference/write_off_reason/{lost['id']}", status=(409,))
    back = await _ok(client, h, "PATCH", f"/assets/{a['id']}", json={"condition_status": "Operational"})
    assert (back["write_off_reason"], back["write_off_note"], back["written_off_on"]) == (None, None, None)
    # A reason alone never writes an asset off.
    kept = await _ok(client, h, "PATCH", f"/assets/{a['id']}", json={"write_off_reason": "Broken"})
    assert kept["condition_status"] == "Operational" and kept["write_off_reason"] is None


async def test_filters_on_history(client):
    h = await _login(client)
    p1 = await _ok(client, h, "POST", "/employees", json={"name": "History One"})
    p2 = await _ok(client, h, "POST", "/employees", json={"name": "History Two"})
    busy, calm = await _asset(client, h, "HIS-BUSY"), await _asset(client, h, "HIS-CALM")
    for day, who in (("2026-01-01", p1), ("2026-02-01", p2), ("2026-03-01", p1)):
        await _ok(client, h, "POST", f"/assets/{busy['id']}/assign", json={"employee_id": who["id"], "effective_date": day})
    await _ok(client, h, "POST", f"/assets/{calm['id']}/assign", json={"employee_id": p1["id"], "effective_date": "2026-01-01"})
    for day in ("2026-01-10", "2026-02-10"):
        await _ok(client, h, "POST", f"/assets/{busy['id']}/repairs", json={"repair_date": day, "issue": "Screen", "status": "Complete"})
    await _ok(client, h, "POST", f"/assets/{calm['id']}/maintenance", json={"maintenance_date": "2026-01-10"})

    async def found(**p):
        return await _found(client, h, q="HIS-", **p)
    assert await found(assignments_min=2) == {"HIS-BUSY"} and await found(assignments_max=1) == {"HIS-CALM"}
    assert await found(repairs_min=2) == {"HIS-BUSY"} and await found(repairs_max=0) == {"HIS-CALM"}
    assert await found(maintenance_min=1) == {"HIS-CALM"} and await found(maintenance_min=2) == set()
    assert await found(borrows_max=0) == {"HIS-BUSY", "HIS-CALM"}
    rows = (await _ok(client, h, "GET", "/assets", params={"q": "HIS-", "sort": "repairs", "order": "desc"}))["items"]
    assert [r["serial_number"] for r in rows] == ["HIS-BUSY", "HIS-CALM"]
    assert rows[0]["log_counts"] == {"assignments": 3, "repairs": 2, "maintenance": 0, "borrows": 0}

    stats = await _ok(client, h, "GET", "/employees/stats")
    assert stats[str(p1["id"])] == {"assets": 2, "seats": 0, "assignments": {"Laptop": 3}}
    assert stats[str(p2["id"])] == {"assets": 0, "seats": 0, "assignments": {"Laptop": 1}}


async def test_license_seats_are_counted_per_person(client):
    from tests.test_license_flows import _setup
    h = await _login(client)
    _, _, emps, _ = await _setup(client, h)
    stats = await _ok(client, h, "GET", "/employees/stats")
    for name, who in emps.items():
        seats = (await _ok(client, h, "GET", f"/employees/{who}"))["seats"]
        assert stats.get(str(who), {"seats": 0})["seats"] == len(seats), name
    assert any(s["seats"] for s in stats.values())
