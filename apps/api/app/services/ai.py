"""AI client for the assistant chat.

Talks to any OpenAI-compatible /chat/completions endpoint. Config comes from
Settings > AI (system_settings: ai_provider, ai_base_url [custom only],
ai_model, ai_api_key [encrypted]) and falls back to the AI_* environment
variables. Named providers always use the fixed base URL in PROVIDERS, so a
stored provider id can never point requests at another host.
"""
import json
import re
import time
from dataclasses import dataclass

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import AppException
from app.models.settings import SystemSetting


CUSTOM = "custom"

# Fixed, OpenAI-compatible endpoints. "models" are the recommended, current chat
# models (checked against each provider's model page, Dec 2026). They lead the
# list and are the fallback when the live /models call is unavailable (no key
# yet, provider down); with a key the full live list is shown after them.
MODELS_CHECKED = "2026-12-18"
PROVIDERS: dict[str, dict] = {
    "openai": {"label": "OpenAI (ChatGPT)", "base_url": "https://api.openai.com/v1",
               "models": ["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6.1-terra", "gpt-6-luna", "gpt-5.6-sol", "gpt-5.6-terra",
                          "gpt-5.6-luna", "gpt-5.5", "gpt-5.5-pro", "gpt-5.4", "gpt-5.4-mini"]},
    "gemini": {"label": "Google Gemini", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
               "models": ["gemini-4-carbon", "gemini-4-neon", "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash",
                          "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.1-pro-preview"]},
    "anthropic": {"label": "Anthropic Claude", "base_url": "https://api.anthropic.com/v1",
                  "models": ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"]},
    "xai": {"label": "xAI Grok", "base_url": "https://api.x.ai/v1",
            "models": ["grok-4.7", "grok-4.6", "grok-4.5", "grok-4.3", "grok-4.20-0309-reasoning", "grok-4.20-0309-non-reasoning"]},
    "mistral": {"label": "Mistral", "base_url": "https://api.mistral.ai/v1",
                "models": ["mistral-large-latest", "mistral-small-latest"]},
    "deepseek": {"label": "DeepSeek", "base_url": "https://api.deepseek.com/v1",
                 "models": ["deepseek-v4-pro", "deepseek-flash"]},
    "groq": {"label": "Groq", "base_url": "https://api.groq.com/openai/v1",
             "models": ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "llama-3.3-70b-versatile", "llama-3.1-8b-instant", "qwen/qwen3.8-27b"]},
    "openrouter": {"label": "OpenRouter", "base_url": "https://openrouter.ai/api/v1", "public_models": True,
                   "models": ["openai/gpt-6.3-astra", "anthropic/claude-sonnet-5.5", "google/gemini-4-neon", "x-ai/grok-4.7",
                              "deepseek/deepseek-v4-pro", "mistralai/mistral-large-latest"]},
}

# Model ids that are not chat models (images, audio, embeddings, moderation...).
NON_CHAT = re.compile(r"embed|whisper|tts|transcri|audio|realtime|dall-e|image|imagen|veo|video|moderation|guard|safeguard|"
                      r"babbage|davinci|search|similarity|edit|sora|-live|voice|music|lyria|aqa|computer-use|rerank|ocr", re.I)


def provider_catalogue() -> list[dict]:
    items = [{"id": k, "label": v["label"], "base_url": v["base_url"], "models": v["models"]} for k, v in PROVIDERS.items()]
    return items + [{"id": CUSTOM, "label": "Custom (OpenAI-compatible)", "base_url": "", "models": []}]


def provider_for_url(base_url: str) -> str:
    url = (base_url or "").rstrip("/")
    return next((k for k, v in PROVIDERS.items() if v["base_url"] == url), CUSTOM)


@dataclass
class AIConfig:
    base_url: str
    api_key: str
    model: str
    provider: str = CUSTOM

    @property
    def ready(self) -> bool:
        return bool(self.base_url and self.api_key and self.model)


def env_ai_config() -> AIConfig:
    s = get_settings()
    base_url = (s.AI_BASE_URL or "").rstrip("/")
    return AIConfig(base_url=base_url, api_key=s.AI_API_KEY or s.OPENAI_API_KEY,
                    model=s.AI_MODEL or s.OPENAI_MODEL, provider=provider_for_url(base_url))


_AI_KEYS = ("ai_provider", "ai_base_url", "ai_model", "ai_api_key")


async def _support_visit(db: AsyncSession) -> bool:
    """Is a Keepit platform admin visiting this workspace as support?"""
    from app.models.user import User
    uid = (db.sync_session.info.get("rls") or {}).get("user_id")
    if not uid:
        return False
    return bool(await db.scalar(select(User.support_for_id).where(User.id == uid)))


async def get_ai_config(db: AsyncSession, *, own: bool = False) -> AIConfig:
    """The AI provider to use. A support visit uses Keepit's own keys (set in the console),
    so staff testing never spends a customer's AI credits. `own=True` reads the
    workspace's saved settings as they are (for its settings page)."""
    from app.db.session import current_workspace_id
    from app.services.identity import system_scope
    s = get_settings()
    async def read(ws_id):
        return dict((await db.execute(select(SystemSetting.key, SystemSetting.value).where(
            SystemSetting.workspace_id == ws_id, SystemSetting.key.in_(_AI_KEYS)))).all())
    if not own and await _support_visit(db):
        from app.api.deps import staff_workspace_id
        async with system_scope(db):
            rows = await read(await staff_workspace_id(db))
    else:
        rows = await read(current_workspace_id(db))
    api_key = ""
    if rows.get("ai_api_key"):
        from app.services.encryption import decrypt as decrypt_text
        api_key = decrypt_text(rows["ai_api_key"])
    provider = rows.get("ai_provider") or ""
    if provider in PROVIDERS:
        base_url = PROVIDERS[provider]["base_url"]
    else:
        base_url = (rows.get("ai_base_url") or s.AI_BASE_URL or "").rstrip("/")
        provider = provider_for_url(base_url) if not provider else CUSTOM
    # The server's own key only ever goes to the server's own provider, never to an address a workspace typed in.
    env = env_ai_config()
    return AIConfig(
        base_url=base_url,
        api_key=api_key or (env.api_key if base_url and base_url == env.base_url else ""),
        model=rows.get("ai_model") or s.AI_MODEL or s.OPENAI_MODEL,
        provider=provider,
    )


def _auth_headers(cfg: AIConfig) -> dict:
    headers = {"Authorization": f"Bearer {cfg.api_key}"}
    if cfg.provider == "anthropic":  # the native /models listing wants these
        headers |= {"x-api-key": cfg.api_key, "anthropic-version": "2023-06-01"}
    return headers


def _order(ids: list[str], recommended: list[str]) -> list[str]:
    """Recommended models first (in their order), then everything else A to Z."""
    rest = sorted((m for m in ids if m not in recommended), key=str.lower)
    return [m for m in recommended if m in ids] + rest


async def list_models(cfg: AIConfig, *, timeout: float = 8) -> dict:
    """Live chat model ids from the provider's /models endpoint, else the recommended list.

    Only ever called with a fixed provider URL or a base URL that passed the
    settings validation. Redirects are not followed and provider error bodies
    are never echoed back."""
    meta = PROVIDERS.get(cfg.provider, {})
    static = meta.get("models", [])
    public = meta.get("public_models", False)
    if not cfg.base_url or not (cfg.api_key or public):
        return {"models": static, "recommended": static, "source": "static", "message": "Add an API key to load every model your key can use."}
    try:
        ids: list[str] = []
        url = f"{cfg.base_url}/models"
        params: dict = {"limit": 1000} if cfg.provider == "anthropic" else {}
        headers = _auth_headers(cfg) if cfg.api_key else {}
        async with httpx.AsyncClient(timeout=httpx.Timeout(timeout, connect=5), follow_redirects=False) as client:
            for _ in range(10):  # follow pagination (Anthropic: has_more / last_id)
                r = await client.get(url, headers=headers, params=params)
                r.raise_for_status()
                data = r.json()
                items = data.get("data", data.get("models", [])) if isinstance(data, dict) else data
                for item in items if isinstance(items, list) else []:
                    mid = item.get("id") or item.get("name") if isinstance(item, dict) else item
                    if isinstance(mid, str) and mid.strip():
                        mid = mid.strip().removeprefix("models/")
                        if len(mid) <= 200 and mid not in ids and not NON_CHAT.search(mid):
                            ids.append(mid)
                if not (isinstance(data, dict) and data.get("has_more") and data.get("last_id")):
                    break
                params = {**params, "after_id": data["last_id"]}
        if not ids:
            raise ValueError("empty list")
        present = [m for m in static if m in ids]
        return {"models": _order(ids, static)[:1000], "recommended": present, "source": "live", "message": None}
    except httpx.HTTPStatusError as exc:
        message = _map_error(exc).detail["error"]["message"]
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
        message = "Could not load the live model list."
    return {"models": static, "recommended": static, "source": "static", "message": message + " Showing recommended models."}


async def test_connection(cfg: AIConfig) -> dict:
    started = time.monotonic()
    try:
        await chat_completion(cfg, [{"role": "user", "content": "Reply with the single word OK."}], max_tokens=16, timeout=20)
    except AppException as exc:
        return {"ok": False, "message": exc.detail["error"]["message"]}
    return {"ok": True, "message": f"Connected to {cfg.model}.", "latency_ms": int((time.monotonic() - started) * 1000)}


def _map_error(exc: httpx.HTTPStatusError) -> AppException:
    code = exc.response.status_code
    try:
        err = exc.response.json().get("error") or {}
    except (ValueError, AttributeError):
        err = {}
    err = err if isinstance(err, dict) else {}
    if code == 429:
        if err.get("type") == "insufficient_quota" or err.get("code") in {"insufficient_quota", "credit_balance_exhausted"}:
            return AppException("AI_CREDITS_EXHAUSTED", "The AI provider's credits are exhausted. Ask your administrator to check billing.", 503)
        return AppException("AI_PROVIDER_RATE_LIMIT", "The AI provider is rate-limiting requests. Please try again shortly.", 429)
    if code == 401:
        return AppException("AI_KEY_REJECTED", "The AI provider rejected the configured API key.", 503)
    if code in (403, 404):
        return AppException("AI_MODEL_UNAVAILABLE", "The configured AI model is unavailable.", 503)
    return AppException("AI_UNAVAILABLE", "The AI provider could not reply. Please try again shortly.", 503)


async def chat_completion(cfg: AIConfig, messages: list[dict], *, json_mode: bool = False,
                          max_tokens: int = 1500, timeout: float = 60) -> str:
    if not cfg.ready:
        raise AppException("AI_NOT_CONFIGURED", "AI is not configured. A System Admin can set it up in Settings > Assistant.", 503)
    body: dict = {"model": cfg.model, "messages": messages, "max_tokens": max_tokens, "temperature": 0}
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
            r = await client.post(f"{cfg.base_url}/chat/completions", json=body,
                                  headers={"Authorization": f"Bearer {cfg.api_key}"})
            if r.status_code == 400 and any(w in r.text for w in ("max_tokens", "temperature")):
                # Reasoning models (for example gpt-5) want max_completion_tokens and the default temperature.
                body.pop("temperature", None)
                body["max_completion_tokens"] = max(body.pop("max_tokens"), 1024)
                r = await client.post(f"{cfg.base_url}/chat/completions", json=body,
                                      headers={"Authorization": f"Bearer {cfg.api_key}"})
            r.raise_for_status()
            content = r.json()["choices"][0]["message"]["content"]
    except httpx.HTTPStatusError as exc:
        raise _map_error(exc)
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError):
        # Provider bodies can echo submitted content: never return or log them.
        raise AppException("AI_UNAVAILABLE", "The AI provider could not reply. Please try again shortly.", 503)
    if isinstance(content, list):  # some providers return content parts
        content = "".join(p.get("text", "") for p in content if isinstance(p, dict))
    if not (content or "").strip():
        raise AppException("AI_UNAVAILABLE", "The AI provider returned an empty reply.", 503)
    return content


def parse_json_reply(text: str) -> dict:
    t = text.strip()
    if t.startswith("```"):
        t = t.split("\n", 1)[1] if "\n" in t else t
        t = t.rsplit("```", 1)[0]
    start, end = t.find("{"), t.rfind("}")
    if start == -1 or end == -1:
        raise ValueError("No JSON object in reply")
    return json.loads(t[start:end + 1])
