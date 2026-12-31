"""The showcase workspace: a made-up company whose screens appear on the landing page.

    docker compose exec backend python -m app.tools.showcase           # create and fill it (once)
    docker compose exec backend python -m app.tools.showcase --token   # print a session token for capturing screens

"Northwind Trading" is fictional: every name, email (example.com) and serial
comes from app.sample_data, so the landing page never shows a real customer's
data. Its owner has no usable password; screens are captured with a session
token printed here, which expires like any other session.
"""
import asyncio
import sys
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.db.session import AsyncSessionLocal, use_workspace
from app.models.settings import SystemSetting
from app.models.user import User
from app.models.workspace import Workspace

SLUG = "northwind-showcase"
CURRENCY = "USD"
OWNER = {"email": "thandar.win@example.com", "username": "thandar", "name": "Thandar Win"}


# The landing page speaks to companies anywhere, so the showcase has people and offices from many places.
FIRST = {"Male": ["Lucas", "Arjun", "Daniel", "Omar", "Mateo", "Kenji", "Noah", "Tomas", "Samuel", "Rafael", "Ethan", "Min Jun", "Karim", "Oliver", "Dev", "Leon", "Aung Ko", "Wei"],
         "Female": ["Chloe", "Sofia", "Priya", "Hana", "Elena", "Amara", "Grace", "Lina", "Isabel", "Mei", "Nora", "Fatima", "Julia", "Thiri", "Zoe", "Anya", "Ruth", "Camila"]}
LAST = ["Turner", "Reid", "Nair", "Okafor", "Rossi", "Sato", "Haddad", "Bennett", "Silva", "Novak", "Kim", "Lindgren", "Costa", "Wells", "Tan", "Fischer", "Moreau",
        "Hughes", "Mensah", "Garcia", "Patel", "Hlaing", "Carter", "Ahmed", "Walsh", "Nguyen"]
OFFICES = {"London": "United Kingdom", "Singapore": "Singapore", "Toronto": "Canada", "Madrid": "Spain", "Nairobi": "Kenya", "Sydney": "Australia",
           "Dubai": "United Arab Emirates", "Berlin": "Germany", "Bangkok": "Thailand", "Chicago": "United States"}
COLLEAGUES = {"thiri.it": "Priya Nair", "kyaw.assets": "Lucas Reid", "may.records": "Sofia Marsh", "aye.finance": "Daniel Okafor",
              "nandar.hr": "Hana Sato", "zaw.audit": "Omar Haddad", "su.viewer": "Elena Rossi"}


def _international() -> None:
    """Swap the generator's people and places; the rest of the story stays the same."""
    from app import sample_data as d, sample_teamwork as t

    def names(n: int) -> list[tuple[str, str]]:
        pairs = [(f"{first} {last}", gender) for gender, firsts in FIRST.items() for first in firsts for last in LAST]
        return d.rng.sample([p for p in pairs if p[0] not in COLLEAGUES.values()], n)

    d.person_names = names
    d.phone = lambda: f"+1 555 {d.rng.randint(200, 999)} 01{d.rng.randint(0, 99):02d}"  # numbers kept for fiction
    d.REGIONS = {city: (country, f"{city} Office") for city, country in OFFICES.items()}
    d.LOCATIONS = ["IT Store Room", *(f"{city} Office" for city in OFFICES), "Written Off"]
    d.VENDORS = [("City Mobile Store" if v[0] == "Yangon Mobile Store" else v[0], *v[1:]) for v in d.VENDORS]
    d.VENDOR_CONTACTS = ["Marta Silva", "Ben Carter", "Aisha Khan", "Tom Walsh", "Ines Moreau", "Paul Kim", "Rosa Garcia", "Jan Novak", "Lily Tan",
                         "Adam Hughes", "Sara Lindgren", "Femi Mensah", "Eva Fischer"]
    d.BORROW_NOTES = ["For the quarterly training session", "Field trip to the Toronto office", "Client presentation", "Board meeting",
                      "Customer site survey", "Annual stock count", "Staff orientation day", "Workshop in Madrid"]
    d.SMALL_ITEMS = [i.replace(" (Mytel)", "") for i in d.SMALL_ITEMS]
    d.DOMAIN_NAMES = {"Northwind": ["northwind-trading.com", "northwind-group.net"], "Harbor": ["harborgroup-logistics.com", "harbor-logistics.asia"],
                      "Summit": d.DOMAIN_NAMES["Summit"], "Lotus Offices": ["lotus-offices.com", "lotusoffices.asia"], "FieldPro": d.DOMAIN_NAMES["FieldPro"]}
    d.PLATE_REGIONS = {"NWT": 0.6, "HBR": 0.2, "SMT": 0.2}
    t.COLLEAGUES = [(username, COLLEAGUES[username], *rest) for username, _, *rest in t.COLLEAGUES]


async def _workspace(db) -> Workspace | None:
    await use_workspace(db, None)
    return (await db.execute(select(Workspace).where(Workspace.slug == SLUG))).scalar_one_or_none()


async def create() -> int:
    from app.seed import provision_workspace
    from app.services.signup import unusable_password
    async with AsyncSessionLocal() as db:
        if await _workspace(db):
            print("The showcase workspace already exists.")
            return 0
        ws, _ = await provision_workspace(db, "Northwind Trading", SLUG, {**OWNER, "hashed_password": unusable_password()})
        await use_workspace(db, ws.id)
        db.add(SystemSetting(key="default_currency", value=CURRENCY, description="Default currency for costs"))
        await db.flush()
        await use_workspace(db, None)
        ws.plan, ws.plan_expires_at = "pro", datetime.now(timezone.utc) + timedelta(days=3650)
        await db.commit()
        ws_id = ws.id
    _international()
    from app.sample_data import main as fill
    await fill(ws_id, "northwind.example.com")
    print(f"Showcase workspace {ws_id} is ready.")
    return 0


async def token() -> int:
    from app.services.auth import start_session
    async with AsyncSessionLocal() as db:
        ws = await _workspace(db)
        if ws is None:
            print("Create it first: python -m app.tools.showcase", file=sys.stderr)
            return 1
        await use_workspace(db, ws.id)
        owner = (await db.execute(select(User).where(User.workspace_id == ws.id, User.is_owner.is_(True)))).scalar_one()
        tokens = await start_session(db, owner, method="showcase capture")
        await db.commit()
        print(tokens["access_token"])
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(token() if "--token" in sys.argv else create()))
