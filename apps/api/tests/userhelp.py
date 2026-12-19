"""Adding a user always sends an invitation (there is no password on create).
Tests that then sign in as that user give it a password here, straight in the
test database, as if they had accepted the invitation."""
import os

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.security import hash_password


async def add_user(client, json: dict, headers: dict | None = None):
    body = dict(json)
    password = body.pop("password", None)
    r = await client.post("/api/v1/users", json=body, headers=headers)
    if password and r.status_code == 201:
        engine = create_async_engine(os.environ["RECORDS_TEST_DB"])
        async with engine.begin() as conn:
            await conn.execute(text("UPDATE users SET hashed_password = :h, invitation_pending = false WHERE id = :i"),
                               {"h": hash_password(password), "i": r.json()["id"]})
        await engine.dispose()
    return r
