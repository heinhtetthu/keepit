from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.session import get_db
from app.services import inbox

router = APIRouter(prefix="/inbox", tags=["inbox"])
DB = Depends(get_db, scope="function")


class ReadIn(BaseModel):
    ids: list[int] | None = Field(default=None, max_length=500, description="Leave out to mark everything read")


@router.get("")
async def my_notifications(unread_only: bool = False, limit: int = Query(30, ge=1, le=200), db: AsyncSession = DB, user=Depends(get_current_user)):
    """Your in-app notifications, newest first, with the unread count."""
    return await inbox.list_for(db, user.id, unread_only, limit)


@router.post("/read")
async def mark_read(data: ReadIn, db: AsyncSession = DB, user=Depends(get_current_user)):
    return {"marked": await inbox.mark_read(db, user.id, data.ids)}
