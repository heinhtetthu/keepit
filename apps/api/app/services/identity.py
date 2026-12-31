"""One person, several workspaces.

A person has one user row per workspace they belong to (their role, access and
sessions there). Rows with the same email address *and the same password hash*
are the same person: they sign in once and can switch between those workspaces.
Their password and authenticator app are kept the same on all of them.

Requiring the same hash, not just the same email, means an admin in one company
can never reach a person's other workspaces: a password an admin set is not the
person's own, so that row does not join up. For the same reason admins cannot
set a password for, or change an email to, someone who also uses another
workspace; such people are invited, and accept with their own password.

Rows in other workspaces are invisible to a signed-in request (row-level
security), so these helpers step into the unscoped system context, the one
sign-in already runs in, and restore the request's context afterwards.
"""
from contextlib import asynccontextmanager

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import get_settings
from app.models.user import Role, User
from app.models.workspace import Workspace

# What is copied between the rows of one person.
_MFA = ("mfa_secret", "mfa_recovery_hashes", "mfa_last_step")
_SHARED = ("hashed_password", *_MFA, "theme", "language")
_SAME = object()


def same_mfa(a: str | None, b: str | None) -> bool:
    """Is this the same authenticator? (Encrypting the same secret twice gives different text.)"""
    if not a or not b:
        return not a and not b
    if a == b:
        return True
    from app.services.encryption import decrypt
    try:
        return decrypt(a) == decrypt(b)
    except Exception:  # noqa: BLE001 - unreadable: treat as another authenticator
        return False


@asynccontextmanager
async def system_scope(db: AsyncSession):
    """Run a block with every workspace visible, then restore the request's scope."""
    from app.db.session import _apply, use_workspace
    saved = db.sync_session.info.get("rls")
    await use_workspace(db, None)
    try:
        yield
    finally:
        if saved:
            await _apply(db, saved)


def _same_email(email: str):
    return func.lower(User.email) == email.strip().lower()


async def rows_for_email(db: AsyncSession, email: str) -> list[User]:
    """Every user row with this email, in every workspace, most recently used first."""
    async with system_scope(db):
        return list((await db.execute(
            select(User).where(_same_email(email)).options(selectinload(User.roles).selectinload(Role.permissions))
            .order_by(User.last_login.desc().nulls_last(), User.id)
        )).scalars())


STAFF_EMAIL_MESSAGE = "This email belongs to a Keepit platform admin, who cannot be part of a customer workspace. Use a different email."


async def is_staff_email(db: AsyncSession, email: str) -> bool:
    """Is this the email of a Keepit platform admin? Staff never own or join customer
    workspaces; to use Keepit as a customer they sign up with another email.
    The stand-in addresses of support visits (keepit-support-…@example.com) count too."""
    e = (email or "").strip().lower()
    if e.startswith("keepit-support-") and e.endswith("@example.com"):
        return True
    async with system_scope(db):
        return bool((await db.execute(select(func.count(User.id)).where(
            _same_email(email), User.is_platform_admin.is_(True), User.support_for_id.is_(None)))).scalar())


async def used_elsewhere(db: AsyncSession, email: str, workspace_id: int) -> bool:
    """Does this email belong to anyone in another workspace (invited or not)?"""
    async with system_scope(db):
        return bool((await db.execute(
            select(func.count(User.id)).where(_same_email(email), User.workspace_id != workspace_id)
        )).scalar())


async def linked_rows(db: AsyncSession, user: User) -> list[User]:
    """The person's other rows: same email, same password hash, accepted."""
    async with system_scope(db):
        return list((await db.execute(
            select(User).where(_same_email(user.email), User.id != user.id, User.invitation_pending.is_(False),
                               User.hashed_password == user.hashed_password)
        )).scalars())


async def sync_identity(db: AsyncSession, user: User, *, old_hash: str | None, everywhere: bool = False,
                        sign_out: bool = False, old_mfa=_SAME) -> int:
    """Copy ``user``'s password and authenticator to the person's other rows.

    ``old_hash``: the hash the rows shared before this change (rows with another
    hash are someone else's account under the same email and stay as they are).
    ``everywhere``: the person proved they own the email (password reset), so every
    accepted row with this email is theirs. ``sign_out`` ends their other sessions.
    ``old_mfa``: the authenticator before this change (default: unchanged). Only rows that had the
    same one follow; a different authenticator is never replaced or removed, so neither a password
    reset nor a workspace without MFA can strip it from the person's other workspaces.
    """
    if old_mfa is _SAME:
        old_mfa = user.mfa_secret
    async with system_scope(db):
        q = select(User).where(_same_email(user.email), User.id != user.id, User.invitation_pending.is_(False))
        if not everywhere:
            q = q.where(User.hashed_password == (old_hash or user.hashed_password))
        rows = list((await db.execute(q.with_for_update())).scalars())
        for row in rows:
            fields = _SHARED if same_mfa(row.mfa_secret, old_mfa) else ("hashed_password", "theme", "language")
            for field in fields:
                setattr(row, field, getattr(user, field))
            row.must_change_password = user.must_change_password
            if sign_out:
                row.session_version += 1
        await db.flush()
    return len(rows)


async def memberships(db: AsyncSession, user: User) -> list[dict]:
    """The workspaces this person can switch to (including the current one)."""
    async with system_scope(db):
        rows = (await db.execute(
            select(User, Workspace).join(Workspace, Workspace.id == User.workspace_id)
            .where(_same_email(user.email), User.is_active.is_(True), User.invitation_pending.is_(False),
                   or_(User.id == user.id, User.hashed_password == user.hashed_password))
            .order_by(Workspace.name)
        )).all()
    from app.services.plans import effective_plan
    return [{"workspace_id": w.id, "name": w.name, "slug": w.slug, "plan": effective_plan(w),
             "is_admin": u.is_superuser, "current": u.id == user.id, "status": w.status} for u, w in rows]


async def admin_mfa_required(db: AsyncSession, user: User) -> bool:
    """Must this person use an authenticator in this workspace? Admins must while the server asks for it
    (REQUIRE_ADMIN_MFA), unless Keepit staff switched it off for the workspace in the platform console."""
    if not user.is_superuser or not get_settings().REQUIRE_ADMIN_MFA:
        return False
    async with system_scope(db):
        return (await db.execute(select(Workspace.admin_mfa_required).where(Workspace.id == user.workspace_id))).scalar_one()


async def row_in_workspace(db: AsyncSession, user: User, workspace_id: int) -> User | None:
    """The person's row in another of their workspaces, if they may switch to it."""
    allowed = {m["workspace_id"] for m in await memberships(db, user)}
    if workspace_id not in allowed:
        return None
    async with system_scope(db):
        row = (await db.execute(
            select(User).where(_same_email(user.email), User.workspace_id == workspace_id)
            .options(selectinload(User.roles).selectinload(Role.permissions))
        )).scalar_one_or_none()
    if row is not None and row.id != user.id and row.mfa_secret and not same_mfa(row.mfa_secret, user.mfa_secret):
        from app.core.exceptions import ForbiddenException
        raise ForbiddenException("That workspace uses a different authenticator. Sign out, then sign in to it with its code.")
    return row
