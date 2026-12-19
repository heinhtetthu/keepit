"""Self-service sign-up (public). See app/services/signup.py."""
from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import platform_db
from app.api.v1.auth import _check_origin, _set_refresh_cookie
from app.core.config import get_settings
from app.db.session import get_db
from app.schemas.auth import TokenResponse
from app.services import auth as auth_service
from app.services import signup as signup_service
from app.services.throttle import limit

router = APIRouter(prefix="/auth/signup", tags=["auth"])
DB = Depends(get_db, scope="function")


class SignupIn(BaseModel):
    company_name: str = Field(min_length=2, max_length=120)
    name: str = Field(min_length=1, max_length=255)
    email: EmailStr
    password: str = Field(min_length=10, max_length=255)
    accept_terms: bool
    # The "Last updated" date of the terms shown on the form; stale tabs are asked to reload.
    terms_version: str | None = Field(default=None, max_length=20)


class ConfirmIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)


def _ip(request: Request) -> str:
    return (request.headers.get("x-real-ip") if get_settings().TRUST_PROXY_HEADERS else None) or (request.client.host if request.client else "unknown")


@router.post("")
async def signup(data: SignupIn, request: Request, db: AsyncSession = DB):
    """Start a sign-up: checks the email and sends the confirmation link."""
    _check_origin(request)
    from app.core.exceptions import ValidationException
    from app.core.legal import LEGAL_VERSION
    if not data.accept_terms:
        raise ValidationException("Please accept the terms to create an account.")
    if data.terms_version and data.terms_version != LEGAL_VERSION:
        raise ValidationException("Our terms were updated since this page opened. Reload the page, read them, and try again.")
    await limit(db, f"signup-ip:{_ip(request)}", maximum=10, seconds=3600)
    await limit(db, f"signup-email:{data.email.lower()}", maximum=3, seconds=3600)
    await signup_service.start_signup(db, email=data.email, name=data.name, company_name=data.company_name, password=data.password,
                                      terms_version=LEGAL_VERSION)
    return {"message": f"Check {data.email} for a link to confirm your email and create your workspace."}


@router.post("/confirm", response_model=TokenResponse, response_model_exclude_none=True)
async def confirm(data: ConfirmIn, request: Request, response: Response, db: AsyncSession = DB):
    """Open the emailed link: creates the workspace and signs its owner in."""
    _check_origin(request)
    await limit(db, f"signup-confirm-ip:{_ip(request)}", maximum=30)
    user = await signup_service.confirm_signup(db, data.token)
    tokens = await auth_service.start_session(db, user, "sign-up")
    _set_refresh_cookie(response, tokens["refresh_token"])
    if request.headers.get("x-renewly-client") == "browser":
        tokens.pop("refresh_token", None)
    return tokens


@router.get("/plans")
async def public_plans(db: AsyncSession = Depends(platform_db)):
    """Public (landing and sign-up pages): what Free includes and what Pro costs, as set in the console."""
    from app.core.legal import LEGAL_VERSION
    from app.services import billing, plans
    price = await billing.current_price(db)
    return {"free_limits": await plans.free_limits(db), "limit_labels": plans.LIMIT_LABELS,
            "pro": {"amount": price.amount, "currency": price.currency, "period": "year"},
            "pro_features": plans.FEATURES, "grace_days": plans.GRACE.days,
            "legal_version": LEGAL_VERSION}
