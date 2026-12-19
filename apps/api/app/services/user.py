from sqlalchemy import select, func, delete
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import NotFoundException, ConflictException
from app.core.security import hash_password, verify_password
from app.models.user import User, Role, Permission
from app.models.user import UserRecordTypeAccess
from app.models.record_type import RecordType
from app.schemas.user import UserCreate, UserUpdate, RoleCreate, RoleUpdate
from app.services.audit import log_audit
from app.db.session import current_workspace_id


async def get_users(db: AsyncSession, page: int = 1, page_size: int = 25, search: str | None = None):
    # Keepit support rows (staff working in this workspace) are not the customer's users.
    # This workspace's people only (RLS enforces it too); Keepit support rows are not the customer's users.
    mine = (User.workspace_id == current_workspace_id(db), User.support_for_id.is_(None))
    query = select(User).where(*mine).options(selectinload(User.roles).selectinload(Role.permissions))
    count_query = select(func.count(User.id)).where(*mine)
    if search:
        query = query.where(User.name.ilike(f"%{search}%") | User.email.ilike(f"%{search}%"))
        count_query = count_query.where(User.name.ilike(f"%{search}%") | User.email.ilike(f"%{search}%"))
    total = (await db.execute(count_query)).scalar() or 0
    query = query.order_by(User.created_at.desc()).offset((page - 1) * page_size).limit(page_size)
    items = (await db.execute(query)).scalars().all()
    return items, total


async def get_user(db: AsyncSession, user_id: int) -> User:
    result = await db.execute(
        select(User).where(User.id == user_id)
        .options(selectinload(User.roles).selectinload(Role.permissions))
    )
    user = result.scalar_one_or_none()
    if not user:
        raise NotFoundException("User not found")
    return user


async def update_profile(db: AsyncSession, user: User, data) -> User:
    """Self-service profile edit (username / display name) - no special permission."""
    await db.refresh(user, with_for_update=True)
    if data.username and data.username != user.username:
        user.session_version += 1
        existing_name = await db.execute(
            select(User).where(User.workspace_id == user.workspace_id, User.username == data.username, User.id != user.id)
        )
        if existing_name.scalar_one_or_none():
            raise ConflictException(f"Username '{data.username}' is already taken")
        user.username = data.username
    if data.name:
        user.name = data.name
    await db.flush()
    await log_audit(db, "user.profile_update", "user", user.id, user.email, user_id=user.id)
    return user


async def email_taken(db: AsyncSession, email: str, except_id: int | None = None) -> bool:
    """Is this email used by anyone, in any workspace? (A workspace can only see its
    own users; a database function answers yes/no for all of them.)"""
    return bool((await db.execute(select(func.keepit_email_taken(email, except_id)))).scalar())


async def _email_in_workspace(db: AsyncSession, email: str, except_id: int | None = None) -> bool:
    q = select(User.id).where(User.workspace_id == current_workspace_id(db), func.lower(User.email) == email.lower())
    if except_id:
        q = q.where(User.id != except_id)
    return (await db.execute(q)).first() is not None


async def create_user(db: AsyncSession, data: UserCreate) -> User:
    from app.services.identity import used_elsewhere
    data.email = data.email.strip().lower()
    if await _email_in_workspace(db, data.email):
        raise ConflictException("Someone in this workspace already uses that email")
    from app.services.identity import STAFF_EMAIL_MESSAGE, is_staff_email
    if await is_staff_email(db, data.email):
        raise ConflictException(STAFF_EMAIL_MESSAGE)
    if data.password and await used_elsewhere(db, data.email, current_workspace_id(db)):
        # They have their own Keepit password; they join by accepting an invitation.
        raise ConflictException("This person already uses Keepit in another workspace. Leave the password blank to invite them.")
    existing_name = await db.execute(select(User).where(User.workspace_id == current_workspace_id(db), User.username == data.username))
    if existing_name.scalar_one_or_none():
        raise ConflictException(f"Username '{data.username}' is already taken")
    if data.password:
        user = User(email=data.email, username=data.username, name=data.name, hashed_password=hash_password(data.password), is_active=data.is_active)
    else:
        from app.services.signup import unusable_password
        user = User(email=data.email, username=data.username, name=data.name, hashed_password=unusable_password(),
                    is_active=data.is_active, invitation_pending=True)
    if data.role_id:
        role = await db.execute(select(Role).where(Role.id == data.role_id))
        r = role.scalar_one_or_none()
        if r:
            user.roles = [r]
    db.add(user)
    await db.flush()
    return await get_user(db, user.id)


async def update_user(db: AsyncSession, user_id: int, data: UserUpdate) -> User:
    user = await get_user(db, user_id)
    await db.refresh(user, with_for_update=True)
    user.session_version += 1
    from app.services.identity import used_elsewhere
    shared = await used_elsewhere(db, user.email, user.workspace_id)
    if data.email and data.email.strip().lower() != user.email.lower():
        if shared:
            raise ConflictException("This person also uses Keepit in another workspace, so only they can change their email.")
        if await email_taken(db, data.email, except_id=user_id):
            raise ConflictException("That email already has a Keepit account. Add them by invitation instead.")
        user.email = data.email.strip().lower()
    if data.username and data.username != user.username:
        existing_name = await db.execute(select(User).where(User.workspace_id == user.workspace_id, User.username == data.username, User.id != user_id))
        if existing_name.scalar_one_or_none():
            raise ConflictException(f"Username '{data.username}' is already taken")
        user.username = data.username
    if data.name is not None:
        user.name = data.name
    if data.is_active is not None:
        if user.is_owner and not data.is_active:
            raise ConflictException("The workspace owner cannot be deactivated. Hand over ownership first.")
        user.is_active = data.is_active
    if data.password is not None:
        if shared:
            raise ConflictException("This person also uses Keepit in another workspace, so they manage their own password.")
        user.hashed_password = hash_password(data.password)
        # An admin-set password is temporary: the user must choose their own.
        user.must_change_password = True
    if data.role_id is not None:
        role = await db.execute(select(Role).where(Role.id == data.role_id))
        r = role.scalar_one_or_none()
        if not r:
            raise NotFoundException("Role not found")
        user.roles = [r]
    await db.flush()
    return await get_user(db, user_id)


async def change_password(db: AsyncSession, user_id: int, current_password: str, new_password: str) -> None:
    result = await db.execute(
        select(User).where(User.id == user_id).options(selectinload(User.roles)).with_for_update()
        .execution_options(populate_existing=True)
    )
    user = result.scalar_one_or_none()
    if not user or not verify_password(current_password, user.hashed_password):
        raise ConflictException("Current password is incorrect")
    old_hash = user.hashed_password
    user.hashed_password = hash_password(new_password)
    user.must_change_password = False
    user.session_version += 1
    await db.flush()
    # The same password in every workspace this person belongs to.
    from app.services.identity import sync_identity
    await sync_identity(db, user, old_hash=old_hash, sign_out=True)


async def delete_user(db: AsyncSession, user_id: int) -> None:
    user = await get_user(db, user_id)
    if user.is_owner:
        raise ConflictException("The workspace owner cannot be deleted. Hand over ownership first.")
    await db.delete(user)


async def transfer_ownership(db: AsyncSession, actor: User, target_id: int) -> User:
    """Make another active person of this workspace its owner (and a system administrator)."""
    target = await get_user(db, target_id)
    if target.id == actor.id:
        raise ConflictException("You are already the owner")
    if not target.is_active or target.invitation_pending or target.is_platform_admin or target.support_for_id:
        raise ConflictException("Choose an active person who has accepted their invitation")
    owners = (await db.execute(select(User).where(User.workspace_id == target.workspace_id, User.is_owner.is_(True)).with_for_update())).scalars().all()
    # Owner and superuser are read from the database on every request, so nobody is signed out.
    for o in owners:
        o.is_owner = False
    target.is_owner, target.is_superuser = True, True
    await db.flush()
    return await get_user(db, target.id)


async def get_roles(db: AsyncSession):
    result = await db.execute(select(Role).options(selectinload(Role.permissions)).order_by(Role.name))
    return result.scalars().all()


async def _check_role_name(db: AsyncSession, name: str, role_id: int | None = None) -> None:
    """Custom role names must not repeat a system role or another role of this workspace."""
    clash = (await db.execute(select(Role.id).where(func.lower(Role.name) == name.strip().lower(), Role.id != (role_id or 0)))).first()
    if clash:
        raise ConflictException("A role with that name already exists")


async def create_role(db: AsyncSession, data: RoleCreate) -> Role:
    await _check_role_name(db, data.name)
    role = Role(name=data.name, description=data.description)
    if data.permission_ids:
        perms = await db.execute(select(Permission).where(Permission.id.in_(data.permission_ids)))
        role.permissions = list(perms.scalars().all())
    db.add(role)
    await db.flush()
    await db.refresh(role, ["permissions", "updated_at", "created_at"])
    return role


async def update_role(db: AsyncSession, role_id: int, data: RoleUpdate) -> Role:
    result = await db.execute(select(Role).where(Role.id == role_id).options(selectinload(Role.permissions)))
    role = result.scalar_one_or_none()
    if not role:
        raise NotFoundException("Role not found")
    if role.is_system or role.workspace_id is None:
        raise ConflictException("System roles cannot be changed")
    if data.name is not None:
        await _check_role_name(db, data.name, role.id)
        role.name = data.name
    if data.description is not None:
        role.description = data.description
    if data.permission_ids is not None:
        perms = await db.execute(select(Permission).where(Permission.id.in_(data.permission_ids)))
        role.permissions = list(perms.scalars().all())
    await db.flush()
    await db.refresh(role, ["permissions", "updated_at", "created_at"])
    return role


async def delete_role(db: AsyncSession, role_id: int) -> None:
    result = await db.execute(select(Role).where(Role.id == role_id))
    role = result.scalar_one_or_none()
    if not role:
        raise NotFoundException("Role not found")
    if role.is_system or role.workspace_id is None:
        raise ConflictException("System roles cannot be deleted")
    await db.delete(role)


async def get_permissions(db: AsyncSession):
    result = await db.execute(select(Permission).order_by(Permission.name))
    return result.scalars().all()


async def get_record_type_access(db: AsyncSession, user_id: int) -> list[int]:
    user = await get_user(db, user_id)
    result = await db.execute(
        select(UserRecordTypeAccess.record_type_id)
        .where(UserRecordTypeAccess.user_id == user.id)
        .order_by(UserRecordTypeAccess.record_type_id)
    )
    return list(result.scalars().all())


async def set_record_type_access(db: AsyncSession, user_id: int, record_type_ids: list[int]) -> list[int]:
    user = await get_user(db, user_id)
    wanted = sorted({int(tid) for tid in record_type_ids})
    if wanted:
        found = (await db.execute(select(RecordType.id).where(RecordType.id.in_(wanted)))).scalars().all()
        missing = [tid for tid in wanted if tid not in set(found)]
        if missing:
            raise NotFoundException(f"Record type(s) not found: {', '.join(str(m) for m in missing)}")
    current = set((await db.execute(
        select(UserRecordTypeAccess.record_type_id).where(UserRecordTypeAccess.user_id == user.id)
    )).scalars().all())
    to_remove = current - set(wanted)
    to_add = set(wanted) - current
    if to_remove:
        # diff only - deleting and re-inserting the same row in one flush runs
        # the INSERT before the DELETE and trips uq_user_record_type
        await db.execute(delete(UserRecordTypeAccess).where(
            UserRecordTypeAccess.user_id == user.id,
            UserRecordTypeAccess.record_type_id.in_(to_remove),
        ))
    for tid in to_add:
        db.add(UserRecordTypeAccess(user_id=user.id, record_type_id=tid))
    await db.flush()
    return wanted
