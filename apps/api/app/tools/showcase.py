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
from app.models.user import User
from app.models.workspace import Workspace

SLUG = "northwind-showcase"
OWNER = {"email": "thandar.win@example.com", "username": "thandar", "name": "Thandar Win"}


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
        await use_workspace(db, None)
        ws.plan, ws.plan_expires_at = "pro", datetime.now(timezone.utc) + timedelta(days=3650)
        await db.commit()
        ws_id = ws.id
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
