import pytest
from datetime import date, timedelta

import secrets
from tests.userhelp import add_user


def _pw() -> str:
    """A throwaway password for users created in a test."""
    return f"T{secrets.token_urlsafe(12)}9a!"


pytestmark = pytest.mark.asyncio(loop_scope="session")
TODAY = date.today()


async def _login(client, identifier="admin@example.com", password="admin12345"):
    r = await client.post("/api/v1/auth/login", json={"identifier": identifier, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _employee(client, h, name="Aye Aye", **kw):
    r = await client.post("/api/v1/employees", json={"name": name, "email": f"{name.split()[0].lower()}@corp.local",
                                                     "business_units": ["IT"], **kw}, headers=h)
    assert r.status_code == 201, r.text
    return r.json()


async def _asset(client, h, **kw):
    body = {"asset_type": "Laptop", "brand": "Dell", "model": "Latitude 5440", "serial_number": "SN-1",
            "specs": {"cpu": "i7", "ram": "16GB", "gpu": ""}, "purchase_date": "2025-01-10",
            "warranty_end_date": (TODAY + timedelta(days=20)).isoformat(), **kw}
    r = await client.post("/api/v1/assets", json=body, headers=h)
    assert r.status_code == 201, r.text
    return r.json()


async def test_asset_lifecycle(client):
    h = await _login(client)
    emp = await _employee(client, h, gender="Female", join_date="2024-03-01", regions=["Yangon"])
    assert emp["gender"] == "Female" and emp["regions"] == ["Yangon"]
    a = await _asset(client, h, employee_id=emp["id"])
    assert a["assignment_status"] == "Assigned" and a["employee"]["name"] == "Aye Aye"
    assert a["specs"] == {"cpu": "i7", "ram": "16GB"}  # blanks dropped
    assert a["display_name"] == "Dell Latitude 5440 (SN-1)"

    dup = await client.post("/api/v1/assets", json={"asset_type": "Laptop", "serial_number": "sn-1"}, headers=h)
    assert dup.status_code == 409

    # reassign to a second employee closes the first period
    emp2 = await _employee(client, h, name="Bo Bo")
    r = await client.post(f"/api/v1/assets/{a['id']}/assign", json={"employee_id": emp2["id"], "remark": "swap"}, headers=h)
    assert r.status_code == 200 and r.json()["employee_id"] == emp2["id"]
    detail = (await client.get(f"/api/v1/assets/{a['id']}", headers=h)).json()
    assert [x["employee_name"] for x in detail["assignments"]] == ["Bo Bo", "Aye Aye"]
    assert detail["assignments"][1]["assigned_to"] == TODAY.isoformat()

    # repairs drive condition
    rep = await client.post(f"/api/v1/assets/{a['id']}/repairs", json={"repair_date": TODAY.isoformat(), "issue": "Battery",
                                                                      "cost": "120.50", "vendor": "Shop"}, headers=h)
    assert rep.status_code == 201
    assert (await client.get(f"/api/v1/assets/{a['id']}", headers=h)).json()["condition_status"] == "In Repair"
    await client.patch(f"/api/v1/assets/{a['id']}/repairs/{rep.json()['id']}", json={"status": "Complete"}, headers=h)
    assert (await client.get(f"/api/v1/assets/{a['id']}", headers=h)).json()["condition_status"] == "Operational"

    m = await client.post(f"/api/v1/assets/{a['id']}/maintenance", json={
        "maintenance_date": TODAY.isoformat(), "body_condition": "Fair", "operating_system": "Windows 11 Pro",
        "components": [{"component": "Battery", "status": "Good"}]}, headers=h)
    assert m.status_code == 201 and m.json()["components"][0]["component"] == "Battery"

    log = (await client.get("/api/v1/assets/repairs", headers=h)).json()
    assert log["total"] == 1 and log["items"][0]["asset_name"].startswith("Dell")

    # list + search + warranty filter
    lst = (await client.get("/api/v1/assets", params={"q": "latitude"}, headers=h)).json()
    assert lst["total"] == 1
    soon = (await client.get("/api/v1/assets", params={"warranty_before": (TODAY + timedelta(days=30)).isoformat()}, headers=h)).json()
    assert soon["total"] == 1

    # soft delete -> trash -> restore
    assert (await client.delete(f"/api/v1/assets/{a['id']}", headers=h)).status_code == 204
    assert (await client.get("/api/v1/assets", headers=h)).json()["total"] == 0
    assert (await client.get("/api/v1/assets", params={"deleted": True}, headers=h)).json()["total"] == 1
    restored = await client.post(f"/api/v1/assets/{a['id']}/restore", headers=h)
    assert restored.status_code == 200 and restored.json()["assignment_status"] == "Unassigned"

    audit = (await client.get("/api/v1/audit-logs", params={"entity_type": "asset"}, headers=h))
    assert audit.status_code == 200


async def test_borrow_flow(client):
    h = await _login(client)
    emp = await _employee(client, h)
    a = await _asset(client, h)
    b = await client.post("/api/v1/borrows", json={"asset_id": a["id"], "employee_id": emp["id"],
                                                   "borrowed_date": (TODAY - timedelta(days=5)).isoformat(),
                                                   "expected_return_date": (TODAY - timedelta(days=1)).isoformat()}, headers=h)
    assert b.status_code == 201, b.text
    assert b.json()["overdue"] is True and b.json()["borrower_name"] == "Aye Aye"
    assert (await client.get(f"/api/v1/assets/{a['id']}", headers=h)).json()["assignment_status"] == "Borrowed"
    # borrowed asset cannot be assigned or borrowed again
    assert (await client.post(f"/api/v1/assets/{a['id']}/assign", json={"employee_id": emp["id"]}, headers=h)).status_code == 400
    assert (await client.post("/api/v1/borrows", json={"asset_id": a["id"], "borrower_name": "X",
                                                       "borrowed_date": TODAY.isoformat()}, headers=h)).status_code == 400
    overdue = (await client.get("/api/v1/borrows", params={"status": "overdue"}, headers=h)).json()
    assert overdue["total"] == 1 and overdue["items"][0]["serial_number"] == "SN-1"
    r = await client.post(f"/api/v1/borrows/{b.json()['id']}/return", json={}, headers=h)
    assert r.status_code == 200 and r.json()["returned_date"] == TODAY.isoformat()
    assert (await client.get(f"/api/v1/assets/{a['id']}", headers=h)).json()["assignment_status"] == "Unassigned"
    # untracked item borrow
    c = await client.post("/api/v1/borrows", json={"item_name": "HDMI cable", "borrower_name": "Guest",
                                                   "borrowed_date": TODAY.isoformat()}, headers=h)
    assert c.status_code == 201 and c.json()["asset_id"] is None


async def test_auto_serial(client):
    h = await _login(client)
    bad = await client.put("/api/v1/assets/serial-settings/UPS", json={"enabled": True, "format": "UPS-{SEQ:x}"}, headers=h)
    assert bad.status_code == 400
    ok = await client.put("/api/v1/assets/serial-settings/UPS", json={"enabled": True, "format": "UPS-{YY}-{SEQ:4}"}, headers=h)
    assert ok.status_code == 200, ok.text
    g1 = (await client.post("/api/v1/assets/serial-settings/UPS/generate", headers=h)).json()["serial"]
    g2 = (await client.post("/api/v1/assets/serial-settings/UPS/generate", headers=h)).json()["serial"]
    assert g1 == g2 == f"UPS-{TODAY.year % 100:02d}-0001"
    await _asset(client, h, asset_type="UPS", serial_number=g1)
    g3 = (await client.post("/api/v1/assets/serial-settings/UPS/generate", headers=h)).json()["serial"]
    assert g3.endswith("-0002")


async def test_reference_and_templates(client):
    h = await _login(client)
    lists = (await client.get("/api/v1/reference", headers=h)).json()
    assert "Laptop" in [i["name"] for i in lists["asset_type"]]
    r = await client.post("/api/v1/reference/vendor", json={"name": "Fix-It", "meta": {"phone": "123"}}, headers=h)
    assert r.status_code == 201 and r.json()["meta"]["phone"] == "123"
    assert (await client.post("/api/v1/reference/vendor", json={"name": "fix-it"}, headers=h)).status_code == 409
    assert (await client.post("/api/v1/reference/nope", json={"name": "x"}, headers=h)).status_code == 400
    t = await client.put("/api/v1/assets/templates/Tablet", json={"attributes": ["storage", " storage", "Color"]}, headers=h)
    assert t.json()["attributes"] == ["storage", "Color"]


async def test_documents(client, tmp_path):
    from app.services.documents.storage import LocalStorage, set_storage
    set_storage(LocalStorage(str(tmp_path)))
    try:
        h = await _login(client)
        a = await _asset(client, h)
        pdf = b"%PDF-1.4\n" + b"0" * 100
        r = await client.post("/api/v1/documents", headers=h, files={"file": ("invoice.pdf", pdf, "application/pdf")},
                              data={"category": "Invoice", "tags": "dell, 2025", "expiry_date": "2027-01-01",
                                    "links": f'[{{"entity_type":"asset","entity_id":{a["id"]}}}]'})
        assert r.status_code == 201, r.text
        doc = r.json()
        assert doc["tags"] == ["dell", "2025"] and doc["links"][0]["label"].startswith("Dell") and doc["previewable"]
        f = await client.get(f"/api/v1/documents/{doc['id']}/file", headers=h)
        assert f.status_code == 200 and f.content == pdf and f.headers["content-type"] == "application/pdf"
        # spoofed content is rejected
        bad = await client.post("/api/v1/documents", headers=h, files={"file": ("x.pdf", b"MZ" + b"0" * 50, "application/pdf")})
        assert bad.status_code == 400
        bad = await client.post("/api/v1/documents", headers=h, files={"file": ("x.exe", b"MZ" + b"0" * 50, "application/octet-stream")})
        assert bad.status_code == 400
        by_asset = (await client.get("/api/v1/documents", params={"entity_type": "asset", "entity_id": a["id"]}, headers=h)).json()
        assert by_asset["total"] == 1
        # link to a renewal record too
        rec_types = (await client.get("/api/v1/record-types", headers=h)).json()
        assert rec_types
        emp = await _employee(client, h)
        linked = await client.post(f"/api/v1/documents/{doc['id']}/links", json={"entity_type": "employee", "entity_id": emp["id"]}, headers=h)
        assert linked.status_code == 200 and len(linked.json()["links"]) == 2
        overview = (await client.get(f"/api/v1/employees/{emp['id']}", headers=h)).json()
        assert overview["documents"][0]["id"] == doc["id"]
        assert (await client.delete(f"/api/v1/documents/{doc['id']}", headers=h)).status_code == 204
        assert (await client.get("/api/v1/documents", headers=h)).json()["total"] == 0
    finally:
        set_storage(None)


async def test_offboard_returns_everything(client):
    h = await _login(client)
    emp = await _employee(client, h)
    a = await _asset(client, h, employee_id=emp["id"])
    b = await _asset(client, h, serial_number="SN-2")
    await client.post("/api/v1/borrows", json={"asset_id": b["id"], "employee_id": emp["id"], "borrowed_date": TODAY.isoformat()}, headers=h)
    r = await client.post(f"/api/v1/employees/{emp['id']}/offboard", json={"effective_date": TODAY.isoformat()}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["assets_returned"] == 1 and r.json()["borrows_closed"] == 1 and r.json()["deactivated"]
    assert (await client.get(f"/api/v1/assets/{a['id']}", headers=h)).json()["assignment_status"] == "Unassigned"
    assert (await client.get(f"/api/v1/assets/{b['id']}", headers=h)).json()["assignment_status"] == "Unassigned"
    overview = (await client.get(f"/api/v1/employees/{emp['id']}", headers=h)).json()
    assert overview["employee"]["active"] is False and overview["employee"]["resignation_date"] == TODAY.isoformat()
    assert overview["asset_history"][0]["assigned_to"] == TODAY.isoformat()


async def test_viewer_cannot_write_assets(client):
    h = await _login(client)
    u = await add_user(client, json={"email": "v@corp.com", "username": "viewer", "name": "V",
                                                 "password": "viewer-pass-123456"}, headers=h)
    assert u.status_code == 201, u.text
    r = await client.put(f"/api/v1/users/{u.json()['id']}/access", json={"assets": "viewer", "records": "viewer"}, headers=h)
    assert r.status_code == 200, r.text
    vh = await _login(client, "v@corp.com", "viewer-pass-123456")
    assert (await client.get("/api/v1/assets", headers=vh)).status_code == 200
    assert (await client.get("/api/v1/employees", headers=vh)).status_code == 200
    assert (await client.post("/api/v1/assets", json={"asset_type": "Laptop"}, headers=vh)).status_code == 403


async def test_split_access_per_type(client):
    """Viewer on assets, Editor on records with Edit on one type and View on another."""
    h = await _login(client)
    types = {t["name"]: t["id"] for t in (await client.get("/api/v1/record-types", headers=h)).json()}
    cat = (await client.get("/api/v1/users/access-catalog", headers=h)).json()
    assert [lv["key"] for lv in cat["assets"]["levels"]] == ["none", "viewer", "editor", "manager"]
    assert all(lv["description"] for lv in cat["records"]["levels"])
    pw = _pw()
    u = (await add_user(client, json={"email": "mix@corp.com", "username": "mix", "name": "Mix",
                                                  "password": pw}, headers=h)).json()
    body = {"assets": "viewer", "records": "editor", "grants": [
        {"record_type_id": types["License"], "access": "edit"}, {"record_type_id": types["Domain"], "access": "view"}]}
    prof = (await client.put(f"/api/v1/users/{u['id']}/access", json=body, headers=h)).json()
    assert prof["assets"] == "viewer" and prof["records"] == "editor" and len(prof["grants"]) == 2
    mh = await _login(client, "mix@corp.com", pw)
    me = (await client.get("/api/v1/auth/me", headers=mh)).json()
    assert me["record_type_access"] == {str(types["License"]): "edit", str(types["Domain"]): "view"}
    lic = await client.post(f"/api/v1/records/by-type/{types['License']}", json={"name": "Office seat", "values": []}, headers=mh)
    assert lic.status_code != 403, lic.text  # passes access; may still fail field validation
    dom = await client.post(f"/api/v1/records/by-type/{types['Domain']}", json={"name": "example.com", "values": []}, headers=mh)
    assert dom.status_code == 403 and "view-only" in dom.text
    assert (await client.get(f"/api/v1/records/by-type/{types['Domain']}", headers=mh)).status_code == 200
    assert (await client.get(f"/api/v1/records/by-type/{types['Subscription']}", headers=mh)).status_code == 403
    assert (await client.get("/api/v1/assets", headers=mh)).status_code == 200
    assert (await client.post("/api/v1/assets", json={"asset_type": "Laptop"}, headers=mh)).status_code == 403
    # Only system administrators may change access
    assert (await client.put(f"/api/v1/users/{u['id']}/access", json={"records": "manager"}, headers=mh)).status_code == 403


async def test_asset_filters_and_reports(client):
    h = await _login(client)
    emp = await _employee(client, h, name="Ko Ko", business_units=["Finance"], phone="+95 9 123", join_date="2023-04-01")
    assert emp["phone"] == "+95 9 123" and emp["join_date"] == "2023-04-01"
    a = await _asset(client, h, employee_id=emp["id"], purchase_cost="900", supplier="Shop A")
    b = await _asset(client, h, serial_number="SN-2", asset_type="Monitor", brand="LG", model="27UL",
                     warranty_end_date=(TODAY - timedelta(days=5)).isoformat(), supplier="Shop B")
    await client.post(f"/api/v1/assets/{a['id']}/repairs", json={"repair_date": TODAY.isoformat(), "issue": "Fan", "cost": "40", "vendor": "Fixit"}, headers=h)
    q = lambda **p: client.get("/api/v1/assets", params=p, headers=h)
    assert (await q(asset_type="Laptop,Monitor")).json()["total"] == 2
    assert (await q(brand="LG")).json()["total"] == 1
    assert (await q(business_unit="Finance")).json()["total"] == 1
    assert (await q(supplier="Shop A")).json()["total"] == 1
    assert (await q(cost_min="500")).json()["total"] == 1
    assert (await q(warranty="expired")).json()["items"][0]["id"] == b["id"]
    assert (await q(warranty="expiring")).json()["items"][0]["id"] == a["id"]
    assert (await q(open_repair="true")).json()["items"][0]["id"] == a["id"]
    assert (await q(purchase_from="2025-01-01", purchase_to="2025-12-31")).json()["total"] == 2
    cat = (await client.get("/api/v1/reports/assets", headers=h)).json()
    assert {c["kind"] for c in cat} == {"inventory", "repairs", "maintenance", "borrows", "warranties", "holders", "lifecycle"}
    inv = (await client.get("/api/v1/reports/assets/inventory", params={"asset_type": "Laptop"}, headers=h)).json()
    assert inv["summary"][0] == {"label": "Assets", "value": 1} and inv["rows"][0]["business_unit"] == "Finance"
    rep = (await client.get("/api/v1/reports/assets/repairs", headers=h)).json()
    assert rep["rows"][0]["vendor"] == "Fixit" and any(t["label"] == "Total cost" and t["value"] == 40.0 and t["currency"] for t in rep["summary"])
    war = (await client.get("/api/v1/reports/assets/warranties", headers=h)).json()
    assert {r["state"] for r in war["rows"]} == {"Expired", "Within 30 days"}
    hold = (await client.get("/api/v1/reports/assets/holders", headers=h)).json()
    assert hold["rows"][0]["employee"] == "Ko Ko" and hold["rows"][0]["count"] == 1
    csv_resp = await client.get("/api/v1/reports/assets/inventory", params={"format": "csv"}, headers=h)
    assert csv_resp.headers["content-type"].startswith("text/csv") and csv_resp.text.splitlines()[0].startswith("Asset,Type")
    assert (await client.get("/api/v1/reports/assets/nope", headers=h)).status_code == 404


async def test_asset_summary_sort_and_views(client):
    h = await _login(client)
    emp = await _employee(client, h, name="Zaw")
    a = await _asset(client, h, employee_id=emp["id"])
    b = await _asset(client, h, serial_number="SN-9", brand="Acer")
    await client.post(f"/api/v1/assets/{b['id']}/retire", headers=h)
    summary = (await client.get("/api/v1/assets/summary", headers=h)).json()
    assert summary["total"] == 1 and summary["assigned"] == 1 and summary["written_off"] == 1
    q = lambda **p: client.get("/api/v1/assets", params=p, headers=h)
    assert (await q(hide_written_off="true")).json()["total"] == 1
    assert (await q(employee_ids=str(emp["id"]))).json()["items"][0]["id"] == a["id"]
    assert (await q(sort="holder", order="asc")).status_code == 200
    v = await client.post("/api/v1/views", json={"name": "Mine", "scope": "assets", "filters": {"brand": {"in": ["Dell"]}}}, headers=h)
    assert v.status_code == 201 and v.json()["scope"] == "assets"
    assert [x["name"] for x in (await client.get("/api/v1/views", params={"scope": "assets"}, headers=h)).json()] == ["Mine"]
    assert (await client.get("/api/v1/views", headers=h)).json() == []
    assert (await client.post("/api/v1/views", json={"name": "No type"}, headers=h)).status_code == 400


async def test_report_totals_use_rate_of_the_day(client):
    h = await _login(client)
    await client.put("/api/v1/settings/currency", json={"default_currency": "MMK", "rates": {}}, headers=h)
    for day, rate in (("2025-01-01", 2000), ("2025-06-01", 3000)):
        assert (await client.post("/api/v1/settings/exchange-rates", json={"currency": "USD", "rate": rate, "rate_date": day}, headers=h)).status_code == 201
    await _asset(client, h, serial_number="FX-1", purchase_cost="10", currency="USD", purchase_date="2025-03-01")
    await _asset(client, h, serial_number="FX-2", purchase_cost="5", currency="USD", purchase_date="2025-07-01")
    await _asset(client, h, serial_number="FX-3", purchase_cost="7", currency="EUR", purchase_date="2025-07-01")
    inv = (await client.get("/api/v1/reports/assets/inventory", headers=h)).json()
    tile = next(t for t in inv["summary"] if t["label"] == "Purchase value")
    assert tile["value"] == 10 * 2000 + 5 * 3000 and tile["currency"] == "MMK"
    assert tile["hint"] == "1 cost left out: no exchange rate"
    assert any(t["label"] == "Available" for t in inv["summary"])


async def test_assigned_asset_has_no_location(client):
    h = await _login(client)
    emp = await _employee(client, h, name="Loc Holder")
    a = await _asset(client, h, serial_number="LOC-1", location="Head Office")
    assert a["location"] == "Head Office"
    r = await client.post(f"/api/v1/assets/{a['id']}/assign", json={"employee_id": emp["id"], "location": "Ignored"}, headers=h)
    assert r.status_code == 200 and r.json()["location"] is None
    r = await client.patch(f"/api/v1/assets/{a['id']}", json={"location": "Store room"}, headers=h)
    assert r.json()["location"] is None
    r = await client.post(f"/api/v1/assets/{a['id']}/assign", json={"employee_id": None, "location": "Store room"}, headers=h)
    assert r.json()["assignment_status"] == "Unassigned" and r.json()["location"] == "Store room"
    b = await _asset(client, h, serial_number="LOC-2", location="Head Office", employee_id=emp["id"])
    assert b["location"] is None


async def test_borrowed_asset_shows_borrower_not_location(client):
    h = await _login(client)
    a = await _asset(client, h, serial_number="BRW-1", location="Store room")
    b = await client.post("/api/v1/borrows", json={"asset_id": a["id"], "borrower_name": "Guest Visitor", "borrowed_date": TODAY.isoformat()}, headers=h)
    assert b.status_code == 201, b.text
    got = (await client.get(f"/api/v1/assets/{a['id']}", headers=h)).json()
    assert got["assignment_status"] == "Borrowed" and got["location"] is None and got["borrower_name"] == "Guest Visitor"
    listed = next(x for x in (await client.get("/api/v1/assets", params={"q": "BRW-1"}, headers=h)).json()["items"])
    assert listed["borrower_name"] == "Guest Visitor"
    assert (await client.post(f"/api/v1/borrows/{b.json()['id']}/return", json={}, headers=h)).status_code == 200
    assert (await client.get(f"/api/v1/assets/{a['id']}", headers=h)).json()["borrower_name"] is None


async def test_spec_values_for_dropdowns(client):
    h = await _login(client)
    await _asset(client, h, serial_number="SPEC-1", specs={"cpu": "Intel Core i5-1235U", "ram": "16GB"})
    await _asset(client, h, serial_number="SPEC-2", specs={"cpu": "Intel Core i5-1235U", "ram": " "})
    await _asset(client, h, serial_number="SPEC-3", specs={"cpu": "Apple M3"})
    vals = (await client.get("/api/v1/assets/spec-values", headers=h)).json()
    assert vals["cpu"][0] == "Intel Core i5-1235U" and "Apple M3" in vals["cpu"] and vals["ram"] == ["16GB"]


async def test_spec_lists_and_vendor_roles(client):
    h = await _login(client)
    r = await client.post("/api/v1/reference/spec:cpu/bulk", json={"names": ["Apple M3", "apple m3", " ", "Intel Core i5-1235U"]}, headers=h)
    assert r.json() == {"added": 2}
    assert (await client.post("/api/v1/reference/spec:cpu", json={"name": "Apple M3"}, headers=h)).status_code == 409
    lists = (await client.get("/api/v1/reference", headers=h)).json()
    assert [x["name"] for x in lists["spec:cpu"]] == ["Apple M3", "Intel Core i5-1235U"]
    assert (await client.post("/api/v1/reference/spec:bad key", json={"name": "x"}, headers=h)).status_code == 400
    v = await client.post("/api/v1/reference/vendor", json={"name": "Fix-It", "meta": {"roles": ["repair_shop", "seller"]}}, headers=h)
    assert v.status_code == 201 and v.json()["meta"]["roles"] == ["repair_shop", "seller"]
    assert (await client.post("/api/v1/reference/vendor", json={"name": "Odd", "meta": {"roles": ["wizard"]}}, headers=h)).status_code == 400
    t = await client.post("/api/v1/reference/asset_type", json={"name": "Tablet X", "meta": {"useful_life_months": 36}}, headers=h)
    assert t.json()["meta"]["useful_life_months"] == 36


async def test_loaner_covers_a_repair(client):
    h = await _login(client)
    emp = await _employee(client, h, name="Loaner Person")
    own = await _asset(client, h, serial_number="OWN-1", employee_id=emp["id"])
    spare = await _asset(client, h, serial_number="SPARE-1")
    rep = (await client.post(f"/api/v1/assets/{own['id']}/repairs", json={"repair_date": TODAY.isoformat(), "issue": "Screen", "status": "In Progress"}, headers=h)).json()
    b = await client.post("/api/v1/borrows", headers=h, json={"asset_id": spare["id"], "employee_id": emp["id"], "borrowed_date": TODAY.isoformat(),
                                                              "kind": "loaner", "covers_repair_id": rep["id"]})
    assert b.status_code == 201, b.text
    assert b.json()["kind"] == "loaner" and b.json()["covers_repair_id"] == rep["id"]
    loaners = (await client.get("/api/v1/borrows", params={"kind": "loaner"}, headers=h)).json()["items"]
    assert [x["id"] for x in loaners] == [b.json()["id"]] and loaners[0]["covers_asset_name"].endswith("(OWN-1)")
    assert (await client.get("/api/v1/borrows", params={"kind": "borrow"}, headers=h)).json()["total"] == 0
    done = (await client.patch(f"/api/v1/assets/{own['id']}/repairs/{rep['id']}", json={"status": "Complete"}, headers=h)).json()
    assert [x["id"] for x in done["open_loaners"]] == [b.json()["id"]]
    bad = await client.post("/api/v1/borrows", headers=h, json={"item_name": "Cable", "borrower_name": "X", "borrowed_date": TODAY.isoformat(),
                                                                "kind": "loaner", "covers_repair_id": 999999})
    assert bad.status_code == 404


async def test_spec_filters_and_lifecycle(client):
    h = await _login(client)
    from datetime import date as _d
    await client.post("/api/v1/reference/asset_type", json={"name": "Lifebook", "meta": {"useful_life_months": 36}}, headers=h)
    old = await _asset(client, h, asset_type="Lifebook", serial_number="LC-OLD", purchase_date="2020-01-15", purchase_cost="1200",
                       specs={"cpu": "Apple M1", "ram": "8GB"})
    soon_day = _d(TODAY.year - 3, TODAY.month, 1) if TODAY.month < 12 else _d(TODAY.year - 2, 1, 1)
    soon = await _asset(client, h, asset_type="Lifebook", serial_number="LC-SOON", purchase_date=(soon_day + timedelta(days=95)).isoformat(),
                        purchase_cost="900", specs={"cpu": "Apple M3", "ram": "16GB"})
    q = lambda **p: client.get("/api/v1/assets", params=p, headers=h)
    import json as _json
    assert {a["serial_number"] for a in (await q(specs=_json.dumps({"cpu": ["apple m1", "Apple M3"]}))).json()["items"]} == {"LC-OLD", "LC-SOON"}
    assert [a["serial_number"] for a in (await q(specs=_json.dumps({"ram": ["16GB"]}))).json()["items"]] == ["LC-SOON"]
    assert (await q(specs="not json")).status_code == 400
    got = (await client.get(f"/api/v1/assets/{old['id']}", headers=h)).json()
    assert got["useful_life_months"] == 36 and got["replacement_due"] == "2023-01-15"
    assert [a["serial_number"] for a in (await q(lifecycle="due", asset_type="Lifebook")).json()["items"]] == ["LC-OLD"]
    assert [a["serial_number"] for a in (await q(lifecycle="soon", asset_type="Lifebook")).json()["items"]] == ["LC-SOON"]
    assert (await client.get("/api/v1/assets/summary", headers=h)).json()["replacement_due"] >= 2
    rep = (await client.get("/api/v1/reports/assets/lifecycle", params={"asset_type": "Lifebook"}, headers=h)).json()
    by = {r["serial"]: r for r in rep["rows"]}
    assert by["LC-OLD"]["stage"] == "Due for replacement" and by["LC-OLD"]["book_value"] == 0
    assert by["LC-SOON"]["stage"] == "Replace soon" and 0 < by["LC-SOON"]["book_value"] < 900
    assert (await q(sort="replacement_due", order="asc")).status_code == 200


async def test_csv_import_export_logs_and_templates(client):
    h = await _login(client)
    a = await _asset(client, h, serial_number="CSV-1")
    good = "asset_serial,repair_date,issue,status,cost,vendor\nCSV-1,2026-02-03,Fan noise,Complete,40,Fixit\ncsv-1,05/03/2026,Battery,In Progress,,\n"
    files = lambda text: {"file": ("x.csv", text.encode(), "text/csv")}
    check = (await client.post("/api/v1/assets/repairs/import-csv", files=files(good), headers=h)).json()
    assert check == {"rows": 2, "valid": 2, "errors": [], "imported": 0}
    bad = good + "NOPE,2026-01-01,X,Complete,,\nCSV-1,not a date,Y,Complete,,\n"
    res = (await client.post("/api/v1/assets/repairs/import-csv", params={"dry_run": "false"}, files=files(bad), headers=h)).json()
    assert res["imported"] == 0 and [e["row"] for e in res["errors"]] == [4, 5]
    done = (await client.post("/api/v1/assets/repairs/import-csv", params={"dry_run": "false"}, files=files(good), headers=h)).json()
    assert done["imported"] == 2
    exported = (await client.get("/api/v1/assets/repairs/export.csv", headers=h)).text
    assert exported.splitlines()[0].startswith("asset_serial,asset_id") and "Fan noise" in exported
    maint = "asset_id,maintenance_date,body_condition,components\n%d,2026-03-01,Good,RAM=Good; Battery=Not Done\n" % a["id"]
    assert (await client.post("/api/v1/assets/maintenance/import-csv", params={"dry_run": "false"}, files=files(maint), headers=h)).json()["imported"] == 1
    assert "RAM=Good; Battery=Not Done" in (await client.get("/api/v1/assets/maintenance/export.csv", headers=h)).text
    tmpl = "asset_type,attributes\nDocking Station,ports | power\n"
    assert (await client.post("/api/v1/assets/templates/import-csv", params={"dry_run": "false"}, files=files(tmpl), headers=h)).json()["imported"] == 1
    assert "Docking Station,ports | power" in (await client.get("/api/v1/assets/templates/export.csv", headers=h)).text
    formula = (await client.post("/api/v1/assets/repairs/import-csv", params={"dry_run": "false"},
                                 files=files("asset_serial,repair_date,issue\nCSV-1,2026-04-01,=HYPERLINK(1)\n"), headers=h)).json()
    assert formula["imported"] == 1
    assert "'=HYPERLINK(1)" in (await client.get("/api/v1/assets/repairs/export.csv", headers=h)).text


async def test_list_values_in_use_cannot_be_deleted(client):
    h = await _login(client)
    used = (await client.post("/api/v1/reference/spec:ram", json={"name": "16GB"}, headers=h)).json()
    free = (await client.post("/api/v1/reference/spec:ram", json={"name": "64GB"}, headers=h)).json()
    await _asset(client, h, specs={"ram": "16GB", "batteryHealth": "Good"})
    r = await client.delete(f"/api/v1/reference/spec:ram/{used['id']}", headers=h)
    assert r.status_code == 409 and "1 asset" in r.text
    # Bulk delete is all or nothing: one used value blocks the whole batch.
    r = await client.post("/api/v1/reference/spec:ram/bulk-delete", json={"ids": [used["id"], free["id"]]}, headers=h)
    assert r.status_code == 409 and "16GB" in r.text
    assert (await client.post("/api/v1/reference/spec:ram/bulk-delete", json={"ids": [free["id"]]}, headers=h)).status_code == 204
    # A spec field filled in on an asset cannot be deleted; an unused one can, and leaves every template.
    await client.put("/api/v1/assets/templates/Laptop", json={"attributes": ["ram", "color"]}, headers=h)
    r = await client.post("/api/v1/reference/spec-fields/delete", json={"keys": ["batteryHealth", "color"]}, headers=h)
    assert r.status_code == 409 and "batteryHealth" in r.text
    assert (await client.post("/api/v1/reference/spec-fields/delete", json={"keys": ["color"]}, headers=h)).status_code == 204
    templates = (await client.get("/api/v1/assets/templates", headers=h)).json()
    assert next(t for t in templates if t["asset_type"] == "Laptop")["attributes"] == ["ram"]
    # A template may have no fields at all.
    assert (await client.put("/api/v1/assets/templates/Laptop", json={"attributes": []}, headers=h)).status_code == 200


async def test_repair_needed_is_not_available(client):
    h = await _login(client)
    # broken but not sent out: not available, cannot be lent, a repair takes over
    spare = (await client.post("/api/v1/assets", json={"asset_type": "Laptop", "serial_number": "SN-HINGE"}, headers=h)).json()
    before = (await client.get("/api/v1/assets/summary", headers=h)).json()
    r = await client.patch(f"/api/v1/assets/{spare['id']}", json={"condition_status": "Repair Needed"}, headers=h)
    assert r.status_code == 200 and r.json()["condition_status"] == "Repair Needed"
    after = (await client.get("/api/v1/assets/summary", headers=h)).json()
    assert after["repair_needed"] == before["repair_needed"] + 1 and after["available"] == before["available"] - 1
    r = await client.post("/api/v1/borrows", json={"asset_id": spare["id"], "borrower_name": "Visitor", "borrowed_date": TODAY.isoformat()}, headers=h)
    assert r.status_code == 400, r.text
    hinge = (await client.post(f"/api/v1/assets/{spare['id']}/repairs", json={"repair_date": TODAY.isoformat(), "issue": "Hinge"}, headers=h)).json()
    assert (await client.get(f"/api/v1/assets/{spare['id']}", headers=h)).json()["condition_status"] == "In Repair"
    await client.delete(f"/api/v1/assets/{spare['id']}/repairs/{hinge['id']}", headers=h)
    await client.delete(f"/api/v1/assets/{spare['id']}", headers=h)
