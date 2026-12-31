"""Self-service sign-up and email invitations.

Sign-up: anyone with a real company email may create a Free workspace. The
request waits in ``signup_requests`` until the link in the confirmation email
is opened; only then is the workspace created and its first admin signed in.

Invitations: an admin adds a person by email; the account exists at once (so
its access can be set) but has no usable password until the person opens the
invitation link and chooses one.
"""
import re
import secrets
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from hashlib import sha256
from html import escape
from pathlib import Path

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.core.config import get_settings
from app.core.exceptions import ConflictException, ValidationException
from app.core.security import hash_password
from app.models.credentials import PasswordResetToken
from app.models.signup import SignupRequest
from app.models.user import User
from app.models.workspace import Workspace
from app.services.email import send_email
from app.services.texts import SETTING, email_html, language_of, tr, workspace_language

DISPOSABLE_FILE = Path(__file__).resolve().parent.parent / "data" / "disposable_domains.txt"


@lru_cache
def disposable_domains() -> frozenset[str]:
    lines = DISPOSABLE_FILE.read_text().splitlines()
    return frozenset(x.strip().lower() for x in lines if x.strip() and not x.startswith("#"))


def is_disposable(domain: str) -> bool:
    parts = domain.lower().strip(".").split(".")
    # The domain itself or any parent (e.g. x.mailinator.com) is on the list.
    return any(".".join(parts[i:]) in disposable_domains() for i in range(len(parts) - 1))


async def check_email_domain(email: str) -> None:
    """Refuse throwaway providers and domains that cannot receive mail."""
    domain = email.rsplit("@", 1)[-1].lower()
    if is_disposable(domain):
        raise ValidationException("Please use your work email. Temporary email addresses are not accepted.")
    if get_settings().SIGNUP_CHECK_MX:
        from email_validator import EmailNotValidError, validate_email
        try:
            await run_in_threadpool(validate_email, email, check_deliverability=True)
        except EmailNotValidError:
            raise ValidationException("That email domain cannot receive mail. Check the address.")


def _token() -> tuple[str, str]:
    raw = secrets.token_urlsafe(32)
    return raw, sha256(raw.encode()).hexdigest()


def _link(path: str, raw: str, language: str = "en") -> str:
    """The page opens in the language of the email that holds the link."""
    shown = "" if language == "en" else f"&lang={language}"
    return f"{get_settings().FRONTEND_URL.rstrip('/')}{path}?token={raw}{shown}"


async def _email_free(db: AsyncSession, email: str) -> bool:
    return not (await db.execute(select(func.keepit_email_taken(email)))).scalar()


# ------------------------------------------------------------------ sign-up
async def start_signup(db: AsyncSession, *, email: str, name: str, company_name: str, password: str,
                       terms_version: str | None = None, language: str = "en") -> None:
    s = get_settings()
    if not s.SIGNUP_ENABLED:
        raise ValidationException("Sign-up is closed right now.")
    email = email.strip().lower()
    await check_email_domain(email)
    from app.services.identity import STAFF_EMAIL_MESSAGE, is_staff_email
    if await is_staff_email(db, email):
        raise ConflictException(STAFF_EMAIL_MESSAGE)
    if not await _email_free(db, email):
        # Say so plainly: the person can sign in or reset their password instead.
        raise ConflictException("That email already has a Keepit account. Sign in, then choose \"Create a workspace\" from your account menu.")
    await db.execute(delete(SignupRequest).where(SignupRequest.email == email, SignupRequest.used_at.is_(None)))
    raw, digest = _token()
    db.add(SignupRequest(email=email, name=name.strip(), company_name=company_name.strip(), hashed_password=hash_password(password),
                         token_hash=digest, expires_at=datetime.now(timezone.utc) + timedelta(hours=s.SIGNUP_LINK_TTL_HOURS),
                         terms_version=terms_version, terms_accepted_at=datetime.now(timezone.utc) if terms_version else None))
    await db.flush()
    link = _link("/verify-email", raw, language)
    lang, app, hours = language, s.APP_NAME, s.SIGNUP_LINK_TTL_HOURS
    await send_email(
        email, tr(lang, "Confirm your {app} account", app=app),
        email_html(lang, f"<p>{tr(lang, 'Hi {name},', name=escape(name))}</p>"
                         f"<p>{tr(lang, 'Confirm your email to create the {company} workspace on {app}:', company=escape(company_name), app=escape(app))}</p>"
                         f"<p><a href=\"{escape(link)}\">{tr(lang, 'Confirm my email')}</a></p>"
                         f"<p>{tr(lang, 'The link expires in {hours} hours. If you did not sign up, ignore this email.', hours=hours)}</p>"),
        tr(lang, "Confirm your email to create your {app} workspace: {link}\nThe link expires in {hours} hours.", app=app, link=link, hours=hours))


def _slug_base(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:50]
    return slug or "workspace"


async def _free_slug(db: AsyncSession, name: str) -> str:
    base = _slug_base(name)
    taken = set((await db.execute(select(Workspace.slug).where(Workspace.slug.like(f"{base}%")))).scalars())
    if base not in taken:
        return base
    n = 2
    while f"{base}-{n}" in taken:
        n += 1
    return f"{base}-{n}"


def _username_from(email: str) -> str:
    local = re.sub(r"[^a-z0-9._-]+", "", email.split("@", 1)[0].lower())
    return local or "admin"


async def confirm_signup(db: AsyncSession, raw: str, language: str = "en") -> User:
    """Create the workspace and its first admin. Runs in system context (before sign-in)."""
    row = (await db.execute(select(SignupRequest).where(SignupRequest.token_hash == sha256(raw.encode()).hexdigest())
                            .with_for_update())).scalar_one_or_none()
    if row is None or row.used_at or row.expires_at < datetime.now(timezone.utc):
        raise ValidationException("This confirmation link is invalid or has expired. Sign up again to get a new one.")
    if not await _email_free(db, row.email):
        raise ConflictException("That email already has a Keepit account. Sign in instead.")
    row.used_at = datetime.now(timezone.utc)
    user = await create_workspace(db, row.company_name, email=row.email, name=row.name, hashed_password=row.hashed_password,
                                  username=_username_from(row.email), details="Workspace created by self-service sign-up"
                                  + (f"; accepted the terms and privacy policy of {row.terms_version}" if row.terms_version else ""),
                                  language=language)
    if row.terms_version:
        # Only system jobs may write workspaces (row-level security): step out of the new workspace and back.
        from app.db.session import use_workspace
        ws_id = user.workspace_id
        await use_workspace(db, None)
        await db.execute(update(Workspace).where(Workspace.id == ws_id).values(terms_version=row.terms_version, terms_accepted_at=row.terms_accepted_at))
        await use_workspace(db, ws_id)
    from app.services.user import get_user
    return await get_user(db, user.id)


async def create_workspace(db: AsyncSession, company_name: str, *, email: str, name: str, hashed_password: str,
                           username: str, details: str, copy_from: User | None = None, language: str = "en") -> User:
    """A new Free workspace with this person as its admin. Leaves the session scoped
    to the new workspace. ``language``: theirs, which the workspace's messages start in too. ``copy_from``: the person's existing row, whose
    authenticator app carries over (they are the same person)."""
    from app.db.session import use_workspace
    from app.seed import provision_workspace
    await use_workspace(db, None)  # only system jobs create workspaces
    slug = await _free_slug(db, company_name)
    _, user = await provision_workspace(db, company_name, slug, {
        "email": email, "username": username, "name": name, "hashed_password": hashed_password})
    if copy_from is not None:
        user.mfa_secret, user.mfa_recovery_hashes, user.mfa_last_step = copy_from.mfa_secret, copy_from.mfa_recovery_hashes, copy_from.mfa_last_step
        user.theme, language = copy_from.theme, copy_from.language
    user.language = language
    # The company name is also the workspace's display name in the app.
    from app.models.settings import SystemSetting
    db.add(SystemSetting(key="app_name", value=company_name, description="Workspace name"))
    db.add(SystemSetting(key=SETTING, value=language, description="Language of Telegram messages and invitations"))
    from app.services.audit import log_audit
    await log_audit(db, "workspace.create", "workspace", user.workspace_id, company_name, user_id=user.id, details=details)
    await db.flush()
    return user


# ------------------------------------------------------------------ invitations
async def send_invitation(db: AsyncSession, user: User, inviter: User) -> None:
    """(Re)send the invitation email with a fresh link; earlier links stop working.
    It goes out through the workspace's own sender when it has one, so its admins can read the link.
    That is safe only because the link never changes an existing account: accepting for someone who
    already uses Keepit takes their own password and authenticator (memberships.accept_invitation)."""
    s = get_settings()
    await db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id == user.id))
    raw, digest = _token()
    db.add(PasswordResetToken(user_id=user.id, token_hash=digest, purpose="invite",
                              expires_at=datetime.now(timezone.utc) + timedelta(days=s.INVITE_LINK_TTL_DAYS)))
    await db.flush()
    from app.models.settings import SystemSetting
    company = (await db.execute(select(SystemSetting.value).where(
        SystemSetting.workspace_id == user.workspace_id, SystemSetting.key == "app_name"))).scalar() or s.APP_NAME
    from app.services.identity import rows_for_email, used_elsewhere
    # In their own language when they already use Keepit, else in the workspace's.
    known = next((r for r in await rows_for_email(db, user.email) if not r.invitation_pending and r.support_for_id is None), None)
    lang = language_of(known) if known else await workspace_language(db, user.workspace_id)
    link = _link("/accept-invite", raw, lang)
    app, days, who = s.APP_NAME, s.INVITE_LINK_TTL_DAYS, inviter.name
    subject = tr(lang, "{who} invited you to {company} on {app}", who=who, company=company, app=app)
    hello = (f"<p>{tr(lang, 'Hi {name},', name=escape(user.name))}</p>"
             f"<p>{tr(lang, '{who} invited you to the {company} workspace on {app}.', who=escape(who), company=escape(company), app=escape(app))}</p>")
    if await used_elsewhere(db, user.email, user.workspace_id):
        # They already use Keepit: they accept with the password they have.
        await send_email(
            user.email, subject,
            email_html(lang, hello + f"<p><a href=\"{escape(link)}\">{tr(lang, 'Accept the invitation')}</a></p>"
                             f"<p>{tr(lang, 'Use your usual {app} password. After that you can switch between your workspaces from your account menu.', app=escape(app))}</p>"
                             f"<p>{tr(lang, 'The link expires in {days} days.', days=days)}</p>"),
            tr(lang, "{who} invited you to {company} on {app}. Accept with your usual password: {link}\nThe link expires in {days} days.",
               who=who, company=company, app=app, link=link, days=days),
            workspace_id=user.workspace_id)
        return
    await send_email(
        user.email, subject,
        email_html(lang, hello + f"<p><a href=\"{escape(link)}\">{tr(lang, 'Accept the invitation and choose a password')}</a></p>"
                         f"<p>{tr(lang, 'The link expires in {days} days. You will sign in with this email address.', days=days)}</p>"),
        tr(lang, "{who} invited you to {company} on {app}. Accept and choose a password: {link}\nThe link expires in {days} days.",
           who=who, company=company, app=app, link=link, days=days),
        workspace_id=user.workspace_id)


def unusable_password() -> str:
    """A hash nobody knows the password for: an invited user cannot sign in until they accept."""
    return hash_password(secrets.token_urlsafe(48))
