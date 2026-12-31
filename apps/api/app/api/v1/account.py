"""Passkeys (WebAuthn), self-service password reset, and personal API tokens."""
import base64
import json
import logging
import secrets
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from html import escape

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from webauthn import (generate_authentication_options, generate_registration_options, options_to_json,
                      verify_authentication_response, verify_registration_response)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.structs import (AuthenticatorSelectionCriteria, PublicKeyCredentialDescriptor,
                                      ResidentKeyRequirement, UserVerificationRequirement)

from app.api.deps import API_TOKEN_PREFIX, get_current_user, refuse_api_token, require_feature, require_personal_session
from app.api.v1.auth import _check_origin, _set_refresh_cookie
from app.core.client_ip import client_ip
from app.core.config import get_settings
from app.core.exceptions import NotFoundException, UnauthorizedException, ValidationException
from app.core.security import hash_password, verify_password
from app.db.session import get_db, use_workspace
from app.models.credentials import ApiToken, PasswordResetToken, WebAuthnChallenge, WebAuthnCredential
from app.models.user import Role, User
from app.schemas.auth import TokenResponse
from app.services import auth as auth_service
from app.services.audit import log_audit
from app.services.email import send_email
from app.services.texts import email_html, language_of, tr
from app.services.throttle import limit

router = APIRouter(tags=["account"])
logger = logging.getLogger("security")
DB = Depends(get_db, scope="function")


def _origins() -> list[str]:
    return [o.strip().rstrip("/") for o in get_settings().WEBAUTHN_ORIGINS.split(",") if o.strip()]


async def _store_challenge(db: AsyncSession, purpose: str, challenge: bytes, user_id: int | None) -> str:
    await db.execute(delete(WebAuthnChallenge).where(WebAuthnChallenge.expires_at < datetime.now(timezone.utc)))
    cid = secrets.token_urlsafe(24)
    db.add(WebAuthnChallenge(id=cid, user_id=user_id, purpose=purpose, challenge=bytes_to_base64url(challenge),
                             expires_at=datetime.now(timezone.utc) + timedelta(minutes=5)))
    await db.flush()
    return cid


async def _take_challenge(db: AsyncSession, cid: str, purpose: str) -> WebAuthnChallenge:
    ch = await db.get(WebAuthnChallenge, cid)
    if ch is None or ch.purpose != purpose or ch.expires_at < datetime.now(timezone.utc):
        raise UnauthorizedException("Passkey challenge expired; try again")
    await db.delete(ch)
    return ch


# ------------------------------------------------------------------ passkeys
class PasskeyVerify(BaseModel):
    challenge_id: str
    credential: dict
    name: str | None = Field(default=None, max_length=100)


@router.post("/passkeys/register/options")
async def passkey_register_options(db: AsyncSession = DB, user: User = Depends(require_personal_session)):
    s = get_settings()
    existing = (await db.execute(select(WebAuthnCredential).where(WebAuthnCredential.user_id == user.id))).scalars().all()
    opts = generate_registration_options(
        rp_id=s.WEBAUTHN_RP_ID, rp_name=s.WEBAUTHN_RP_NAME or s.APP_NAME, user_id=str(user.id).encode(),
        user_name=user.email, user_display_name=user.name,
        exclude_credentials=[PublicKeyCredentialDescriptor(id=base64url_to_bytes(c.credential_id)) for c in existing],
        authenticator_selection=AuthenticatorSelectionCriteria(resident_key=ResidentKeyRequirement.PREFERRED,
                                                               user_verification=UserVerificationRequirement.PREFERRED))
    cid = await _store_challenge(db, "register", opts.challenge, user.id)
    return {"challenge_id": cid, "options": json.loads(options_to_json(opts))}


@router.post("/passkeys/register/verify")
async def passkey_register_verify(data: PasskeyVerify, db: AsyncSession = DB, user: User = Depends(require_personal_session)):
    ch = await _take_challenge(db, data.challenge_id, "register")
    if ch.user_id != user.id:
        raise UnauthorizedException("Challenge does not belong to you")
    try:
        v = verify_registration_response(credential=data.credential, expected_challenge=base64url_to_bytes(ch.challenge),
                                         expected_rp_id=get_settings().WEBAUTHN_RP_ID, expected_origin=_origins())
    except Exception as exc:  # library raises several specific types
        logger.warning("Passkey registration failed for user %s: %s", user.id, exc)
        raise ValidationException("The passkey could not be added. Try again, or use another device or security key.")
    cred = WebAuthnCredential(user_id=user.id, credential_id=bytes_to_base64url(v.credential_id),
                              public_key=bytes_to_base64url(v.credential_public_key), sign_count=v.sign_count,
                              transports=data.credential.get("response", {}).get("transports", []) or [],
                              name=(data.name or "Passkey").strip()[:100])
    db.add(cred)
    await db.flush()
    await log_audit(db, "passkey.create", "user", user.id, user.email, user_id=user.id, details=cred.name)
    return {"id": cred.id, "name": cred.name, "created_at": cred.created_at}


@router.get("/passkeys")
async def list_passkeys(db: AsyncSession = DB, user: User = Depends(get_current_user)):
    rows = (await db.execute(select(WebAuthnCredential).where(WebAuthnCredential.user_id == user.id)
                             .order_by(WebAuthnCredential.created_at))).scalars().all()
    return [{"id": r.id, "name": r.name, "created_at": r.created_at, "last_used_at": r.last_used_at} for r in rows]


@router.delete("/passkeys/{passkey_id}", status_code=204)
async def delete_passkey(passkey_id: int, db: AsyncSession = DB, user: User = Depends(get_current_user)):
    row = await db.get(WebAuthnCredential, passkey_id)
    if row is None or row.user_id != user.id:
        raise NotFoundException("Passkey not found")
    await db.delete(row)
    await log_audit(db, "passkey.delete", "user", user.id, user.email, user_id=user.id, details=row.name)


@router.post("/auth/passkey/options")
async def passkey_login_options(request: Request, db: AsyncSession = DB):
    """Discoverable-credential login: the browser offers the user's passkeys."""
    _check_origin(request)
    opts = generate_authentication_options(rp_id=get_settings().WEBAUTHN_RP_ID,
                                           user_verification=UserVerificationRequirement.PREFERRED)
    cid = await _store_challenge(db, "login", opts.challenge, None)
    return {"challenge_id": cid, "options": json.loads(options_to_json(opts))}


@router.post("/auth/passkey/verify", response_model=TokenResponse, response_model_exclude_none=True)
async def passkey_login_verify(data: PasskeyVerify, request: Request, response: Response, db: AsyncSession = DB):
    _check_origin(request)
    await limit(db, f"passkey-ip:{client_ip(request)}", maximum=100)
    ch = await _take_challenge(db, data.challenge_id, "login")
    cred = (await db.execute(select(WebAuthnCredential).where(WebAuthnCredential.credential_id == data.credential.get("id"))
                             .with_for_update())).scalar_one_or_none()
    if cred is None:
        raise UnauthorizedException("Unknown passkey")
    try:
        v = verify_authentication_response(credential=data.credential, expected_challenge=base64url_to_bytes(ch.challenge),
                                           expected_rp_id=get_settings().WEBAUTHN_RP_ID, expected_origin=_origins(),
                                           credential_public_key=base64url_to_bytes(cred.public_key),
                                           credential_current_sign_count=cred.sign_count)
    except Exception:
        raise UnauthorizedException("Passkey verification failed")
    cred.sign_count, cred.last_used_at = v.new_sign_count, datetime.now(timezone.utc)
    user = (await db.execute(select(User).where(User.id == cred.user_id).with_for_update()
                             .options(selectinload(User.roles).selectinload(Role.permissions)))).scalar_one()
    if user.support_for_id is not None:
        raise UnauthorizedException("Unknown passkey")
    if not user.is_active:
        raise UnauthorizedException("User account is deactivated")
    tokens = await auth_service.start_session(db, user, "passkey", proof="passkey")
    _set_refresh_cookie(response, tokens["refresh_token"])
    if request.headers.get("x-renewly-client") == "browser":
        tokens.pop("refresh_token", None)
    return tokens


# ------------------------------------------------------------------ password reset
class ResetRequest(BaseModel):
    email: EmailStr


class ResetConfirm(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    password: str = Field(min_length=10, max_length=255)


RESET_DONE = "Password updated. Sign in with your new password."


@router.post("/auth/password-reset/request")
async def request_password_reset(data: ResetRequest, request: Request, db: AsyncSession = DB):
    """Always answers the same way so it cannot reveal which emails exist."""
    _check_origin(request)
    await limit(db, f"reset-ip:{client_ip(request)}", maximum=20)
    await limit(db, f"reset-account:{data.email.lower()}", maximum=5)
    s = get_settings()
    # One email may belong to several workspaces; the reset applies to all of them.
    from app.services.identity import rows_for_email
    rows = [r for r in await rows_for_email(db, data.email) if r.support_for_id is None]
    # Someone who was only invited has no password to reset: they get nothing but the invitation itself.
    user = next((r for r in rows if r.is_active and not r.invitation_pending), None)
    if user:
        raw = secrets.token_urlsafe(32)
        await db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id == user.id))
        db.add(PasswordResetToken(user_id=user.id, token_hash=sha256(raw.encode()).hexdigest(),
                                  expires_at=datetime.now(timezone.utc) + timedelta(minutes=s.PASSWORD_RESET_TTL_MINUTES)))
        lang, app, minutes = language_of(user), s.APP_NAME, s.PASSWORD_RESET_TTL_MINUTES
        link = f"{s.FRONTEND_URL.rstrip('/')}/reset-password?token={raw}" + ("" if lang == "en" else f"&lang={lang}")
        # Always Keepit's own sender: through a workspace's Resend account its admins could read the link.
        await send_email(user.email, tr(lang, "Reset your {app} password", app=app),
                         email_html(lang, f"<p>{tr(lang, 'Hi {name},', name=escape(user.name))}</p>"
                                          f"<p><a href=\"{escape(link)}\">{tr(lang, 'Choose a new password')}</a></p>"
                                          f"<p>{tr(lang, 'The link expires in {minutes} minutes. If you did not ask for this, ignore this email.', minutes=minutes)}</p>"),
                         tr(lang, "Reset your password: {link}\nThe link expires in {minutes} minutes.", link=link, minutes=minutes))
        await use_workspace(db, user.workspace_id)
        await log_audit(db, "password_reset.request", "user", user.id, user.email, user_id=user.id)
    return {"message": "If that email has an account, a reset link is on its way."}


@router.post("/auth/password-reset/confirm")
async def confirm_password_reset(data: ResetConfirm, request: Request, db: AsyncSession = DB):
    _check_origin(request)
    row = (await db.execute(select(PasswordResetToken).where(PasswordResetToken.token_hash == sha256(data.token.encode()).hexdigest())
                            .with_for_update())).scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if row is None:
        # Asking again replaces the earlier link, so an older email's link lands here.
        raise ValidationException("This reset link no longer works. If you asked more than once, open the newest email; otherwise ask for a new link.")
    user = await db.get(User, row.user_id)
    if row.used_at:
        # A double click or a retry on a slow connection sends the same form twice: the password is already set, so say so.
        if now - row.used_at < timedelta(minutes=10) and verify_password(data.password, user.hashed_password):
            return {"message": RESET_DONE}
        raise ValidationException("This reset link was already used and your password was changed then. Sign in with it, or ask for a new link.")
    if row.expires_at < now:
        raise ValidationException("This reset link has expired. Ask for a new one.")
    if row.purpose != "reset":
        # An invitation only opens the workspace it is for (/auth/invitations/accept); it never changes an existing password.
        raise ValidationException("This is an invitation link, not a password reset. Open it from the invitation email.")
    if user.invitation_pending:
        raise ValidationException("You have not joined Keepit yet. Open the link in your invitation email, or ask your admin to send it again.")
    user.hashed_password = hash_password(data.password)
    user.must_change_password = False
    user.session_version += 1  # sign out everywhere
    row.used_at = now
    # The link proves they own the email: the new password applies in every workspace they belong to.
    from app.services.identity import sync_identity
    await sync_identity(db, user, old_hash=None, everywhere=True, sign_out=True)
    # Someone who had got into one of these accounts may have left a passkey behind; the reset now joins
    # them all under one password, so passkeys are added again by the person themselves.
    from app.services.identity import rows_for_email
    ids = {user.id, *(r.id for r in await rows_for_email(db, user.email))}
    await db.execute(delete(WebAuthnCredential).where(WebAuthnCredential.user_id.in_(ids)))
    from app.services.mfa import clear_failures
    await clear_failures(db, user.email)
    await use_workspace(db, user.workspace_id)
    await log_audit(db, "password_reset.confirm", "user", user.id, user.email, user_id=user.id)
    return {"message": RESET_DONE}


# ------------------------------------------------------------------ API tokens
class TokenCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)


@router.get("/api-tokens")
async def list_tokens(db: AsyncSession = DB, user: User = Depends(get_current_user)):
    rows = (await db.execute(select(ApiToken).where(ApiToken.user_id == user.id, ApiToken.revoked_at.is_(None))
                             .order_by(ApiToken.created_at.desc()))).scalars().all()
    return [{"id": r.id, "name": r.name, "prefix": r.prefix, "created_at": r.created_at, "last_used_at": r.last_used_at} for r in rows]


@router.post("/api-tokens", status_code=201, dependencies=[Depends(require_feature("api_tokens"))])
async def create_token(data: TokenCreate, db: AsyncSession = DB, user: User = Depends(refuse_api_token)):
    """The token acts with this user's permissions. It is shown once."""
    raw = API_TOKEN_PREFIX + base64.urlsafe_b64encode(secrets.token_bytes(30)).decode().rstrip("=")
    row = ApiToken(user_id=user.id, name=data.name.strip(), token_hash=sha256(raw.encode()).hexdigest(), prefix=raw[:12])
    db.add(row)
    await db.flush()
    await log_audit(db, "api_token.create", "user", user.id, user.email, user_id=user.id, details=row.name)
    return {"id": row.id, "name": row.name, "prefix": row.prefix, "token": raw}


@router.delete("/api-tokens/{token_id}", status_code=204)
async def revoke_token(token_id: int, db: AsyncSession = DB, user: User = Depends(get_current_user)):
    row = await db.get(ApiToken, token_id)
    if row is None or row.user_id != user.id:
        raise NotFoundException("Token not found")
    row.revoked_at = datetime.now(timezone.utc)
    await log_audit(db, "api_token.revoke", "user", user.id, user.email, user_id=user.id, details=row.name)
