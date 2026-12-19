import time
from urllib.parse import parse_qs, urlparse

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

pytestmark = pytest.mark.asyncio(loop_scope="session")

TENANT = "11111111-2222-3333-4444-555555555555"
CLIENT = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
ISSUER = f"https://login.microsoftonline.com/{TENANT}/v2.0"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER = rsa.generate_private_key(public_exponent=65537, key_size=2048)


async def _admin(client):
    r = await client.post("/api/v1/auth/login", json={"identifier": "admin@example.com", "password": "admin12345"})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _patch(monkeypatch, claims, key=KEY):
    from app.services import sso

    async def discover(tenant):
        base = f"https://login.microsoftonline.com/{TENANT}/oauth2/v2.0"
        return {"authorization_endpoint": f"{base}/authorize", "token_endpoint": f"{base}/token",
                "jwks_uri": f"https://login.microsoftonline.com/{TENANT}/discovery/v2.0/keys", "issuer": ISSUER}

    async def exchange(endpoint, cfg, code, verifier):
        assert code == "good-code" and verifier and cfg.client_secret == "s3cret-value"
        return {"id_token": jwt.encode(claims(), key, algorithm="RS256")}
    monkeypatch.setattr(sso, "discover", discover)
    monkeypatch.setattr(sso, "exchange_code", exchange)
    monkeypatch.setattr(sso, "signing_key", lambda uri, token: KEY.public_key())


async def test_microsoft_sign_in(client, monkeypatch):
    h = await _admin(client)
    assert (await client.get("/api/v1/auth/sso/status")).json() == {"microsoft": False}
    assert (await client.put("/api/v1/settings/sso", json={"enabled": True, "tenant_id": "common", "client_id": CLIENT}, headers=h)).status_code == 400
    assert (await client.put("/api/v1/settings/sso", json={"enabled": True, "tenant_id": TENANT, "client_id": CLIENT}, headers=h)).status_code == 400
    saved = await client.put("/api/v1/settings/sso", json={"enabled": True, "tenant_id": TENANT, "client_id": CLIENT, "client_secret": "s3cret-value"}, headers=h)
    assert saved.status_code == 200 and saved.json()["ready"] and "s3cret" not in saved.text
    assert saved.json()["redirect_uri"].endswith("/api/v1/auth/sso/microsoft/callback")
    assert (await client.get("/api/v1/auth/sso/status")).json() == {"microsoft": True}

    holder = {}

    def claims(email="admin@example.com", nonce=None, aud=CLIENT):
        now = int(time.time())
        return {"iss": ISSUER, "aud": aud, "exp": now + 600, "iat": now, "nbf": now, "tid": TENANT,
                "nonce": nonce or holder["nonce"], "preferred_username": email, "name": "Admin"}

    # The nonce comes from the start step, so capture it from the authorize URL first.
    async def go(**kw):
        start = await client.get("/api/v1/auth/sso/microsoft/start", params={"email": "admin@example.com"}, follow_redirects=False)
        q = parse_qs(urlparse(start.headers["location"]).query)
        holder["nonce"] = q["nonce"][0]
        return await client.get("/api/v1/auth/sso/microsoft/callback", params={"code": "good-code", "state": kw.get("state", q["state"][0])},
                                follow_redirects=False)

    _patch(monkeypatch, lambda: claims())
    ok = await go()
    assert ok.status_code == 303 and ok.headers["location"].endswith("/login?sso=done"), ok.headers.get("location")
    assert "renewly_refresh=" in ok.headers.get("set-cookie", "")
    refreshed = await client.post("/api/v1/auth/refresh", json={})
    assert refreshed.status_code == 200 and refreshed.json()["access_token"]

    bad_state = await go(state="forged")
    assert "sso_error=" in bad_state.headers["location"]
    _patch(monkeypatch, lambda: claims(nonce="other-nonce"))
    assert "sso_error=" in (await go()).headers["location"]
    _patch(monkeypatch, lambda: claims(), key=OTHER)  # signed by someone else
    assert "could%20not%20be%20verified" in (await go()).headers["location"]
    _patch(monkeypatch, lambda: claims(email="stranger@elsewhere.com"))
    assert "no%20active%20Keepit%20account" in (await go()).headers["location"]
    no_cookie = await client.get("/api/v1/auth/sso/microsoft/callback", params={"code": "good-code", "state": "x"},
                                 cookies={"keepit_sso": ""}, follow_redirects=False)
    assert "sso_error=" in no_cookie.headers["location"]


async def test_microsoft_sign_in_finds_each_persons_own_workspace(client, monkeypatch):
    """Two workspaces, two tenants: the email picks the workspace, and its own tenant signs them in."""
    from app.services import sso
    h = await _admin(client)
    saved = await client.put("/api/v1/settings/sso", json={"enabled": True, "tenant_id": TENANT, "client_id": CLIENT, "client_secret": "s3cret-value"}, headers=h)
    assert saved.status_code == 200
    # No email: asked to type it first. Unknown email or a workspace without Microsoft sign-in: a plain refusal.
    r = await client.get("/api/v1/auth/sso/microsoft/start", follow_redirects=False)
    assert "Enter%20your%20work%20email" in r.headers["location"]
    r = await client.get("/api/v1/auth/sso/microsoft/start", params={"email": "nobody@nowhere.example.com"}, follow_redirects=False)
    assert "not%20set%20up%20for%20this%20email" in r.headers["location"]
    seen = {}

    async def discover(tenant_id):
        seen["tenant"] = tenant_id
        return {"authorization_endpoint": "https://login.microsoftonline.com/x/oauth2/v2.0/authorize", "token_endpoint": "t", "jwks_uri": "j", "issuer": ISSUER}
    monkeypatch.setattr(sso, "discover", discover)
    r = await client.get("/api/v1/auth/sso/microsoft/start", params={"email": "Admin@Example.com"}, follow_redirects=False)
    assert r.headers["location"].startswith("https://login.microsoftonline.com/") and seen["tenant"] == TENANT
    r = await client.get("/api/v1/auth/sso/microsoft/start", params={"workspace": "demo"}, follow_redirects=False)
    assert r.headers["location"].startswith("https://login.microsoftonline.com/")
