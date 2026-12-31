"""Settings and summaries added by the merge: AI provider, currency and
exchange rates, asset alert digest, asset dashboard, unified search."""

from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, has_permission, require_permission, require_superuser, require_feature
from app.core.exceptions import NotFoundException, ValidationException
from app.db.session import get_db
from app.models.asset import Asset
from app.models.document import Document
from app.models.employee import Employee
from app.models.shared_account import SharedAccount
from app.models.settings import SystemSetting
from app.models.exchange_rate import ExchangeRate
from app.core.config import get_settings
from app.services.audit import log_audit
from app.services.texts import email_html, language_of, tr

router = APIRouter(tags=["workspace"])
DB = Depends(get_db, scope="function")


async def _get(db, key, default=None):
    return (await db.execute(select(SystemSetting.value).where(SystemSetting.key == key))).scalar_one_or_none() or default


async def _put(db, key, value, description):
    row = (await db.execute(select(SystemSetting).where(SystemSetting.key == key))).scalar_one_or_none()
    if value in (None, ""):
        if row:
            await db.delete(row)
        return
    if row:
        row.value = value
    else:
        db.add(SystemSetting(key=key, value=value, description=description))


# ---------------------------------------------------------------- AI provider
class AISettings(BaseModel):
    provider: str | None = Field(default=None, max_length=30, description="Provider id from /settings/ai/providers; omit to infer from base_url")
    base_url: str = Field(default="", max_length=300, description="Only used by the custom provider")
    model: str = Field(default="", max_length=200)
    api_key: str | None = Field(default=None, max_length=500, description="Omit to keep; empty string clears")


class AIProbe(BaseModel):
    provider: str | None = Field(default=None, max_length=30, description="Defaults to the saved provider")
    model: str | None = Field(default=None, max_length=200)
    api_key: str | None = Field(default=None, max_length=500, description="A just-pasted key; omit to use the saved key")


def _check_base_url(url: str) -> None:
    from urllib.parse import urlparse
    u = urlparse(url.strip())
    local = (u.hostname or "") in {"localhost", "127.0.0.1", "::1", "host.docker.internal", "ollama"}
    if u.scheme != "https" and not (u.scheme == "http" and local and get_settings().AI_ALLOW_LOCAL_PROVIDER):
        raise ValidationException("Use an https:// URL (set AI_ALLOW_LOCAL_PROVIDER=true to allow a local http model server)")
    if not u.hostname:
        raise ValidationException("Base URL needs a host name")


def _provider_id(provider: str | None, base_url: str) -> str:
    from app.services.ai import CUSTOM, PROVIDERS, provider_for_url
    if provider is None:
        return provider_for_url(base_url)
    provider = provider.strip().lower()
    if provider != CUSTOM and provider not in PROVIDERS:
        raise ValidationException("Unknown AI provider")
    return provider


@router.get("/settings/ai")
async def get_ai(db: AsyncSession = DB, user=Depends(require_superuser)):
    from app.services.ai import PROVIDERS, get_ai_config
    cfg = await get_ai_config(db, own=True)
    label = PROVIDERS.get(cfg.provider, {}).get("label", "Custom (OpenAI-compatible)")
    return {"provider": cfg.provider, "provider_label": label, "base_url": cfg.base_url, "model": cfg.model,
            "has_key": bool(cfg.api_key), "ready": cfg.ready}


@router.get("/settings/ai/providers")
async def ai_providers(user=Depends(require_superuser)):
    from app.services.ai import provider_catalogue
    return provider_catalogue()


@router.put("/settings/ai", dependencies=[Depends(require_feature("ai"))])
async def put_ai(data: AISettings, db: AsyncSession = DB, user=Depends(require_superuser)):
    from app.services.ai import CUSTOM, get_ai_config
    before = await get_ai_config(db, own=True)
    provider = _provider_id(data.provider, data.base_url)
    base_url = data.base_url.strip().rstrip("/") if provider == CUSTOM else ""
    if provider == CUSTOM and base_url:
        _check_base_url(base_url)
    await _put(db, "ai_provider", provider, "AI provider")
    await _put(db, "ai_base_url", base_url, "AI provider base URL (custom provider)")
    await _put(db, "ai_model", data.model.strip(), "AI model")
    if data.api_key is not None:
        from app.services.encryption import encrypt
        await _put(db, "ai_api_key", encrypt(data.api_key.strip()) if data.api_key.strip() else "", "AI API key (encrypted)")
    else:
        await db.flush()
        if (await get_ai_config(db, own=True)).base_url != before.base_url:
            # A saved key belongs to the provider it was entered for; it is not sent anywhere else.
            await _put(db, "ai_api_key", "", "AI API key (encrypted)")
    await log_audit(db, "settings.ai", "settings", None, "AI provider", new_values={"provider": provider, "base_url": base_url,
                    "model": data.model, "key_changed": data.api_key is not None}, user_id=user.id)
    return await get_ai(db, user)


async def _probe_config(db, data: AIProbe):
    """The saved config, overridden by the request. Named providers use their
    fixed URL; the custom provider only ever uses its saved, validated URL."""
    from app.services.ai import AIConfig, CUSTOM, PROVIDERS, get_ai_config
    saved = await get_ai_config(db, own=True)
    provider = _provider_id(data.provider, saved.base_url) if data.provider is not None else saved.provider
    if provider == CUSTOM:
        base_url = saved.base_url if saved.provider == CUSTOM else ""
        if base_url:
            _check_base_url(base_url)
    else:
        base_url = PROVIDERS[provider]["base_url"]
    key = (data.api_key or "").strip() or (saved.api_key if base_url == saved.base_url else "")
    return AIConfig(base_url=base_url, api_key=key, model=(data.model or "").strip() or saved.model, provider=provider)


@router.post("/settings/ai/models", dependencies=[Depends(require_feature("ai"))])
async def ai_models(data: AIProbe, db: AsyncSession = DB, user=Depends(require_superuser)):
    from app.services.ai import list_models
    cfg = await _probe_config(db, data)
    if not cfg.base_url:
        return {"models": [], "source": "static", "message": "Save a base URL for the custom provider first."}
    return await list_models(cfg)


@router.post("/settings/ai/test", dependencies=[Depends(require_feature("ai"))])
async def ai_test(data: AIProbe, db: AsyncSession = DB, user=Depends(require_superuser)):
    from app.services.ai import test_connection
    cfg = await _probe_config(db, data)
    if not cfg.ready:
        return {"ok": False, "message": "Choose a provider and model and add an API key first."}
    return await test_connection(cfg)


# ---------------------------------------------------------------- currency
# Rates are a daily history (exchange_rates): one row per currency per day,
# read as "1 <currency> = <rate> <base currency>". The current rate of a
# currency is its latest entry on or before today.
class CurrencySettings(BaseModel):
    default_currency: str = Field(min_length=3, max_length=10)
    rates: dict[str, float] = Field(default_factory=dict, description="Units of default currency per 1 unit of code")
    rates_updated_at: dict[str, str] | None = Field(default=None, description="Ignored on write; the server records when each rate changed")


class RateIn(BaseModel):
    currency: str = Field(min_length=3, max_length=10)
    rate: Decimal = Field(gt=0, max_digits=20, decimal_places=6)
    rate_date: date
    note: str | None = Field(default=None, max_length=500)


class RateUpdate(BaseModel):
    rate: Decimal | None = Field(default=None, gt=0, max_digits=20, decimal_places=6)
    rate_date: date | None = None
    note: str | None = Field(default=None, max_length=500)


def _today_local() -> date:
    from app.services.clock import today
    return today()


async def _default_currency(db) -> str:
    return (await _get(db, "default_currency", "USD") or "USD").upper()


async def _latest(db, base: str, on: date | None = None) -> dict[str, ExchangeRate]:
    """Latest entry per currency on or before `on` (default today)."""
    on = on or _today_local()
    rows = (await db.execute(select(ExchangeRate).where(ExchangeRate.base_currency == base, ExchangeRate.rate_date <= on)
                             .order_by(ExchangeRate.currency, ExchangeRate.rate_date.desc(), ExchangeRate.id.desc()))).scalars().all()
    out: dict[str, ExchangeRate] = {}
    for r in rows:
        out.setdefault(r.currency, r)
    return out


async def _currency_payload(db) -> dict:
    base = await _default_currency(db)
    latest = await _latest(db, base)
    return {"default_currency": base,
            "rates": {c: float(r.rate) for c, r in latest.items()},
            "rates_updated_at": {c: r.updated_at.isoformat(timespec="seconds") for c, r in latest.items()},
            "rates_date": {c: r.rate_date.isoformat() for c, r in latest.items()}}


def _rate_view(r: ExchangeRate, names: dict[int, str]) -> dict:
    return {"id": r.id, "currency": r.currency, "base_currency": r.base_currency, "rate": float(r.rate), "rate_date": r.rate_date.isoformat(),
            "note": r.note, "created_by": names.get(r.created_by) if r.created_by else None,
            "updated_at": r.updated_at.isoformat(timespec="seconds") if r.updated_at else None}


async def _upsert_rate(db, base: str, code: str, rate: Decimal, day: date, note: str | None, user_id: int) -> ExchangeRate:
    row = (await db.execute(select(ExchangeRate).where(ExchangeRate.currency == code, ExchangeRate.base_currency == base,
                                                       ExchangeRate.rate_date == day))).scalar_one_or_none()
    if row is None:
        row = ExchangeRate(currency=code, base_currency=base, rate=rate, rate_date=day, note=note, created_by=user_id)
        db.add(row)
    else:
        row.rate, row.note = rate, note if note is not None else row.note
    await db.flush()
    await db.refresh(row)
    return row


@router.get("/settings/currency")
async def get_currency(db: AsyncSession = DB, user=Depends(get_current_user)):
    return await _currency_payload(db)


@router.put("/settings/currency")
async def put_currency(data: CurrencySettings, db: AsyncSession = DB, user=Depends(require_permission("settings.edit"))):
    """Set the default currency and (optionally) today's rates. A currency left out of `rates`
    stops being tracked: its history for this base currency is removed."""
    default = data.default_currency.strip().upper()
    rates = {k.strip().upper()[:10]: float(v) for k, v in data.rates.items() if k.strip() and k.strip().upper() != default}
    if any(not v > 0 or v == float("inf") for v in rates.values()):
        raise ValidationException("Exchange rates must be positive")
    await _put(db, "default_currency", default, "Default currency")
    latest = await _latest(db, default)
    today = _today_local()
    for code, rate in rates.items():
        if code not in latest or float(latest[code].rate) != rate:
            await _upsert_rate(db, default, code, Decimal(str(rate)), today, None, user.id)
    for code in set(latest) - set(rates):
        for row in (await db.execute(select(ExchangeRate).where(ExchangeRate.currency == code, ExchangeRate.base_currency == default))).scalars():
            await db.delete(row)
    await db.flush()
    await log_audit(db, "settings.currency", "settings", None, "Currency", new_values={"default": default, "rates": rates}, user_id=user.id)
    return await _currency_payload(db)


@router.get("/settings/exchange-rates")
async def list_rates(currency: str | None = Query(None, max_length=200), date_from: date | None = None, date_to: date | None = None,
                     on: date | None = Query(None, description="Return the rate in effect on this date for each currency"),
                     db: AsyncSession = DB, user=Depends(get_current_user)):
    """Daily rate history for the current default currency, newest first."""
    from app.models.user import User
    base = await _default_currency(db)
    if on:
        rows = list((await _latest(db, base, on)).values())
    else:
        q = select(ExchangeRate).where(ExchangeRate.base_currency == base)
        codes = [c.strip().upper() for c in (currency or "").split(",") if c.strip()]
        if codes:
            q = q.where(ExchangeRate.currency.in_(codes))
        if date_from:
            q = q.where(ExchangeRate.rate_date >= date_from)
        if date_to:
            q = q.where(ExchangeRate.rate_date <= date_to)
        rows = (await db.execute(q.order_by(ExchangeRate.rate_date.desc(), ExchangeRate.currency).limit(5000))).scalars().all()
    ids = {r.created_by for r in rows if r.created_by}
    names = dict((await db.execute(select(User.id, User.name).where(User.id.in_(ids)))).all()) if ids else {}
    return {"base_currency": base, "items": [_rate_view(r, names) for r in rows]}


@router.post("/settings/exchange-rates", status_code=201)
async def record_rate(data: RateIn, db: AsyncSession = DB, user=Depends(require_permission("settings.edit"))):
    """Record (or correct) one currency's rate for one day."""
    base = await _default_currency(db)
    code = data.currency.strip().upper()
    if code == base:
        raise ValidationException(f"{code} is the default currency; its rate is always 1")
    if data.rate_date > _today_local():
        raise ValidationException("A rate can't be recorded for a future date")
    row = await _upsert_rate(db, base, code, data.rate, data.rate_date, (data.note or "").strip() or None, user.id)
    await log_audit(db, "settings.exchange_rate", "settings", row.id, f"{code} rate", user_id=user.id,
                    new_values={"currency": code, "rate": float(data.rate), "date": data.rate_date.isoformat(), "base": base})
    return _rate_view(row, {user.id: user.name})


@router.patch("/settings/exchange-rates/{rate_id}")
async def update_rate(rate_id: int, data: RateUpdate, db: AsyncSession = DB, user=Depends(require_permission("settings.edit"))):
    row = await db.get(ExchangeRate, rate_id)
    if row is None:
        raise NotFoundException("Exchange rate not found")
    old = {"rate": float(row.rate), "date": row.rate_date.isoformat(), "note": row.note}
    if data.rate_date and data.rate_date > _today_local():
        raise ValidationException("A rate can't be recorded for a future date")
    if data.rate_date and data.rate_date != row.rate_date:
        clash = (await db.execute(select(ExchangeRate.id).where(ExchangeRate.currency == row.currency, ExchangeRate.base_currency == row.base_currency,
                                                                ExchangeRate.rate_date == data.rate_date, ExchangeRate.id != row.id))).first()
        if clash:
            raise ValidationException(f"There is already a {row.currency} rate for {data.rate_date.isoformat()}")
        row.rate_date = data.rate_date
    if data.rate is not None:
        row.rate = data.rate
    if "note" in data.model_fields_set:
        row.note = (data.note or "").strip() or None
    await db.flush()
    await db.refresh(row)
    await log_audit(db, "settings.exchange_rate", "settings", row.id, f"{row.currency} rate", user_id=user.id, old_values=old,
                    new_values={"rate": float(row.rate), "date": row.rate_date.isoformat(), "note": row.note})
    return _rate_view(row, {})


@router.delete("/settings/exchange-rates/{rate_id}", status_code=204)
async def delete_rate(rate_id: int, db: AsyncSession = DB, user=Depends(require_permission("settings.edit"))):
    row = await db.get(ExchangeRate, rate_id)
    if row is None:
        raise NotFoundException("Exchange rate not found")
    await log_audit(db, "settings.exchange_rate_delete", "settings", row.id, f"{row.currency} rate", user_id=user.id,
                    old_values={"rate": float(row.rate), "date": row.rate_date.isoformat()})
    await db.delete(row)


# ---------------------------------------------------------------- email (Resend)
class EmailSettingsIn(BaseModel):
    api_key: str | None = Field(default=None, max_length=300, description="Paste to set or replace; omit to keep the saved key")
    remove_key: bool = False
    from_email: str = Field(min_length=3, max_length=300, description='Sender, e.g. "Keepit <it@yourcompany.com>"')


class EmailTestIn(BaseModel):
    to: str | None = Field(default=None, max_length=300)


def _email_view(cfg, user) -> dict:
    """Keepit's own sender (console or server) is never shown to customers: not its key, not its address."""
    hidden = cfg.source in ("platform", "environment") and not user.is_platform_admin
    return {"configured": cfg.ready, "source": "platform" if hidden else cfg.source, "from_email": None if hidden else (cfg.from_email or None),
            "has_key": bool(cfg.api_key) and not hidden,
            "key_hint": f"...{cfg.api_key[-4:]}" if cfg.api_key and len(cfg.api_key) > 8 and not hidden else None}


@router.get("/settings/email")
async def get_email(db: AsyncSession = DB, user=Depends(require_superuser)):
    from app.services.email import load_config
    from app.services.operations import last_check
    return {**_email_view(await load_config(db), user), "last_test": await last_check(db, "email")}


@router.put("/settings/email", dependencies=[Depends(require_feature("custom_email"))])
async def put_email(data: EmailSettingsIn, db: AsyncSession = DB, user=Depends(require_superuser)):
    """System administrators only. The key is stored encrypted and never sent back."""
    import re
    from app.services.email import load_config
    from app.services.encryption import encrypt
    sender = data.from_email.strip()
    if not re.fullmatch(r'(?:[^<>@\s][^<>@]*\s)?<?[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+>?', sender):
        raise ValidationException('Use an address like it@yourcompany.com or "Keepit <it@yourcompany.com>"')
    key = (data.api_key or "").strip()
    if key and not key.startswith("re_"):
        raise ValidationException("A Resend API key starts with re_")
    await _put(db, "email_from", sender, "Email sender")
    if data.remove_key:
        await _put(db, "email_api_key", "", "Resend API key (encrypted)")
    elif key:
        await _put(db, "email_api_key", encrypt(key), "Resend API key (encrypted)")
    await db.flush()
    await log_audit(db, "settings.update", "settings", None, "Email", user_id=user.id,
                    new_values={"from_email": sender, "api_key": "replaced" if key else ("removed" if data.remove_key else "unchanged")})
    return _email_view(await load_config(db), user)


@router.post("/settings/email/test")
async def test_email(data: EmailTestIn, db: AsyncSession = DB, user=Depends(require_superuser)):
    """Send a short test message (to you by default)."""
    from app.services.email import deliver, load_config
    from app.services.operations import record_check
    cfg = await load_config(db)
    if not cfg.ready:
        raise ValidationException("Add a Resend API key and a sender address first")
    to = (data.to or user.email or "").strip()
    name = get_settings().APP_NAME
    lang = language_of(user)
    body = tr(lang, "This is a test from {app}. Email is working.", app=name)
    ok, err = await deliver(cfg, to, tr(lang, "{app} test email", app=name), email_html(lang, f"<p>{body}</p>"), body)
    await record_check(db, "email", ok, err)
    return {"ok": ok, "message": f"Sent to {to}." if ok else err}


# ---------------------------------------------------------------- single sign-on (Microsoft 365)
class SsoSettingsIn(BaseModel):
    enabled: bool = False
    tenant_id: str = Field(default="", max_length=130)
    client_id: str = Field(default="", max_length=40)
    client_secret: str | None = Field(default=None, max_length=300, description="Paste to set or replace; omit to keep the saved secret")


async def _sso_view(db) -> dict:
    from app.core.config import get_settings
    from app.db.session import current_workspace_id
    from app.models.workspace import Workspace
    from app.services import sso
    cfg = await sso.load(db)
    ws = await db.get(Workspace, current_workspace_id(db))
    # A link straight to this workspace's Microsoft sign-in (people can also just type their email).
    link = f"{get_settings().FRONTEND_URL.rstrip('/')}/login?workspace={ws.slug}" if ws else None
    return {"enabled": cfg.enabled, "ready": cfg.ready, "tenant_id": cfg.tenant_id or None, "client_id": cfg.client_id or None,
            "has_secret": bool(cfg.client_secret), "redirect_uri": sso.redirect_uri(), "sign_in_link": link}


@router.get("/settings/sso")
async def get_sso(db: AsyncSession = DB, user=Depends(require_superuser)):
    return await _sso_view(db)


@router.put("/settings/sso", dependencies=[Depends(require_feature("sso"))])
async def put_sso(data: SsoSettingsIn, db: AsyncSession = DB, user=Depends(require_superuser)):
    """System administrators only. The client secret is stored encrypted and never sent back."""
    from app.services import sso
    from app.services.encryption import encrypt
    tenant, client = data.tenant_id.strip(), data.client_id.strip()
    if data.enabled or tenant or client:
        sso.validate(tenant, client)
    await _put(db, "sso_ms_tenant_id", tenant, "Microsoft 365 tenant")
    await _put(db, "sso_ms_client_id", client, "Microsoft 365 application (client) ID")
    if (data.client_secret or "").strip():
        await _put(db, "sso_ms_client_secret", encrypt(data.client_secret.strip()), "Microsoft 365 client secret (encrypted)")
    await _put(db, "sso_ms_enabled", "true" if data.enabled else "", "Sign in with Microsoft")
    await db.flush()
    view = await _sso_view(db)
    if data.enabled and not view["ready"]:
        raise ValidationException("Add the client secret before turning Microsoft sign-in on")
    await log_audit(db, "settings.update", "settings", None, "Single sign-on", user_id=user.id,
                    new_values={"enabled": data.enabled, "tenant_id": tenant, "client_id": client,
                                "client_secret": "replaced" if (data.client_secret or "").strip() else "unchanged"})
    return view


# ---------------------------------------------------------------- asset alerts
class AlertSettings(BaseModel):
    bot_id: int | None = None
    days: int = Field(default=30, ge=1, le=365)


@router.get("/settings/asset-alerts")
async def get_alerts(db: AsyncSession = DB, user=Depends(require_permission("settings.view"))):
    bot = await _get(db, "asset_alert_bot_id")
    return {"bot_id": int(bot) if bot else None, "days": int(await _get(db, "asset_alert_days", "30"))}


@router.put("/settings/asset-alerts")
async def put_alerts(data: AlertSettings, db: AsyncSession = DB, user=Depends(require_permission("settings.edit"))):
    await _put(db, "asset_alert_bot_id", str(data.bot_id) if data.bot_id else "", "Telegram bot for the daily asset digest")
    await _put(db, "asset_alert_days", str(data.days), "Asset digest look-ahead (days)")
    await log_audit(db, "settings.asset_alerts", "settings", None, "Asset alerts", new_values=data.model_dump(), user_id=user.id)
    return data


@router.post("/settings/asset-alerts/preview")
async def preview_alerts(db: AsyncSession = DB, user=Depends(require_permission("settings.view"))):
    from app.services.asset_alerts import build_digest
    return {"message": await build_digest(db, int(await _get(db, "asset_alert_days", "30")))}


# ---------------------------------------------------------------- dashboard
@router.get("/dashboard/assets")
async def asset_dashboard(db: AsyncSession = DB, user=Depends(require_permission("asset.view"))):
    from app.services.asset_insights import summary
    return await summary(db)


# ---------------------------------------------------------------- unified search
@router.get("/search/all")
async def search_all(q: str = Query(..., min_length=1, max_length=200), limit: int = Query(6, ge=1, le=20),
                     db: AsyncSession = DB, user=Depends(get_current_user)):
    """⌘K across records (by type access), assets, employees, shared accounts and documents.
    Each section appears only for users with the matching view permission."""
    q = q.strip()
    like = f"%{q}%"
    results: list[dict] = []
    if has_permission(user, "record.view"):
        from app.api.v1.search import global_search
        results += (await global_search(q=q, limit_per_type=limit, db=db, user=user))["results"]
    if has_permission(user, "asset.view"):
        rows = (await db.execute(select(Asset).outerjoin(Employee, Employee.id == Asset.employee_id).where(
            Asset.deleted_at.is_(None), or_(
                (func.coalesce(Asset.brand, "") + " " + func.coalesce(Asset.model, "") + " " + func.coalesce(Asset.serial_number, "")).ilike(like),
                Asset.asset_type.ilike(like))).order_by(Asset.updated_at.desc()).limit(limit))).unique().scalars().all()
        results += [{"kind": "asset", "id": a.id, "title": a.display_name, "url": f"/assets/{a.id}",
                     "subtitle": f"{a.asset_type} · {a.assignment_status}" + (f" · {a.employee.name}" if a.employee else "")} for a in rows]
    if has_permission(user, "employee.view") or has_permission(user, "record.view"):
        rows = (await db.execute(select(Employee).where(or_(Employee.name.ilike(like), Employee.email.ilike(like)))
                                 .order_by(Employee.active.desc(), Employee.name).limit(limit))).scalars().all()
        results += [{"kind": "employee", "id": e.id, "title": e.name, "url": f"/employees/{e.id}",
                     "subtitle": " · ".join(filter(None, [e.title, ", ".join(e.business_units or []), None if e.active else "Inactive"]))}
                    for e in rows]
        rows = (await db.execute(select(SharedAccount).where(or_(SharedAccount.name.ilike(like), SharedAccount.email.ilike(like)))
                                 .order_by(SharedAccount.name).limit(limit))).scalars().all()
        results += [{"kind": "shared_account", "id": a.id, "title": a.name, "url": f"/employees/shared/{a.id}",
                     "subtitle": f"Shared account · {a.email}"} for a in rows]
    if has_permission(user, "document.view"):
        rows = (await db.execute(select(Document).where(Document.deleted_at.is_(None), or_(
            Document.title.ilike(like), Document.reference_number.ilike(like), Document.file_name.ilike(like)))
            .order_by(Document.created_at.desc()).limit(limit))).scalars().all()
        results += [{"kind": "document", "id": d.id, "title": d.title, "url": f"/documents?open={d.id}",
                     "subtitle": f"{d.category} · {d.file_name}"} for d in rows]
    return {"results": results}


@router.get("/workspace/plan")
async def workspace_plan(db: AsyncSession = DB, user=Depends(get_current_user)):
    """This workspace's plan, its Free limits and current usage, and which Pro features it has."""
    from app.services.plans import summary
    return await summary(db, user.workspace_id)
