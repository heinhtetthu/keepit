"""Who sees and manages which Telegram bot, and that a test message reaches one person only."""
from types import SimpleNamespace

import pytest

from app.services.notification import notification_service
from app.services.reminder import _may_change
from tests.test_access_matrix import _admin, _user

pytestmark = pytest.mark.asyncio(loop_scope="session")
BOTS = "/api/v1/reminders/bots"
RECIPIENTS = "/api/v1/reminders/recipients"


async def _add(client, headers, name, **more):
    return await client.post(BOTS, headers=headers, json={"name": name, "bot_token": f"1:{name}", **more})


async def _names(client, headers):
    r = await client.get(BOTS, headers=headers)
    assert r.status_code == 200, r.text
    return {b["name"]: b for b in r.json()}


async def test_editors_see_their_own_and_assigned_bots(client):
    h = await _admin(client)
    ann_id, ann = await _user(client, h, "ann", {"records": "editor"})
    ben_id, ben = await _user(client, h, "ben", {"records": "editor"})
    _, viewer = await _user(client, h, "vera", {"records": "viewer"})
    _, manager = await _user(client, h, "mia", {"records": "manager"})
    _, ws = await _user(client, h, "wanda", {"workspace_admin": True})

    office = (await _add(client, h, "Office")).json()["id"]
    own = await _add(client, ann, "Ann's")
    assert own.status_code == 201, own.text
    own = own.json()
    assert own["added_by"] == "Ann" and own["can_edit"] and own["can_delete"] and not own["can_share"]

    assert set(await _names(client, ann)) == {"Ann's"}
    assert await _names(client, ben) == {} and await _names(client, viewer) == {}
    for who in (h, manager, ws):
        assert set(await _names(client, who)) == {"Office", "Ann's"}
    assert (await _add(client, viewer, "Vera's")).status_code == 403

    # Someone else's bot does not exist for an Editor.
    assert (await client.put(f"{BOTS}/{own['id']}", headers=ben, json={"name": "Mine now"})).status_code == 404
    assert (await client.delete(f"{BOTS}/{office}", headers=ann)).status_code == 404

    # A manager shares it: visible, not changeable, and without saying who else sees it.
    r = await client.put(f"{BOTS}/{office}", headers=manager, json={"shared_with": [ben_id]})
    assert r.status_code == 200 and [p["id"] for p in r.json()["shared_with"]] == [ben_id], r.text
    shared = (await _names(client, ben))["Office"]
    assert not shared["can_edit"] and not shared["can_delete"] and shared["shared_with"] == []
    assert (await client.put(f"{BOTS}/{office}", headers=ben, json={"name": "Mine now"})).status_code == 403
    assert (await client.delete(f"{BOTS}/{office}", headers=ben)).status_code == 403

    # Editors manage their own bot, but do not decide who sees bots.
    assert (await client.put(f"{BOTS}/{own['id']}", headers=ann, json={"name": "Ann's bot", "active": False})).json()["name"] == "Ann's bot"
    assert (await client.put(f"{BOTS}/{own['id']}", headers=ann, json={"shared_with": [ben_id]})).status_code == 403
    assert (await _add(client, ann, "Another", shared_with=[ben_id])).status_code == 403
    assert (await client.put(f"{BOTS}/{office}", headers=h, json={"shared_with": [999999]})).status_code == 400

    # Connected to their own Telegram account counts as assigned; other bots stay unnamed on recipients.
    club = (await _add(client, h, "Club")).json()["id"]
    r = await client.post(RECIPIENTS, headers=h, json={"display_name": "Ann", "telegram_chat_id": "71", "telegram_bot_ids": [club], "user_id": ann_id})
    assert r.status_code == 201, r.text
    bens = (await client.post(RECIPIENTS, headers=h, json={"display_name": "Ben", "telegram_chat_id": "72",
                                                           "telegram_bot_ids": [club, office], "user_id": ben_id})).json()["id"]
    assert set(await _names(client, ann)) == {"Ann's bot", "Club"}
    seen = {r["display_name"]: r["telegram_bot_names"] for r in (await client.get(RECIPIENTS, headers=ann)).json()}
    assert seen == {"Ann": ["Club"], "Ben": ["Club"]}

    # Unsharing hides it again.
    assert (await client.put(f"{BOTS}/{office}", headers=h, json={"shared_with": []})).json()["shared_with"] == []
    assert "Office" in await _names(client, ben)  # still connected to Ben's own Telegram account
    await client.put(f"{RECIPIENTS}/{bens}", headers=h, json={"telegram_bot_ids": [club]})
    assert set(await _names(client, ben)) == {"Club"}
    assert (await client.delete(f"{BOTS}/{own['id']}", headers=ann)).status_code == 204
    assert (await client.delete(f"{BOTS}/{office}", headers=manager)).status_code == 204


def test_someone_who_is_no_longer_an_editor_cannot_manage_their_bot():
    bot = SimpleNamespace(created_by=5)
    for permissions, may in (({"bot.create"}, True), ({"notification.view"}, False), ({"reminder.edit"}, True)):
        assert _may_change(SimpleNamespace(id=5, is_superuser=False, permissions=permissions), bot, "reminder.edit") is may
    assert not _may_change(SimpleNamespace(id=6, is_superuser=False, permissions={"bot.create"}), bot, "reminder.edit")


async def test_send_test_reaches_only_that_recipient(client, monkeypatch):
    h = await _admin(client)
    bot = (await _add(client, h, "Tester")).json()["id"]
    uid, _ = await _user(client, h, "rita", {"records": "viewer"})
    ids = [(await client.post(RECIPIENTS, headers=h, json={"display_name": f"R{n}", "telegram_chat_id": f"80{n}",
                                                           "telegram_bot_ids": [bot], "user_id": uid})).json()["id"] for n in range(3)]
    sent = []

    async def send(provider, chat_id, message, bot_token=None):
        sent.append(chat_id)
        return True, None
    monkeypatch.setattr(notification_service, "send", send)
    r = await client.post(f"{RECIPIENTS}/{ids[1]}/test", headers=h)
    assert r.json()["success"] is True and sent == ["801"]
