"""Break-glass password reset for an operator with shell access to the server.

    docker compose exec backend python -m app.tools.reset_password <email>

Sets a new random temporary password, which is printed once in the terminal
and must be changed at the next sign-in. Signs the account out everywhere
(other sessions are revoked) and records the reset in the audit log. Two-factor
settings are left as they are.
"""
import asyncio
import secrets
import string
import sys

from sqlalchemy import func, or_, select

from app.core.security import hash_password
from app.db.session import AsyncSessionLocal, use_workspace
from app.models.user import User
from app.services.audit import log_audit


def _temporary() -> str:
    alphabet = string.ascii_letters + string.digits
    return "Kp-" + "".join(secrets.choice(alphabet) for _ in range(16)) + "7!"


async def main(who: str) -> int:
    async with AsyncSessionLocal() as db:
        key = who.strip().lower()
        # Usernames are unique only per workspace, so an email is the sure way to name an account.
        users = (await db.execute(select(User).where(or_(func.lower(User.email) == key, func.lower(User.username) == key)))).scalars().all()
        exact = [u for u in users if u.email.lower() == key]
        if exact:
            users = exact
        if not users:
            print(f"No user with email or username '{who}'.", file=sys.stderr)
            return 1
        if len(users) > 1:
            print(f"Several workspaces have a user '{who}'; give the email address instead.", file=sys.stderr)
            return 1
        user = users[0]
        await use_workspace(db, user.workspace_id)
        password = _temporary()
        user.hashed_password = hash_password(password)
        user.must_change_password = True
        user.is_active = True
        user.session_version = (user.session_version or 0) + 1
        await log_audit(db, "user.update", "user", user.id, user.email, details="Password reset from the server command line")
        await db.commit()
        print(f"Temporary password for {user.email} (username {user.username}):\n\n    {password}\n")
        print("Sign in with it at once; Keepit will ask for a new password. It is not stored anywhere else.")
        return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(asyncio.run(main(sys.argv[1])))
