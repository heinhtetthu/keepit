import pytest
from datetime import date, timedelta

pytestmark = pytest.mark.asyncio(loop_scope="session")
TODAY = date.today()


async def _h(client):
    r = await client.post("/api/v1/auth/login", json={"identifier": "admin@example.com", "password": "admin12345"})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _upload(client, h, name, data, mime, category="Invoice"):
    r = await client.post("/api/v1/documents", headers=h, files={"file": (name, data, mime)}, data={"category": category})
    assert r.status_code == 201, r.text
    return r.json()


async def test_dashboard_search_settings_and_digest(client, monkeypatch):
    h = await _h(client)
    emp = (await client.post("/api/v1/employees", json={"name": "Hla Hla", "business_units": ["Finance"]}, headers=h)).json()
    await client.post("/api/v1/assets", json={"asset_type": "Monitor", "brand": "LG", "serial_number": "MON-9",
                                              "purchase_date": (TODAY - timedelta(days=800)).isoformat(),
                                              "warranty_end_date": (TODAY + timedelta(days=10)).isoformat(),
                                              "employee_id": emp["id"]}, headers=h)
    dash = (await client.get("/api/v1/dashboard/assets", headers=h)).json()
    assert dash["total"] == 1 and dash["by_business_unit"] == [{"name": "Finance", "count": 1}]
    assert dash["by_age"] == {"1-3 yrs": 1} and dash["warranty_expiring_60d"] == 1
    found = (await client.get("/api/v1/search/all", params={"q": "mon-9"}, headers=h)).json()["results"]
    assert any(r["kind"] == "asset" for r in found)
    found = (await client.get("/api/v1/search/all", params={"q": "hla"}, headers=h)).json()["results"]
    assert any(r["kind"] == "employee" for r in found)
    cur = await client.put("/api/v1/settings/currency", json={"default_currency": "mmk", "rates": {"usd": 2100}}, headers=h)
    assert cur.json()["default_currency"] == "MMK" and cur.json()["rates"] == {"USD": 2100.0}
    stamp = cur.json()["rates_updated_at"]["USD"]
    cur = await client.put("/api/v1/settings/currency", json={"default_currency": "MMK", "rates": {"USD": 2100, "THB": 60, "MMK": 1}}, headers=h)
    assert cur.json()["rates"] == {"USD": 2100.0, "THB": 60.0}  # a rate for the base itself is dropped
    assert cur.json()["rates_updated_at"]["USD"] == stamp and "THB" in cur.json()["rates_updated_at"]
    assert (await client.get("/api/v1/settings/currency", headers=h)).json()["rates_updated_at"]["THB"]
    assert (await client.put("/api/v1/settings/currency", json={"default_currency": "MMK", "rates": {"USD": 0}}, headers=h)).status_code in (400, 422)
    ai = await client.put("/api/v1/settings/ai", json={"base_url": "https://llm.example/v1", "model": "m", "api_key": "secret"}, headers=h)
    assert ai.status_code == 200 and ai.json()["has_key"] and "secret" not in ai.text
    preview = (await client.post("/api/v1/settings/asset-alerts/preview", headers=h)).json()["message"]
    assert "LG" in preview and "Warranties ending" in preview
    answer = (await client.post("/api/v1/help/chat", json={"messages": [{"role": "user", "content": "Which warranties expire soon?"}]}, headers=h)).json()
    assert "MON-9" in answer["answer"]


async def test_branding(client):
    h = await _h(client)
    pub = (await client.get("/api/v1/branding")).json()  # public, used by the sign-in page
    assert pub["primary_color"] == "#3287f0" and pub["logo_url"] is None and pub["app_name"]
    assert (await client.put("/api/v1/settings/branding", json={"primary_color": "blue"}, headers=h)).status_code == 422
    assert (await client.put("/api/v1/settings/branding", json={"primary_color": "#7C3AED"}, headers=h)).json()["primary_color"] == "#7c3aed"
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 64
    up = await client.put("/api/v1/settings/branding/logo", headers=h, files={"file": ("logo.png", png, "image/png")})
    assert up.status_code == 200 and up.json()["logo_url"].startswith("/api/v1/branding/logo?v=")
    img = await client.get(up.json()["logo_url"])  # the link names the workspace; unnamed means Keepit's own
    assert img.content == png and "sandbox" in img.headers["content-security-policy"]
    bad = await client.put("/api/v1/settings/branding/favicon", headers=h, files={"file": ("x.svg", b"<svg onload=alert(1)>", "image/svg+xml")})
    assert bad.status_code == 400
    assert (await client.put("/api/v1/settings/branding/logo", files={"file": ("l.png", png, "image/png")})).status_code == 401
    assert (await client.delete("/api/v1/settings/branding/logo", headers=h)).json()["logo_url"] is None


async def test_ai_provider_settings_models_and_test(client, monkeypatch):
    from app.services import ai
    h = await _h(client)
    providers = (await client.get("/api/v1/settings/ai/providers", headers=h)).json()
    ids = [p["id"] for p in providers]
    assert ids[-1] == "custom" and {"openai", "gemini", "anthropic", "xai", "mistral", "deepseek", "groq", "openrouter"} <= set(ids)
    anthropic = next(p for p in providers if p["id"] == "anthropic")
    assert anthropic["base_url"] == "https://api.anthropic.com/v1" and "claude-opus-5-5" in anthropic["models"]

    # A named provider always uses its fixed URL, whatever base_url says.
    saved = (await client.put("/api/v1/settings/ai", json={"provider": "groq", "base_url": "https://evil.example", "model": "llama-3.3-70b-versatile",
                                                            "api_key": "gsk-secret"}, headers=h))
    assert saved.status_code == 200 and "gsk-secret" not in saved.text
    assert saved.json()["provider"] == "groq" and saved.json()["base_url"] == "https://api.groq.com/openai/v1" and saved.json()["has_key"]
    assert (await client.put("/api/v1/settings/ai", json={"provider": "nope", "model": "m"}, headers=h)).status_code in (400, 422)
    bad = await client.put("/api/v1/settings/ai", json={"provider": "custom", "base_url": "http://10.0.0.5/v1", "model": "m"}, headers=h)
    assert bad.status_code in (400, 422)

    calls = []

    class FakeResponse:
        def __init__(self, status, payload):
            self.status_code, self._payload, self.text = status, payload, ""
            self.request = None

        def json(self):
            return self._payload

        def raise_for_status(self):
            if self.status_code >= 400:
                import httpx
                raise httpx.HTTPStatusError("x", request=httpx.Request("GET", "https://x"), response=httpx.Response(self.status_code, json={}))

    class FakeClient:
        def __init__(self, *a, **kw):
            assert kw.get("follow_redirects") is False

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers, params=None):
            calls.append((url, headers.get("Authorization")))
            if headers.get("Authorization") == "Bearer bad":
                return FakeResponse(401, {})
            if "anthropic" in url and not (params or {}).get("after_id"):
                assert params["limit"] == 1000
                return FakeResponse(200, {"data": [{"id": "claude-sonnet-5-5"}], "has_more": True, "last_id": "x"})
            if "anthropic" in url:
                return FakeResponse(200, {"data": [{"id": "claude-opus-5-5"}, {"id": "claude-old"}], "has_more": False})
            return FakeResponse(200, {"data": [{"id": "models/llama-b"}, {"id": "llama-a"}, {"id": "whisper-large-v3"},
                                               {"id": "llama-3.3-70b-versatile"}, {"id": "text-embedding-3"}]})

        async def post(self, url, json, headers):
            calls.append((url, headers["Authorization"]))
            return FakeResponse(200, {"choices": [{"message": {"content": "OK"}}]})

    monkeypatch.setattr(ai.httpx, "AsyncClient", FakeClient)
    live = (await client.post("/api/v1/settings/ai/models", json={}, headers=h)).json()
    # Recommended first, then the rest A to Z; audio and embedding models are left out.
    assert live == {"models": ["llama-3.3-70b-versatile", "llama-a", "llama-b"], "recommended": ["llama-3.3-70b-versatile"], "source": "live", "message": None}
    assert calls[-1] == ("https://api.groq.com/openai/v1/models", "Bearer gsk-secret")
    # A just-pasted key for another provider is used without saving it.
    pasted = (await client.post("/api/v1/settings/ai/models", json={"provider": "mistral", "api_key": "bad"}, headers=h)).json()
    assert pasted["source"] == "static" and "mistral-large-latest" in pasted["models"] and "rejected" in pasted["message"]
    assert calls[-1][0] == "https://api.mistral.ai/v1/models"
    claude = (await client.post("/api/v1/settings/ai/models", json={"provider": "anthropic", "api_key": "sk-ant"}, headers=h)).json()
    assert claude["models"] == ["claude-opus-5-5", "claude-sonnet-5-5", "claude-old"]  # both pages read
    ok = (await client.post("/api/v1/settings/ai/test", json={"model": "llama-a"}, headers=h)).json()
    assert ok["ok"] and "llama-a" in ok["message"] and calls[-1][0] == "https://api.groq.com/openai/v1/chat/completions"

    # Custom keeps its own base URL; the old shape without provider still works.
    custom = (await client.put("/api/v1/settings/ai", json={"base_url": "https://llm.example/v1/", "model": "m"}, headers=h)).json()
    assert not custom["has_key"]  # the key saved for Groq is not carried over to another address
    custom = (await client.put("/api/v1/settings/ai", json={"base_url": "https://llm.example/v1/", "model": "m", "api_key": "llm-secret"}, headers=h)).json()
    assert custom["provider"] == "custom" and custom["base_url"] == "https://llm.example/v1" and custom["has_key"]
    await client.post("/api/v1/settings/ai/models", json={}, headers=h)
    assert calls[-1] == ("https://llm.example/v1/models", "Bearer llm-secret")
    cleared = (await client.put("/api/v1/settings/ai", json={"provider": "openai", "model": "gpt-6-luna", "api_key": ""}, headers=h)).json()
    assert cleared["provider"] == "openai" and cleared["base_url"] == "https://api.openai.com/v1"
    assert (await client.post("/api/v1/settings/ai/models", json={}, headers=h)).json()["source"] in ("static", "live")


async def test_exchange_rate_history(client):
    r = await client.post("/api/v1/auth/login", json={"identifier": "admin@example.com", "password": "admin12345"})
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    await client.put("/api/v1/settings/currency", json={"default_currency": "MMK", "rates": {}}, headers=h)
    from datetime import date, timedelta
    d0 = date.today() - timedelta(days=10)
    for i, rate in enumerate([2100, 2150, 2200]):
        res = await client.post("/api/v1/settings/exchange-rates", json={"currency": "usd", "rate": rate, "rate_date": (d0 + timedelta(days=i)).isoformat()}, headers=h)
        assert res.status_code == 201, res.text
    hist = (await client.get("/api/v1/settings/exchange-rates", headers=h)).json()
    assert hist["base_currency"] == "MMK" and [x["rate"] for x in hist["items"]] == [2200, 2150, 2100]
    assert (await client.get("/api/v1/settings/currency", headers=h)).json()["rates"] == {"USD": 2200.0}
    on = (await client.get("/api/v1/settings/exchange-rates", params={"on": (d0 + timedelta(days=1)).isoformat()}, headers=h)).json()
    assert on["items"][0]["rate"] == 2150
    # Same day again corrects the entry instead of adding one.
    await client.post("/api/v1/settings/exchange-rates", json={"currency": "USD", "rate": 2210, "rate_date": (d0 + timedelta(days=2)).isoformat()}, headers=h)
    items = (await client.get("/api/v1/settings/exchange-rates", headers=h)).json()["items"]
    assert len(items) == 3 and items[0]["rate"] == 2210
    first = items[-1]["id"]
    assert (await client.patch(f"/api/v1/settings/exchange-rates/{first}", json={"rate": 2000, "note": "bank"}, headers=h)).json()["note"] == "bank"
    assert (await client.patch(f"/api/v1/settings/exchange-rates/{first}", json={"rate_date": items[0]["rate_date"]}, headers=h)).status_code == 400
    assert (await client.post("/api/v1/settings/exchange-rates", json={"currency": "MMK", "rate": 1, "rate_date": d0.isoformat()}, headers=h)).status_code == 400
    future = (date.today() + timedelta(days=3)).isoformat()
    assert (await client.post("/api/v1/settings/exchange-rates", json={"currency": "THB", "rate": 60, "rate_date": future}, headers=h)).status_code == 400
    assert (await client.delete(f"/api/v1/settings/exchange-rates/{first}", headers=h)).status_code == 204
    assert len((await client.get("/api/v1/settings/exchange-rates", headers=h)).json()["items"]) == 2


async def test_email_settings(client, monkeypatch):
    r = await client.post("/api/v1/auth/login", json={"identifier": "admin@example.com", "password": "admin12345"})
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert (await client.get("/api/v1/settings/email", headers=h)).json()["configured"] is False
    assert (await client.put("/api/v1/settings/email", json={"api_key": "sk-wrong", "from_email": "it@corp.com"}, headers=h)).status_code == 400
    assert (await client.put("/api/v1/settings/email", json={"api_key": "re_" + "x" * 20, "from_email": "not an email"}, headers=h)).status_code == 400
    key = "re_" + "k" * 24 + "WXYZ"
    saved = await client.put("/api/v1/settings/email", json={"api_key": key, "from_email": "Keepit <it@corp.com>"}, headers=h)
    assert saved.status_code == 200 and saved.json()["configured"] and saved.json()["key_hint"] == "...WXYZ" and key not in saved.text
    sent = []

    async def fake_deliver(cfg, to, subject, html, text):
        sent.append((cfg.api_key, cfg.from_email, to))
        return True, None
    monkeypatch.setattr("app.services.email.deliver", fake_deliver)
    test = (await client.post("/api/v1/settings/email/test", json={}, headers=h)).json()
    assert test["ok"] and sent == [(key, "Keepit <it@corp.com>", "admin@example.com")]
    # Keep the key when only the sender changes; remove it on request.
    assert (await client.put("/api/v1/settings/email", json={"from_email": "it@corp.com"}, headers=h)).json()["has_key"]
    assert (await client.put("/api/v1/settings/email", json={"from_email": "it@corp.com", "remove_key": True}, headers=h)).json()["has_key"] is False


async def test_system_checks(client):
    r = await client.post("/api/v1/auth/login", json={"identifier": "admin@example.com", "password": "admin12345"})
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    data = (await client.get("/api/v1/operations/checks", headers=h)).json()
    keys = {c["key"]: c for c in data["checks"]}
    assert {"database", "backups", "worker", "email", "telegram", "sso", "ai", "mfa"} <= set(keys)
    assert keys["database"]["status"] in ("ok", "fail") and keys["email"]["status"] == "off" and keys["email"]["link"] == "/settings/email"
    assert data["overall"] in ("fail", "warn")  # no backup or worker in tests
