"""Platform admin console (phase 5): Keepit staff manage every workspace.

Only platform admins, signed into the internal staff workspace with an
authenticator app, may use these routes. Every change to a customer's workspace
is written to that customer's activity log; support visits need a reason.
"""
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Query, Request, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer

from app.api.deps import get_current_user, refuse_api_token
from app.api.v1.memberships import _tokens
from app.core.config import get_settings
from app.core.exceptions import ConflictException, ForbiddenException, NotFoundException, ValidationException
from app.db.session import get_db
from app.models.billing import Payment, PaymentMethod, PlanPrice, SupportAccess
from app.models.user import User
from app.models.workspace import Workspace
from app.services import auth as auth_service
from app.services import billing, plans, support
from app.services.identity import system_scope

router = APIRouter(prefix="/platform", tags=["platform"])
DB = Depends(get_db, scope="function")


async def require_platform_admin(user: User = Depends(refuse_api_token), db: AsyncSession = DB) -> User:
    if not user.is_platform_admin or user.support_for_id is not None:
        raise ForbiddenException("Keepit staff only")
    ws = await db.get(Workspace, user.workspace_id)
    if ws is None or not ws.is_internal:
        raise ForbiddenException("Open the console from the Keepit staff workspace")
    if get_settings().PLATFORM_ADMIN_MFA and not user.mfa_secret:
        from app.core.exceptions import AppException
        raise AppException("MFA_SETUP_REQUIRED", "Set up an authenticator app (Password & security) before using the platform console.", 403)
    return user


STAFF = Depends(require_platform_admin)


class Reason(BaseModel):
    reason: str = Field(min_length=3, max_length=1000)


async def _audit(db: AsyncSession, workspace_id: int, action: str, staff: User, details: str, name: str | None = None) -> None:
    """Write to the customer's activity log (they see what Keepit staff did and why)."""
    async with billing.in_workspace(db, workspace_id):
        from app.services.audit import log_audit
        await log_audit(db, action, "workspace", workspace_id, name, user_id=None, details=f"Keepit staff ({staff.name}): {details}")


# ------------------------------------------------------------------ overview and workspaces
@router.get("/overview")
async def overview(db: AsyncSession = DB, staff=STAFF):
    now = datetime.now(timezone.utc)
    async with system_scope(db):
        wss = list((await db.execute(select(Workspace).where(Workspace.is_internal.is_(False)))).scalars())
        pending = (await db.execute(select(func.count(Payment.id)).where(Payment.status == "pending"))).scalar() or 0
        year_start = now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
        revenue = (await db.execute(select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.status == "approved", Payment.reviewed_at >= year_start))).scalar() or 0
    pro = [w for w in wss if not w.is_demo and plans.effective_plan(w) == plans.PRO]
    return {
        "workspaces": len(wss), "pro": len(pro), "free": len([w for w in wss if not w.is_demo]) - len(pro),
        "in_grace": len([w for w in wss if plans.in_grace(w)]),
        "archived": len([w for w in wss if w.status == "archived"]), "suspended": len([w for w in wss if w.status == "suspended"]),
        "closed": len([w for w in wss if w.status == "closed"]),
        "renewing_30d": len([w for w in pro if w.plan_expires_at and now <= w.plan_expires_at <= now + timedelta(days=30)]),
        "pending_payments": pending, "revenue_this_year": int(revenue), "currency": "MMK",
        "price": (await _price_out(db)),
    }


def _ws_out(w: Workspace, counts: dict | None = None, owner: str | None = None) -> dict:
    return {"id": w.id, "name": w.name, "slug": w.slug, "plan": plans.effective_plan(w), "stored_plan": w.plan,
            "plan_expires_at": w.plan_expires_at, "in_grace": plans.in_grace(w), "status": w.status,
            "status_reason": w.status_reason, "archived_at": w.archived_at, "is_demo": w.is_demo,
            "closed_at": w.closed_at, "delete_after": w.delete_after, "admin_mfa_required": w.admin_mfa_required,
            "created_at": w.created_at, "owner_email": owner, **(counts or {})}


async def _counts(db: AsyncSession, ids: list[int]) -> dict[int, dict]:
    from app.models.asset import Asset
    from app.models.record import Record
    out = {i: {"users": 0, "assets": 0, "records": 0} for i in ids}
    if not ids:
        return out
    for key, model, cond in (
        ("users", User, (User.support_for_id.is_(None), User.is_platform_admin.is_(False))),
        ("assets", Asset, (Asset.deleted_at.is_(None),)),
        ("records", Record, (Record.deleted_at.is_(None),)),
    ):
        rows = await db.execute(select(model.workspace_id, func.count()).where(model.workspace_id.in_(ids), *cond).group_by(model.workspace_id))
        for wid, n in rows.all():
            out[wid][key] = n
    return out


async def _owners(db: AsyncSession, ids: list[int]) -> dict[int, str]:
    rows = await db.execute(select(User.workspace_id, User.email).where(
        User.workspace_id.in_(ids), User.is_superuser.is_(True), User.support_for_id.is_(None),
        User.invitation_pending.is_(False)).order_by(User.workspace_id, User.id))
    out: dict[int, str] = {}
    for wid, email in rows.all():
        out.setdefault(wid, email)
    return out


@router.get("/workspaces")
async def workspaces(search: str | None = Query(None, max_length=100), status: str | None = Query(None, max_length=20),
                     db: AsyncSession = DB, staff=STAFF):
    async with system_scope(db):
        q = select(Workspace).where(Workspace.is_internal.is_(False)).order_by(Workspace.created_at.desc()).limit(1000)
        if search:
            like = f"%{search.strip()}%"
            owner_ws = select(User.workspace_id).where(User.email.ilike(like))
            q = q.where(or_(Workspace.name.ilike(like), Workspace.slug.ilike(like), Workspace.id.in_(owner_ws)))
        wss = list((await db.execute(q)).scalars())
        ids = [w.id for w in wss]
        counts, owners = await _counts(db, ids), await _owners(db, ids)
    out = [_ws_out(w, counts[w.id], owners.get(w.id)) for w in wss]
    if status == "pro":
        out = [w for w in out if w["plan"] == "pro" and not w["is_demo"]]
    elif status == "free":
        out = [w for w in out if w["plan"] == "free"]
    elif status in ("grace",):
        out = [w for w in out if w["in_grace"]]
    elif status in ("archived", "suspended", "closed"):
        out = [w for w in out if w["status"] == status]
    return out


@router.get("/workspaces/{workspace_id}")
async def workspace_detail(workspace_id: int, db: AsyncSession = DB, staff=STAFF):
    async with system_scope(db):
        w = await db.get(Workspace, workspace_id)
        if w is None or w.is_internal:
            raise NotFoundException("Workspace not found")
        usage = await plans.usage(db, w.id)
        owners = await _owners(db, [w.id])
        admins = list((await db.execute(select(User).where(
            User.workspace_id == w.id, User.support_for_id.is_(None), User.is_platform_admin.is_(False))
            .order_by(User.is_superuser.desc(), User.name))).scalars())
        payments = list((await db.execute(select(Payment).where(Payment.workspace_id == w.id).order_by(Payment.created_at.desc()))).scalars())
        visits = list((await db.execute(select(SupportAccess, User.name).join(User, User.id == SupportAccess.staff_user_id)
                                        .where(SupportAccess.workspace_id == w.id).order_by(SupportAccess.id.desc()).limit(50))).all())
        from app.models.audit import AuditLog
        log = list((await db.execute(select(AuditLog).where(AuditLog.workspace_id == w.id).order_by(AuditLog.id.desc()).limit(50))).scalars())
    return {
        **_ws_out(w, None, owners.get(w.id)), "usage": usage, "limits": await plans.free_limits(db),
        "people": [{"id": u.id, "name": u.name, "email": u.email, "is_admin": u.is_superuser, "is_active": u.is_active,
                    "invited": u.invitation_pending, "mfa": bool(u.mfa_secret), "last_login": u.last_login} for u in admins],
        # False: this server asks nobody for an authenticator, so the workspace's own switch has no effect.
        "server_requires_admin_mfa": get_settings().REQUIRE_ADMIN_MFA,
        "payments": [billing.payment_out(p) for p in payments],
        "support_visits": [{"staff_name": n, "reason": v.reason, "started_at": v.started_at, "ended_at": v.ended_at,
                            "expires_at": v.expires_at} for v, n in visits],
        "activity": [{"id": a.id, "action": a.action, "details": a.details, "entity_name": a.entity_name,
                      "timestamp": a.timestamp} for a in log],
    }


class PlanChange(Reason):
    # extend: add days to Pro; until: Pro until a date; end: back to Free now
    action: str = Field(pattern="^(extend|until|end)$")
    days: int | None = Field(default=None, ge=1, le=3660)
    until: datetime | None = None


@router.post("/workspaces/{workspace_id}/plan")
async def change_plan(workspace_id: int, data: PlanChange, db: AsyncSession = DB, staff=STAFF):
    now = datetime.now(timezone.utc)
    async with system_scope(db):
        w = (await db.execute(select(Workspace).where(Workspace.id == workspace_id).with_for_update())).scalar_one_or_none()
        if w is None or w.is_internal:
            raise NotFoundException("Workspace not found")
        if data.action == "extend":
            if not data.days:
                raise ValidationException("How many days?")
            base = w.plan_expires_at if w.plan == plans.PRO and w.plan_expires_at and w.plan_expires_at > now else now
            w.plan, w.plan_expires_at = plans.PRO, base + timedelta(days=data.days)
            what = f"Pro extended by {data.days} days, until {w.plan_expires_at.date().isoformat()}"
        elif data.action == "until":
            if not data.until or (data.until.tzinfo and data.until <= now):
                raise ValidationException("Choose a date in the future")
            until = data.until if data.until.tzinfo else data.until.replace(tzinfo=timezone.utc)
            w.plan, w.plan_expires_at = plans.PRO, until
            what = f"Pro until {until.date().isoformat()}"
        else:
            w.plan, w.plan_expires_at = plans.FREE, None
            what = "moved to the Free plan"
        w.renewal_notice = None
        if w.status == "archived" and plans.effective_plan(w) == plans.PRO:
            w.status, w.archived_at, w.status_reason = "active", None, None
            what += "; workspace restored"
        await db.flush()
    await _audit(db, w.id, "platform.plan_change", staff, f"{what}. Reason: {data.reason.strip()}", w.name)
    return _ws_out(w)


class StatusChange(Reason):
    status: str = Field(pattern="^(active|suspended)$")


@router.post("/workspaces/{workspace_id}/status")
async def change_status(workspace_id: int, data: StatusChange, db: AsyncSession = DB, staff=STAFF):
    async with system_scope(db):
        w = (await db.execute(select(Workspace).where(Workspace.id == workspace_id).with_for_update())).scalar_one_or_none()
        if w is None or w.is_internal or w.is_demo:
            raise NotFoundException("Workspace not found")
        if data.status == "suspended":
            w.status, w.status_reason = "suspended", data.reason.strip()
        else:
            # Reactivating also undoes an owner's closure (and its deletion date).
            w.status, w.status_reason, w.archived_at = "active", None, None
            w.closed_at, w.closed_by_name, w.delete_after = None, None, None
        await db.flush()
    verb = "suspended the workspace" if data.status == "suspended" else "reactivated the workspace"
    await _audit(db, w.id, f"platform.{'suspend' if data.status == 'suspended' else 'reactivate'}", staff,
                 f"{verb}. Reason: {data.reason.strip()}", w.name)
    return _ws_out(w)


class AdminMfaChange(Reason):
    required: bool


@router.post("/workspaces/{workspace_id}/admin-mfa")
async def change_admin_mfa(workspace_id: int, data: AdminMfaChange, db: AsyncSession = DB, staff=STAFF):
    """Must this workspace's admins use an authenticator? Authenticators people already set up stay on."""
    async with system_scope(db):
        w = (await db.execute(select(Workspace).where(Workspace.id == workspace_id).with_for_update())).scalar_one_or_none()
        if w is None or w.is_internal:
            raise NotFoundException("Workspace not found")
        w.admin_mfa_required = data.required
        await db.flush()
    what = "admins must use an authenticator app" if data.required else "admins no longer have to use an authenticator app"
    await _audit(db, w.id, "platform.admin_mfa", staff, f"{what}. Reason: {data.reason.strip()}", w.name)
    return _ws_out(w)


class AccessIn(BaseModel):
    reason: str = Field(min_length=10, max_length=1000)


@router.post("/workspaces/{workspace_id}/access")
async def open_workspace(workspace_id: int, data: AccessIn, request: Request, response: Response, db: AsyncSession = DB, staff=STAFF):
    """Work inside a customer's workspace as Keepit support (full access, logged, ends after a few hours)."""
    row, _ = await support.start_visit(db, staff, workspace_id, data.reason)
    tokens = await auth_service.start_session(db, row, "Keepit support", lifetime=timedelta(hours=support.SUPPORT_HOURS), proof="support")
    return _tokens(request, response, tokens)


@router.post("/support/exit")
async def leave_workspace(request: Request, response: Response, db: AsyncSession = DB, user=Depends(get_current_user)):
    """End a support visit and go back to the console (signed in as the staff member again)."""
    if user.support_for_id is None:
        raise ConflictException("You are not in a support visit")
    staff = await support.end_visit(db, user)
    return _tokens(request, response, await auth_service.start_session(db, staff, "back from support"))


def _admin_out(u: User, staff: User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email, "username": u.username, "is_active": u.is_active,
            "mfa": bool(u.mfa_secret), "last_login": u.last_login, "you": u.id == staff.id,
            "is_owner": u.is_platform_owner, "invited": u.invitation_pending}


@router.get("/admins")
async def admins(db: AsyncSession = DB, staff=STAFF):
    """Keepit staff. Keepit's owner adds and removes them here."""
    rows = (await db.execute(select(User).where(
        User.workspace_id == staff.workspace_id, User.is_platform_admin.is_(True), User.support_for_id.is_(None))
        .order_by(User.is_platform_owner.desc(), User.name))).scalars()
    return [_admin_out(u, staff) for u in rows]


def _owner_only(staff: User) -> None:
    if not staff.is_platform_owner:
        raise ForbiddenException("Only Keepit's owner can add or remove platform admins")


async def _staff_member(db: AsyncSession, staff: User, admin_id: int) -> User:
    u = await db.get(User, admin_id)
    if u is None or u.workspace_id != staff.workspace_id or not u.is_platform_admin or u.support_for_id is not None:
        raise NotFoundException("Platform admin not found")
    return u


class AdminIn(BaseModel):
    email: str = Field(min_length=3, max_length=255, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    name: str = Field(min_length=1, max_length=255)


@router.post("/admins", status_code=201)
async def add_admin(data: AdminIn, db: AsyncSession = DB, staff=STAFF):
    """Invite a new platform admin. The email must not be used anywhere in Keepit: staff
    never belong to customer workspaces. They choose a password from the email link and
    set up an authenticator before the console opens."""
    _owner_only(staff)
    from app.services.audit import log_audit
    from app.services.identity import _same_email
    from app.services.signup import _username_from, send_invitation, unusable_password
    email = data.email.strip().lower()
    async with system_scope(db):
        if (await db.scalar(select(func.count(User.id)).where(_same_email(email)))):
            raise ConflictException("This email already uses Keepit. Platform admins need an email that is not in any workspace.")
        base, n = _username_from(email), 1
        username = base
        while await db.scalar(select(func.count(User.id)).where(User.workspace_id == staff.workspace_id, func.lower(User.username) == username.lower())):
            n += 1
            username = f"{base}{n}"
    u = User(email=email, username=username, name=data.name.strip(), hashed_password=unusable_password(),
             is_superuser=True, is_platform_admin=True, invitation_pending=True)
    db.add(u)
    await db.flush()
    await send_invitation(db, u, staff)
    await log_audit(db, "platform.admin_add", "user", u.id, u.email, user_id=staff.id, details=f"Invited {u.name} as a platform admin")
    return _admin_out(u, staff)


@router.post("/admins/{admin_id}/resend")
async def resend_admin_invite(admin_id: int, db: AsyncSession = DB, staff=STAFF):
    _owner_only(staff)
    from app.services.signup import send_invitation
    u = await _staff_member(db, staff, admin_id)
    if not u.invitation_pending:
        raise ConflictException("They have already accepted")
    await send_invitation(db, u, staff)
    return _admin_out(u, staff)


class AdminUpdate(BaseModel):
    is_active: bool


@router.put("/admins/{admin_id}")
async def update_admin(admin_id: int, data: AdminUpdate, db: AsyncSession = DB, staff=STAFF):
    """Switch a platform admin off (signed out at once, open support visits end) or back on."""
    _owner_only(staff)
    from app.services.audit import log_audit
    u = await _staff_member(db, staff, admin_id)
    if u.id == staff.id or u.is_platform_owner:
        raise ConflictException("Keepit's owner cannot be switched off")
    u.is_active = data.is_active
    if not data.is_active:
        u.session_version += 1
        async with system_scope(db):
            for row in (await db.execute(select(User).where(User.support_for_id == u.id))).scalars():
                row.is_active, row.session_version = False, row.session_version + 1
            await db.flush()
    await log_audit(db, "platform.admin_update", "user", u.id, u.email, user_id=staff.id,
                    details="Switched on" if data.is_active else "Switched off")
    return _admin_out(u, staff)


@router.delete("/admins/{admin_id}", status_code=204)
async def cancel_admin_invite(admin_id: int, db: AsyncSession = DB, staff=STAFF):
    """Withdraw an invitation nobody has accepted yet (accepted admins are switched off instead)."""
    _owner_only(staff)
    from sqlalchemy import delete
    from app.models.credentials import PasswordResetToken
    from app.services.audit import log_audit
    u = await _staff_member(db, staff, admin_id)
    if not u.invitation_pending:
        raise ConflictException("They have accepted already; switch them off instead")
    await db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id == u.id))
    await log_audit(db, "platform.admin_remove", "user", u.id, u.email, user_id=staff.id, details="Invitation withdrawn")
    await db.delete(u)
    return Response(status_code=204)


# ------------------------------------------------------------------ payments
@router.get("/payments")
async def payments(status: str | None = Query("pending", max_length=20), db: AsyncSession = DB, staff=STAFF):
    async with system_scope(db):
        q = select(Payment, Workspace.name).join(Workspace, Workspace.id == Payment.workspace_id).order_by(Payment.created_at.desc()).limit(500)
        if status and status != "all":
            q = q.where(Payment.status == status)
        rows = (await db.execute(q)).all()
    return [billing.payment_out(p, name) for p, name in rows]


@router.get("/payments/{payment_id}/slip")
async def payment_slip(payment_id: int, db: AsyncSession = DB, staff=STAFF):
    async with system_scope(db):
        p = (await db.execute(select(Payment).where(Payment.id == payment_id).options(undefer(Payment.slip_data)))).scalar_one_or_none()
    if p is None:
        raise NotFoundException("Payment not found")
    return Response(p.slip_data, media_type=p.slip_mime,
                    headers={"Content-Disposition": f"inline; filename*=UTF-8''{quote(p.slip_name)}", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


@router.get("/payments/{payment_id}/receipt")
async def payment_receipt(payment_id: int, db: AsyncSession = DB, staff=STAFF):
    async with system_scope(db):
        p = await db.get(Payment, payment_id)
        ws = await db.get(Workspace, p.workspace_id) if p else None
    if p is None or p.status != "approved":
        raise NotFoundException("No receipt for this payment")
    return Response(billing.receipt_pdf(p, ws), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{p.receipt_number}.pdf"'})


class ApproveIn(BaseModel):
    note: str | None = Field(default=None, max_length=1000)


@router.post("/payments/{payment_id}/approve")
async def approve_payment(payment_id: int, data: ApproveIn, db: AsyncSession = DB, staff=STAFF):
    return billing.payment_out(await billing.approve(db, staff, payment_id, data.note))


@router.post("/payments/{payment_id}/reject")
async def reject_payment(payment_id: int, data: Reason, db: AsyncSession = DB, staff=STAFF):
    return billing.payment_out(await billing.reject(db, staff, payment_id, data.reason))


# ------------------------------------------------------------------ price
async def _price_out(db: AsyncSession) -> dict:
    p = await billing.current_price(db)
    return {"id": p.id, "amount": p.amount, "currency": p.currency, "effective_from": p.effective_from, "note": p.note}


@router.get("/prices")
async def prices(db: AsyncSession = DB, staff=STAFF):
    rows = (await db.execute(select(PlanPrice).order_by(PlanPrice.effective_from.desc(), PlanPrice.id.desc()))).scalars()
    return {"current": await _price_out(db),
            "history": [{"id": p.id, "amount": p.amount, "currency": p.currency, "effective_from": p.effective_from,
                         "note": p.note, "created_by": p.created_by} for p in rows]}


class PriceIn(BaseModel):
    amount: int = Field(ge=1000, le=10_000_000_000)
    note: str | None = Field(default=None, max_length=500)


@router.post("/prices", status_code=201)
async def set_price(data: PriceIn, db: AsyncSession = DB, staff=STAFF):
    """A new yearly Pro price. Payments already sent keep their price; it applies from the next one."""
    db.add(PlanPrice(amount=data.amount, currency="MMK", note=(data.note or "").strip() or None, created_by=staff.email))
    await db.flush()
    from app.services.audit import log_audit
    await log_audit(db, "platform.price_change", "plan_price", None, billing.money(data.amount), user_id=staff.id,
                    details=data.note)
    return await _price_out(db)


# ------------------------------------------------------------------ Free plan limits
class FreeLimitsIn(BaseModel):
    users: int = Field(ge=1, le=10_000)
    assets: int = Field(ge=0, le=1_000_000)
    records: int = Field(ge=0, le=1_000_000)
    record_types: int = Field(ge=0, le=1_000)
    documents: int = Field(ge=0, le=1_000_000)


def _limits_out(limits: dict[str, int]) -> dict:
    return {"limits": limits, "defaults": plans.FREE_LIMITS, "labels": plans.LIMIT_LABELS}


@router.get("/free-limits")
async def get_free_limits(db: AsyncSession = DB, staff=STAFF):
    return _limits_out(await plans.free_limits(db))


@router.put("/free-limits")
async def set_free_limits(data: FreeLimitsIn, db: AsyncSession = DB, staff=STAFF):
    """What every Free workspace may hold. Lowering a limit deletes nothing: a workspace
    over it simply cannot add more (and the billing cycle treats it as over the Free plan)."""
    import json
    from app.models.settings import SystemSetting
    from app.services.audit import log_audit
    before = await plans.free_limits(db)
    new = data.model_dump()
    row = (await db.execute(select(SystemSetting).where(SystemSetting.workspace_id == staff.workspace_id,
                                                        SystemSetting.key == plans.FREE_LIMITS_KEY))).scalar_one_or_none()
    if row is None:
        db.add(SystemSetting(key=plans.FREE_LIMITS_KEY, value=json.dumps(new), description="Free plan limits (console)"))
    else:
        row.value = json.dumps(new)
    await db.flush()
    changed = ", ".join(f"{plans.LIMIT_LABELS[k]} {before[k]} → {v}" for k, v in new.items() if before.get(k) != v)
    await log_audit(db, "platform.free_limits", "plan", None, "Free plan limits", user_id=staff.id, details=changed or "No change")
    return _limits_out(await plans.free_limits(db))


# ------------------------------------------------------------------ payment methods
class MethodIn(BaseModel):
    kind: str = Field(pattern="^(kbzpay|wavepay|ayapay|bank)$")
    label: str = Field(min_length=1, max_length=100)
    account_name: str | None = Field(default=None, max_length=255)
    account_number: str | None = Field(default=None, max_length=100)
    bank_name: str | None = Field(default=None, max_length=255)
    instructions: str | None = Field(default=None, max_length=2000)
    active: bool = True
    sort_order: int = 0


@router.get("/payment-methods")
async def methods(db: AsyncSession = DB, staff=STAFF):
    rows = (await db.execute(select(PaymentMethod).order_by(PaymentMethod.sort_order, PaymentMethod.id))).scalars()
    return [billing.method_out(m) for m in rows]


@router.post("/payment-methods", status_code=201)
async def add_method(data: MethodIn, db: AsyncSession = DB, staff=STAFF):
    m = PaymentMethod(**data.model_dump())
    db.add(m)
    await db.flush()
    from app.services.audit import log_audit
    await log_audit(db, "platform.payment_method", "payment_method", m.id, m.label, user_id=staff.id, details="Added")
    return billing.method_out(m)


@router.put("/payment-methods/{method_id}")
async def update_method(method_id: int, data: MethodIn, db: AsyncSession = DB, staff=STAFF):
    m = await db.get(PaymentMethod, method_id)
    if m is None:
        raise NotFoundException("Payment method not found")
    for k, v in data.model_dump().items():
        setattr(m, k, v)
    await db.flush()
    from app.services.audit import log_audit
    await log_audit(db, "platform.payment_method", "payment_method", m.id, m.label, user_id=staff.id, details="Changed")
    return billing.method_out(m)


@router.delete("/payment-methods/{method_id}", status_code=204)
async def delete_method(method_id: int, db: AsyncSession = DB, staff=STAFF):
    m = await db.get(PaymentMethod, method_id)
    if m is None:
        raise NotFoundException("Payment method not found")
    from app.services.audit import log_audit
    await log_audit(db, "platform.payment_method", "payment_method", m.id, m.label, user_id=staff.id, details="Deleted")
    await db.delete(m)


@router.put("/payment-methods/{method_id}/qr")
async def upload_qr(method_id: int, file: UploadFile = File(...), db: AsyncSession = DB, staff=STAFF):
    m = await db.get(PaymentMethod, method_id)
    if m is None:
        raise NotFoundException("Payment method not found")
    from app.services.uploads import real_type
    data = await file.read(2 * 1024 * 1024 + 1)
    mime = real_type(data)
    if mime not in billing.QR_TYPES or not data or len(data) > 2 * 1024 * 1024:
        raise ValidationException("Upload the QR code as a PNG, JPG or WebP image of up to 2 MB")
    m.qr_data, m.qr_mime = data, mime
    await db.flush()
    return billing.method_out(m)


@router.delete("/payment-methods/{method_id}/qr")
async def remove_qr(method_id: int, db: AsyncSession = DB, staff=STAFF):
    m = await db.get(PaymentMethod, method_id)
    if m is None:
        raise NotFoundException("Payment method not found")
    m.qr_data, m.qr_mime = None, None
    await db.flush()
    return billing.method_out(m)


@router.get("/payment-methods/{method_id}/qr")
async def method_qr(method_id: int, db: AsyncSession = DB, staff=STAFF):
    m = (await db.execute(select(PaymentMethod).where(PaymentMethod.id == method_id).options(undefer(PaymentMethod.qr_data)))).scalar_one_or_none()
    if m is None or not m.qr_data:
        raise NotFoundException("No QR code")
    return Response(m.qr_data, media_type=m.qr_mime, headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})
