import asyncio
import logging

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.security import hash_password
from app.db.session import AsyncSessionLocal, use_workspace
from app.models.reference import ReferenceItem
from app.models.workspace import DEMO_WORKSPACE_ID, Workspace
from app.models.user import User, Role, Permission
from app.models.record_type import RecordType, RecordField, RecordFieldOption
from app.services.access_levels import system_roles

logger = logging.getLogger("seed")

RETIRED_PERMISSIONS = ["extraction.run"]

PERMISSIONS = [
    "record.view", "record.create", "record.edit", "record.delete",
    "record_type.view", "record_type.create", "record_type.edit", "record_type.delete",
    "field.view", "field.create", "field.edit", "field.delete",
    "report.view", "report.export",
    "user.view", "user.create", "user.edit", "user.delete",
    "reminder.view", "reminder.create", "reminder.edit", "reminder.delete",
    "notification.view", "bot.create", "audit.view", "settings.view", "settings.edit",
    "employee.manage",
    # Asset management (from AssetWise)
    "employee.view",
    "asset.view", "asset.create", "asset.edit", "asset.delete",
    "itlog.view", "itlog.manage",
    "document.view", "document.upload", "document.edit", "document.delete",
    "assistant.use", "reference.manage",
]

# Structured access roles (Assets/Records levels, Workspace admin, AI assistant).
# Descriptions and permission sets live in services/access_levels.py.
ROLES = {name: {"is_system": True, **data} for name, data in system_roles().items()}

REFERENCE_DEFAULTS = {
    "asset_type": ["Laptop", "Desktop", "Monitor", "Phone", "Tablet", "Printer", "Server", "Network", "UPS", "Other"],
    "brand": ["Apple", "Dell", "HP", "Lenovo", "Samsung", "Asus", "Acer", "Microsoft"],
    "location": ["Head Office", "Warehouse"],
    "write_off_reason": ["Broken", "Lost", "Stolen", "Given away", "Traded in", "Sold", "Recycled", "Too old"],
}

ASSET_TYPE_TEMPLATES = {
    "Laptop": ["cpu", "gpu", "ram", "storage", "screenSize"],
    "Desktop": ["cpu", "gpu", "ram", "storage"],
    "Monitor": ["screenSize"],
    "Phone": ["storage", "screenSize"],
}


async def sync_permissions_and_roles(db: AsyncSession) -> None:
    """Idempotent: add new permissions, keep system roles current, retire old ones."""
    existing = {p.name: p for p in (await db.execute(select(Permission))).scalars().all()}
    for name in PERMISSIONS:
        if name not in existing:
            p = Permission(name=name, description=f"Permission to {name.replace('.', ' ')}")
            db.add(p)
            existing[name] = p
    # Permissions for removed features (AI document extraction, 2026-11).
    for name in RETIRED_PERMISSIONS:
        if name in existing:
            await db.delete(existing.pop(name))
    await db.flush()
    roles = {r.name: r for r in (await db.execute(select(Role).options(selectinload(Role.permissions)))).scalars().all()}
    for role_name, data in ROLES.items():
        perms = [existing[p] for p in dict.fromkeys(data["permissions"]) if p in existing]
        role = roles.get(role_name)
        if role is None:
            role = Role(name=role_name, description=data["description"], is_system=True, scope=data["scope"], level=data["level"])
            role.permissions = perms
            db.add(role)
        elif role.is_system:
            role.description, role.scope, role.level = data["description"], data["scope"], data["level"]
            role.permissions = perms
    # Retire system roles from the old single-role model (Super Admin, Admin, Editor, IT Staff, Viewer).
    for name, role in roles.items():
        if role.is_system and name not in ROLES:
            await db.delete(role)
    await db.flush()


async def seed_reference_data(db: AsyncSession) -> None:
    """Starter lists for the workspace the session is scoped to."""
    from app.models.asset import AssetTypeTemplate
    for kind, names in REFERENCE_DEFAULTS.items():
        for i, name in enumerate(names):
            db.add(ReferenceItem(kind=kind, name=name, sort_order=i))
    for asset_type, attrs in ASSET_TYPE_TEMPLATES.items():
        db.add(AssetTypeTemplate(asset_type=asset_type, attributes=attrs))
    await db.flush()


# Default reminders for the starter types (days before the renewal/expiry date).
STARTER_REMINDER_DAYS = {"license": (30, 7, 1, 0), "subscription": (7, 3, 1, 0), "domain": (7, 3, 1, 0)}

RECORD_TYPES = [
    {
        "name": "Subscription", "icon": "refresh-cw",
        "fields": [
            ("Provider", "text", True), ("Account / Username", "text", False), ("Category", "select", False),
            ("Cost", "currency", False), ("Currency", "select", False), ("Billing Cycle", "select", False),
            ("Start Date", "date", False), ("Renewal Date", "date", True), ("Auto Renewal", "boolean", False),
            ("Status", "select", False), ("Payment Method", "text", False), ("URL", "url", False), ("Notes", "long_text", False),
        ],
        "options": {
            "Category": ["Software", "Cloud", "Media", "Other"],
            "Currency": ["USD", "EUR", "GBP", "MMK"],
            "Billing Cycle": ["Monthly", "Quarterly", "Yearly", "One-time"],
            "Status": ["Active", "Expired", "Cancelled", "Pending"],
        },
    },
    {
        "name": "Domain", "icon": "globe",
        "fields": [
            ("Domain Name", "text", True), ("Registrar", "text", False), ("Registrant / Owner", "text", False),
            ("Registration Date", "date", False), ("Expiry Date", "date", True), ("Auto Renewal", "boolean", False),
            ("Cost", "currency", False), ("Currency", "select", False), ("DNS Provider", "text", False),
            ("Account", "text", False), ("Status", "select", False), ("URL", "url", False), ("Notes", "long_text", False),
        ],
        "options": {"Currency": ["USD", "EUR", "GBP", "MMK"], "Status": ["Active", "Expired", "Pending", "Suspended"]},
    },
    {
        "name": "License", "icon": "key",
        "fields": [
            ("Product Name", "text", True), ("Vendor", "text", False), ("License Type", "select", False),
            ("License Key", "text", False), ("Assigned To", "text", False), ("Number of Seats", "integer", False),
            ("Purchase Date", "date", False), ("Expiry Date", "date", True), ("Auto Renewal", "boolean", False),
            ("Cost", "currency", False), ("Currency", "select", False), ("Status", "select", False),
            ("Vendor URL", "url", False), ("Notes", "long_text", False),
        ],
        "options": {
            "License Type": ["Perpetual", "Subscription", "Volume", "OEM"],
            "Currency": ["USD", "EUR", "GBP", "MMK"],
            "Status": ["Active", "Expired", "Revoked", "Pending"],
        },
    },
]


async def seed_record_types(db: AsyncSession, created_by: int | None = None) -> None:
    """The starter record types (Subscription, Domain, License) for a new workspace."""
    for rt_data in RECORD_TYPES:
        rt = RecordType(name=rt_data["name"], slug=rt_data["name"].lower(), description=f"{rt_data['name']} records",
                        icon=rt_data["icon"], created_by=created_by)
        db.add(rt)
        await db.flush()
        for order, (field_name, field_type, required) in enumerate(rt_data["fields"]):
            field = RecordField(record_type_id=rt.id, name=field_name, slug=field_name.lower().replace(" / ", "_").replace(" ", "_").replace("/", "_"),
                field_type=field_type, required=required, display_order=order)
            db.add(field)
            await db.flush()
            options = rt_data.get("options", {}).get(field_name, [])
            for opt_order, opt_val in enumerate(options):
                db.add(RecordFieldOption(field_id=field.id, value=opt_val, label=opt_val, display_order=opt_order))
            # The renewal/expiry date drives Renewals and reminders, so new workspaces work at once.
            if field_name in ("Renewal Date", "Expiry Date"):
                rt.reminder_field_id = field.id
        from app.models.reminder import ReminderRule
        for days in STARTER_REMINDER_DAYS.get(rt.slug, (7, 3, 1, 0)):
            db.add(ReminderRule(record_type_id=rt.id, name="On the day" if days == 0 else f"{days} days before", days_before=days, active=True))
    await db.flush()


async def ensure_demo_workspace(db: AsyncSession) -> Workspace:
    ws = await db.get(Workspace, DEMO_WORKSPACE_ID)
    if ws is None:
        ws = Workspace(id=DEMO_WORKSPACE_ID, name="Demo", slug="demo", plan="pro", is_demo=True)
        db.add(ws)
        await db.flush()
        await db.execute(text("SELECT setval(pg_get_serial_sequence('workspaces', 'id'), GREATEST((SELECT max(id) FROM workspaces), 1))"))
    return ws


async def provision_workspace(db: AsyncSession, name: str, slug: str, admin: dict) -> tuple[Workspace, User]:
    """Create a workspace with its starter lists and record types and its first
    workspace admin. ``admin`` holds email, username, name and hashed_password.
    Leaves the session scoped to the new workspace."""
    ws = Workspace(name=name, slug=slug)
    db.add(ws)
    await db.flush()
    await use_workspace(db, ws.id)
    await seed_reference_data(db)
    user = User(is_active=True, is_superuser=True, is_owner=True, **admin)
    db.add(user)
    await db.flush()
    await seed_record_types(db, created_by=user.id)
    return ws, user


async def ensure_launch_price(db: AsyncSession):
    """Keepit Pro needs a price before anyone can pay (migration 0017 adds it too)."""
    from app.models.billing import PlanPrice
    if not (await db.execute(select(PlanPrice.id).limit(1))).first():
        db.add(PlanPrice(amount=2_000_000, currency="MMK", note="Launch price"))
        await db.flush()


async def seed(db: AsyncSession):
    """Idempotent start-up seed: global permissions and roles, then the demo workspace."""
    await use_workspace(db, None)
    await sync_permissions_and_roles(db)
    await ensure_launch_price(db)
    await ensure_demo_workspace(db)
    await use_workspace(db, DEMO_WORKSPACE_ID)
    if not (await db.execute(select(ReferenceItem.id).where(ReferenceItem.workspace_id == DEMO_WORKSPACE_ID).limit(1))).first():
        await seed_reference_data(db)
    if (await db.execute(select(User.id).where(User.workspace_id == DEMO_WORKSPACE_ID).limit(1))).first():
        await db.commit()
        logger.info("Users exist; synced permissions/roles only")
        return

    logger.info("Seeding admin user...")
    from app.core.config import get_settings
    settings = get_settings()
    bootstrap = settings.BOOTSTRAP_ADMIN_PASSWORD
    if settings.APP_ENV == 'production' and (not bootstrap or len(bootstrap) < 14 or bootstrap == 'admin12345'):
        raise ValueError('Production bootstrap requires BOOTSTRAP_ADMIN_PASSWORD (at least 14 characters)')
    admin = User(email="admin@example.com", username="admin", name="Admin", hashed_password=hash_password(bootstrap or "admin12345"),
                 is_active=True, is_superuser=True, is_owner=True, must_change_password=settings.APP_ENV == "production")
    db.add(admin)

    logger.info("Seeding record types...")
    await seed_record_types(db)
    await db.commit()
    logger.info("Seeding completed")


async def run_seed():
    async with AsyncSessionLocal() as db:
        await seed(db)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(run_seed())
