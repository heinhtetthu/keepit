"""Shared accounts (hr@, finance@): holding licenses, converting typed holders, responsible person."""
from datetime import date

import pytest

from tests.test_license_flows import TODAY, _headers, _setup, _vals

pytestmark = pytest.mark.asyncio(loop_scope="session")
API = "/api/v1"


async def _account(client, h, name="HR", email="hr@example.com", **more):
    r = await client.post(f"{API}/shared-accounts", json={"name": name, "email": email, **more}, headers=h)
    assert r.status_code == 201, r.text
    return r.json()


async def _record(client, h, rid):
    return (await client.get(f"{API}/records/{rid}", headers=h)).json()


async def test_holds_licenses_like_a_person_but_is_no_employee(client):
    h = await _headers(client)
    rt_id, f, emps, ids = await _setup(client, h)
    hr = await _account(client, h, business_unit="Javelin", responsible_ids=[emps["Bob"]], needs_license=True)
    assert hr["licenses"] == 0 and hr["needs_license"] and [p["name"] for p in hr["responsible"]] == ["Bob"]
    assert "HR" not in [e["name"] for e in (await client.get(f"{API}/employees", headers=h)).json()]

    r = await client.post(f"{API}/records/{ids['Alice']}/assignments", json={"shared_account_id": hr["id"], "effective_date": TODAY}, headers=h)
    assert r.status_code == 201, r.text
    assert r.json()["shared_account_id"] == hr["id"] and r.json()["employee_id"] is None
    rec = await _record(client, h, ids["Alice"])
    assert rec["name"] == "Std - HR"
    assert _vals(rec)["Assigned To"] == "HR" and _vals(rec)["Email Address"] == "hr@example.com" and _vals(rec)["Business Unit"] == "Javelin"

    # Several licenses, also through bulk change and by typing the address.
    r = await client.post(f"{API}/records/bulk/assignments", json={"effective_date": TODAY, "items": [
        {"record_id": ids["Bob"], "shared_account_id": hr["id"]}]}, headers=h)
    assert r.json()["changed"] == 1, r.text
    detail = (await client.get(f"{API}/shared-accounts/{hr['id']}", headers=h)).json()
    assert {s["record_id"] for s in detail["seats"]} == set(ids.values()) and detail["account"]["licenses"] == 2
    assert (await client.get(f"{API}/shared-accounts", headers=h)).json()[0]["licenses"] == 2

    # Unassigned licenses are offered, and swapping keeps the link.
    await client.post(f"{API}/records/{ids['Bob']}/assignments", json={"unassign": True, "effective_date": TODAY}, headers=h)
    free = (await client.get(f"{API}/shared-accounts/free-licenses", headers=h)).json()
    assert [x["record_id"] for x in free] == [ids["Bob"]]
    r = await client.post(f"{API}/records/{ids['Bob']}/swap", json={"other_record_id": ids["Alice"], "effective_date": TODAY}, headers=h)
    assert r.status_code == 201, r.text
    assert r.json()[0]["shared_account_id"] == hr["id"]
    r = await client.post(f"{API}/records/{ids['Alice']}/assignments", json={"employee_name": "HR@example.com", "effective_date": TODAY}, headers=h)
    assert r.json()["shared_account_id"] == hr["id"] and r.json()["employee_name"] == "HR"

    hits = (await client.get(f"{API}/search/all?q=hr@", headers=h)).json()["results"]
    assert any(x["kind"] == "shared_account" and x["id"] == hr["id"] for x in hits)


async def test_rename_reaches_the_licenses_and_delete_keeps_the_name(client):
    h = await _headers(client)
    _, _, _, ids = await _setup(client, h)
    hr = await _account(client, h)
    await client.post(f"{API}/records/{ids['Alice']}/assignments", json={"shared_account_id": hr["id"], "effective_date": TODAY}, headers=h)
    r = await client.put(f"{API}/shared-accounts/{hr['id']}", json={"name": "People team", "email": "people@example.com"}, headers=h)
    assert r.status_code == 200 and r.json()["licenses"] == 1, r.text
    rec = await _record(client, h, ids["Alice"])
    assert rec["name"] == "Std - People team" and _vals(rec)["Email Address"] == "people@example.com"
    log = (await client.get(f"{API}/records/{ids['Alice']}/assignments", headers=h)).json()
    assert [x["employee_name"] for x in log] == ["People team", "Alice"]

    assert (await client.delete(f"{API}/shared-accounts/{hr['id']}", headers=h)).status_code == 204
    assert _vals(await _record(client, h, ids["Alice"]))["Assigned To"] == "People team"
    typed = (await client.get(f"{API}/shared-accounts/typed-holders", headers=h)).json()
    assert [t["holder"] for t in typed] == ["People team"]


async def test_names_and_addresses_belong_to_one_holder(client):
    h = await _headers(client)
    await _setup(client, h)
    await _account(client, h)
    for body in ({"name": "hr", "email": "x@example.com"}, {"name": "X", "email": "HR@example.com"},
                 {"name": "Alice", "email": "y@example.com"}, {"name": "Y", "email": "alice@example.com"}):
        assert (await client.post(f"{API}/shared-accounts", json=body, headers=h)).status_code == 409, body
    assert (await client.post(f"{API}/shared-accounts", json={"name": "Z", "email": "no address"}, headers=h)).status_code == 422
    assert (await client.post(f"{API}/employees", json={"name": "HR"}, headers=h)).status_code == 409


async def test_typed_holders_become_shared_accounts_with_their_history(client):
    h = await _headers(client)
    rt_id, f, _, ids = await _setup(client, h)
    # Finance held Alice's license, then Bob got it; Finance holds the other one now.
    for rid, who in ((ids["Alice"], "Finance"), (ids["Alice"], "Carol Contractor"), (ids["Bob"], "Finance")):
        r = await client.post(f"{API}/records/{rid}/assignments", json={"employee_name": who, "effective_date": TODAY}, headers=h)
        assert r.status_code == 201, r.text
    typed = (await client.get(f"{API}/shared-accounts/typed-holders", headers=h)).json()
    assert [(t["holder"], t["licenses"]) for t in typed] == [("Carol Contractor", 1), ("Finance", 1)]

    r = await client.post(f"{API}/shared-accounts/convert", json={"items": [
        {"holder": "Finance", "account": {"name": "Finance team", "email": "finance@example.com", "needs_license": True}}]}, headers=h)
    assert r.status_code == 200 and r.json() == {"created": 1, "linked": 1}, r.text
    rec = await _record(client, h, ids["Bob"])
    assert rec["name"] == "Basic - Finance team" and _vals(rec)["Email Address"] == "finance@example.com"
    past = (await client.get(f"{API}/records/{ids['Alice']}/assignments", headers=h)).json()
    assert [(x["employee_name"], bool(x["shared_account_id"])) for x in past] == [
        ("Carol Contractor", False), ("Finance team", True), ("Alice", False)]
    assert len((await client.get(f"{API}/records/{ids['Bob']}/assignments", headers=h)).json()) == 2
    assert [t["holder"] for t in (await client.get(f"{API}/shared-accounts/typed-holders", headers=h)).json()] == ["Carol Contractor"]
    # Already converted: refused, not done twice.
    again = await client.post(f"{API}/shared-accounts/convert", json={"items": [{"holder": "Finance", "account": {"name": "F", "email": "f@example.com"}}]}, headers=h)
    assert again.status_code == 409


async def test_typed_holder_is_matched_to_an_account_by_address(client):
    h = await _headers(client)
    rt_id, f, _, _ = await _setup(client, h)
    r = await client.post(f"{API}/records/by-type/{rt_id}", json={"name": "Std - Front desk", "status": "active", "values": [
        {"field_id": f["Product Name"], "value": "Std"}, {"field_id": f["Assigned To"], "value": "Front desk"},
        {"field_id": f["Email Address"], "value": "Hello@example.com"}]}, headers=h)
    hello = await _account(client, h, "Hello", "hello@example.com")
    assert hello["licenses"] == 1  # the address already matches
    [t] = (await client.get(f"{API}/shared-accounts/typed-holders", headers=h)).json()
    assert (t["holder"], t["email"], t["account_id"]) == ("Front desk", "Hello@example.com", hello["id"])
    done = await client.post(f"{API}/shared-accounts/convert", json={"items": [
        {"holder": t["holder"], "holder_email": t["email"], "account_id": hello["id"]}]}, headers=h)
    assert done.json() == {"created": 0, "linked": 1}, done.text
    assert (await _record(client, h, r.json()["id"]))["name"] == "Std - Hello"


async def test_bulk_add_and_offboarding_hand_over(client):
    h = await _headers(client)
    rt_id, f, emps, _ = await _setup(client, h)
    hr = await _account(client, h, responsible_ids=[emps["Alice"]])
    await client.put(f"{API}/record-types/{rt_id}", json={"bulk_add": True}, headers=h)
    r = await client.post(f"{API}/records/by-type/{rt_id}/bulk", json={
        "values": [{"field_id": f["Product Name"], "value": "Std"}], "rows": [{"shared_account_id": hr["id"]}]}, headers=h)
    assert r.status_code == 201, r.text
    rec = await _record(client, h, r.json()["items"][0]["id"])
    assert rec["name"] == "Std - HR" and _vals(rec)["Email Address"] == "hr@example.com"
    log = (await client.get(f"{API}/records/{rec['id']}/assignments", headers=h)).json()
    assert log[0]["shared_account_id"] == hr["id"]

    overview = (await client.get(f"{API}/employees/{emps['Alice']}", headers=h)).json()
    assert [a["name"] for a in overview["shared_accounts"]] == ["HR"]
    bad = await client.post(f"{API}/employees/{emps['Alice']}/offboard", json={"effective_date": TODAY, "hand_over_to": emps["Alice"]}, headers=h)
    assert bad.status_code == 400, bad.text
    r = await client.post(f"{API}/employees/{emps['Alice']}/offboard", json={"effective_date": TODAY, "hand_over_to": emps["Bob"]}, headers=h)
    assert r.status_code == 200 and r.json()["shared_accounts_handed_over"] == 1, r.text
    account = (await client.get(f"{API}/shared-accounts/{hr['id']}", headers=h)).json()["account"]
    assert [p["name"] for p in account["responsible"]] == ["Bob"] and account["licenses"] == 1  # offboarding Alice left HR's license alone
    # Leaving without a hand-over is visible on the account.
    await client.post(f"{API}/employees/{emps['Bob']}/offboard", json={"effective_date": date.today().isoformat()}, headers=h)
    [account] = (await client.get(f"{API}/shared-accounts", headers=h)).json()
    assert [(p["name"], p["active"]) for p in account["responsible"]] == [("Bob", False)]


async def test_several_people_look_after_one_account(client):
    h = await _headers(client)
    _, _, emps, _ = await _setup(client, h)
    carol = (await client.post(f"{API}/employees", json={"name": "Carol"}, headers=h)).json()["id"]

    async def who(account_id):
        account = (await client.get(f"{API}/shared-accounts/{account_id}", headers=h)).json()["account"]
        return [p["name"] for p in account["responsible"]]

    hr = await _account(client, h, responsible_ids=[emps["Bob"], emps["Alice"]])
    sales = await _account(client, h, "Sales", "sales@example.com", responsible_ids=[emps["Alice"]])
    assert await who(hr["id"]) == ["Alice", "Bob"]
    overview = (await client.get(f"{API}/employees/{emps['Alice']}", headers=h)).json()
    assert [(a["name"], a["others"]) for a in overview["shared_accounts"]] == [("HR", ["Bob"]), ("Sales", [])]

    # An edit that leaves the people out keeps them; a list replaces them.
    await client.put(f"{API}/shared-accounts/{hr['id']}", json={"notes": "x"}, headers=h)
    assert await who(hr["id"]) == ["Alice", "Bob"]
    await client.put(f"{API}/shared-accounts/{sales['id']}", json={"responsible_ids": []}, headers=h)
    assert await who(sales["id"]) == []
    assert (await client.put(f"{API}/shared-accounts/{hr['id']}", json={"responsible_ids": [999999]}, headers=h)).status_code == 400

    # Several accounts at once: add, or replace.
    ids = [hr["id"], sales["id"]]
    r = await client.post(f"{API}/shared-accounts/hand-over", json={"ids": ids, "responsible_ids": [emps["Alice"]], "replace": False}, headers=h)
    assert r.json() == {"updated": 2}, r.text
    assert await who(hr["id"]) == ["Alice", "Bob"] and await who(sales["id"]) == ["Alice"]

    # Alice leaves without naming anyone: Bob still has HR, Sales shows that nobody active is left.
    r = await client.post(f"{API}/employees/{emps['Alice']}/offboard", json={"effective_date": TODAY}, headers=h)
    assert r.status_code == 200 and r.json()["shared_accounts_handed_over"] == 0, r.text
    assert await who(hr["id"]) == ["Bob"] and await who(sales["id"]) == ["Alice"]
    # Someone who left cannot be given an account, but stays on one they are already on.
    assert (await client.put(f"{API}/shared-accounts/{hr['id']}", json={"responsible_ids": [emps["Alice"]]}, headers=h)).status_code == 400
    r = await client.put(f"{API}/shared-accounts/{sales['id']}", json={"responsible_ids": [emps["Alice"], carol]}, headers=h)
    assert r.status_code == 200 and await who(sales["id"]) == ["Alice", "Carol"]

    # The successor takes Bob's place only; being on it already is fine.
    await client.put(f"{API}/shared-accounts/{hr['id']}", json={"responsible_ids": [emps["Bob"], carol]}, headers=h)
    r = await client.post(f"{API}/employees/{emps['Bob']}/offboard", json={"effective_date": TODAY, "hand_over_to": carol}, headers=h)
    assert r.json()["shared_accounts_handed_over"] == 1 and await who(hr["id"]) == ["Carol"]
    r = await client.post(f"{API}/shared-accounts/hand-over", json={"ids": ids, "responsible_ids": [carol]}, headers=h)
    assert await who(sales["id"]) == ["Carol"]
