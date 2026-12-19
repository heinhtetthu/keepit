"""Create (or promote) a Keepit platform admin. Server command line only.

    docker compose exec backend python -m app.tools.create_platform_admin <email> <username> [--name "Full Name"] [--no-password]

Platform admins are Keepit staff who will be able to open every workspace (the
platform console arrives in a later release). They can only be created here,
never from the app. They live in Keepit's internal "Keepit staff" workspace
(created on first use), where they are also workspace admins. Usernames are
unique per workspace, so a staff username may match one in a customer
workspace; sign-in is by email, which is unique everywhere.

A new account gets a random temporary password, printed once, which must be
changed at the first sign-in. With --no-password nothing is printed; set one
later with app.tools.reset_password. An existing staff account with that email
is promoted and keeps its password.
"""
import argparse
import asyncio
import secrets
import sys

from sqlalchemy import func, select

from app.core.security import hash_password
from app.db.session import AsyncSessionLocal, use_workspace
from app.models.user import User
from app.models.workspace import STAFF_WORKSPACE_SLUG, Workspace
from app.services.audit import log_audit
from app.tools.reset_password import _temporary


async def staff_workspace(db) -> Workspace:
    ws = (await db.execute(select(Workspace).where(Workspace.slug == STAFF_WORKSPACE_SLUG))).scalar_one_or_none()
    if ws is None:
        ws = Workspace(name="Keepit staff", slug=STAFF_WORKSPACE_SLUG, plan="pro", is_internal=True)
        db.add(ws)
        await db.flush()
    return ws


async def create(email: str, username: str, name: str | None, print_password: bool = True) -> int:
    email, username = email.strip().lower(), username.strip()
    if "@" not in email or not username:
        print("Give a valid email address and a username.", file=sys.stderr)
        return 2
    async with AsyncSessionLocal() as db:
        ws = await staff_workspace(db)  # system context: sees every workspace
        existing = (await db.execute(select(User).where(func.lower(User.email) == email))).scalar_one_or_none()
        if existing is not None and existing.workspace_id != ws.id:
            print(f"{email} already belongs to a customer workspace; use another email for Keepit staff.", file=sys.stderr)
            return 1
        await use_workspace(db, ws.id)
        if existing is not None:
            existing.is_platform_admin = True
            existing.is_superuser = True
            existing.is_active = True
            await log_audit(db, "user.update", "user", existing.id, existing.email, details="Made a platform admin from the server command line")
            await db.commit()
            print(f"{email} is now a platform admin (password unchanged).")
            return 0
        taken = (await db.execute(select(User.id).where(User.workspace_id == ws.id, func.lower(User.username) == username.lower()))).first()
        if taken:
            print(f"The username '{username}' is already used by another Keepit staff account.", file=sys.stderr)
            return 1
        password = _temporary() if print_password else secrets.token_urlsafe(32)
        # The very first platform admin is Keepit's owner (adds and removes the others in the console).
        first = not await db.scalar(select(func.count(User.id)).where(User.workspace_id == ws.id, User.is_platform_admin.is_(True)))
        user = User(email=email, username=username, name=name or username, hashed_password=hash_password(password),
                    is_active=True, is_superuser=True, is_platform_admin=True, must_change_password=True, is_platform_owner=first)
        db.add(user)
        await db.flush()
        await log_audit(db, "user.create", "user", user.id, user.email, details="Platform admin created from the server command line")
        await db.commit()
    print(f"Platform admin {email} (username {username}) created in the Keepit staff workspace.")
    if print_password:
        print(f"Temporary password:\n\n    {password}\n\nSign in with it at once; Keepit will ask for a new password.")
    else:
        print("No password was shown. Set one with: python -m app.tools.reset_password " + email)
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Create or promote a Keepit platform admin.")
    parser.add_argument("email")
    parser.add_argument("username")
    parser.add_argument("--name")
    parser.add_argument("--no-password", action="store_true", help="do not print a temporary password")
    args = parser.parse_args()
    sys.exit(asyncio.run(create(args.email, args.username, args.name, not args.no_password)))
