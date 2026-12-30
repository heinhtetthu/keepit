from datetime import datetime, timedelta, timezone
from hashlib import sha256
import hmac
from sqlalchemy import case, delete, select
from sqlalchemy.dialects.postgresql import insert
from app.models.security import RateBucket
from app.core.config import get_settings
from app.core.exceptions import AppException


def _key(identity):
    return hmac.new(get_settings().SECRET_KEY.encode(), identity.encode(), sha256).hexdigest()


async def used(db, identity, seconds):
    """How many times this happened in the current window (nothing is counted)."""
    return (await db.execute(select(RateBucket.count).where(
        RateBucket.key == _key(identity),
        RateBucket.started_at >= datetime.now(timezone.utc) - timedelta(seconds=seconds)))).scalar() or 0


async def clear(db, *identities):
    await db.execute(delete(RateBucket).where(RateBucket.key.in_([_key(i) for i in identities])))


async def count(db, identity, seconds):
    """Count one more; the caller commits."""
    now = datetime.now(timezone.utc)
    key = _key(identity)
    expired = RateBucket.started_at < now - timedelta(seconds=seconds)
    stmt = insert(RateBucket).values(key=key, count=1, started_at=now).on_conflict_do_update(
        index_elements=[RateBucket.key], set_={'count': case((expired, 1), else_=RateBucket.count + 1),
                                              'started_at': case((expired, now), else_=RateBucket.started_at)},
    ).returning(RateBucket.count)
    return (await db.execute(stmt)).scalar_one()


async def limit(db, identity, maximum=20, seconds=600):
    total = await count(db, identity, seconds)
    await db.execute(delete(RateBucket).where(RateBucket.started_at < datetime.now(timezone.utc) - timedelta(days=1)))
    await db.commit()  # Persist attempts even when authentication subsequently fails.
    if total > maximum:
        raise AppException('RATE_LIMITED', 'Too many attempts. Please wait ten minutes before trying again.', 429)
