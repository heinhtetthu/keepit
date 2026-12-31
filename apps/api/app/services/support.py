"""Keepit staff working inside a customer's workspace (phase 5).

A platform admin opens a customer's workspace from the console with a reason.
They act through a "Keepit support" user of that workspace (one per staff member,
full admin rights, no password, hidden from the customer's user list), in a
session that ends after SUPPORT_HOURS. Each visit is written to the customer's
activity log with the reason, so the customer always sees who came in and why.
"""
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundException, UnauthorizedException, ValidationException
from app.models.billing import SupportAccess
from app.models.session import AuthSession
from app.models.user import User
from app.models.workspace import Workspace
from app.services.identity import system_scope

SUPPORT_HOURS = 2


async def _support_row(db: AsyncSession, staff: User, ws: Workspace) -> User:
    row = (await db.execute(select(User).where(User.workspace_id == ws.id, User.support_for_id == staff.id))).scalar_one_or_none()
    if row is None:
        from app.services.signup import unusable_password
        row = User(workspace_id=ws.id, email=f"keepit-support-{staff.id}-w{ws.id}@example.com",
                   username=f"keepit-support-{staff.id}", name=f"Keepit support ({staff.name})",
                   hashed_password=unusable_password(), is_superuser=True, is_platform_admin=True, support_for_id=staff.id)
        db.add(row)
        await db.flush()
    row.name, row.is_active, row.is_superuser = f"Keepit support ({staff.name})", True, True
    row.theme, row.language = staff.theme, staff.language  # the visit looks the way the staff member chose
    return row


async def start_visit(db: AsyncSession, staff: User, workspace_id: int, reason: str) -> tuple[User, SupportAccess]:
    reason = (reason or "").strip()
    if len(reason) < 10:
        raise ValidationException("Say why you need to open this workspace (at least 10 characters). The customer will see it.")
    async with system_scope(db):
        ws = await db.get(Workspace, workspace_id)
        if ws is None or ws.is_internal:
            raise NotFoundException("Workspace not found")
        row = await _support_row(db, staff, ws)
        visit = SupportAccess(staff_user_id=staff.id, workspace_id=ws.id, support_user_id=row.id, reason=reason,
                              expires_at=datetime.now(timezone.utc) + timedelta(hours=SUPPORT_HOURS))
        db.add(visit)
        await db.flush()
    from app.services.billing import in_workspace
    async with in_workspace(db, ws.id):
        from app.services.audit import log_audit
        await log_audit(db, "support.access", "workspace", ws.id, ws.name, user_id=row.id,
                        details=f"Keepit support ({staff.name}) opened this workspace: {reason}")
    from app.services.user import get_user
    async with system_scope(db):
        row = await get_user(db, row.id)
    return row, visit


async def current_visit(db: AsyncSession, support_user: User) -> dict | None:
    async with system_scope(db):
        visit = (await db.execute(select(SupportAccess).where(SupportAccess.support_user_id == support_user.id,
                                                              SupportAccess.ended_at.is_(None))
                                  .order_by(SupportAccess.id.desc()).limit(1))).scalar_one_or_none()
        if visit is None:
            return None
        staff = await db.get(User, visit.staff_user_id)
        ws = await db.get(Workspace, visit.workspace_id)
    return {"staff_name": staff.name if staff else "", "reason": visit.reason, "expires_at": visit.expires_at,
            "workspace_name": ws.name if ws else ""}


async def end_visit(db: AsyncSession, support_user: User) -> User:
    """Close the visit and return the staff member, to sign them back into the console. Only an
    open visit leads back there: holding the support account alone is not enough."""
    now = datetime.now(timezone.utc)
    async with system_scope(db):
        visits = list((await db.execute(select(SupportAccess).where(SupportAccess.support_user_id == support_user.id,
                                                                   SupportAccess.ended_at.is_(None),
                                                                   SupportAccess.expires_at > now).with_for_update())).scalars())
        if not visits:
            raise UnauthorizedException("This support visit is over. Sign in again.")
        for v in visits:
            v.ended_at = now
        staff = await db.get(User, support_user.support_for_id)
        await db.execute(update(AuthSession).where(AuthSession.user_id == support_user.id, AuthSession.revoked_at.is_(None))
                         .values(revoked_at=now))
        await db.flush()
    from app.services.audit import log_audit
    await log_audit(db, "support.exit", "workspace", support_user.workspace_id, user_id=support_user.id,
                    details="Keepit support left this workspace")
    if staff is None or not staff.is_active:
        raise NotFoundException("Your staff account is not available; sign in again")
    from app.services.user import get_user
    async with system_scope(db):
        return await get_user(db, staff.id)
