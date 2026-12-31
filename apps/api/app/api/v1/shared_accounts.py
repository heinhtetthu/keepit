from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import has_permission, require_any_permission, require_permission
from app.core.exceptions import ForbiddenException
from app.db.session import get_db
from app.schemas.shared_account import (ConvertRequest, ConvertResult, HandOverRequest, SeatOut, SharedAccountDetail, SharedAccountIn,
                                        SharedAccountOut, SharedAccountUpdate, TypedHolder)
from app.services import access as access_service
from app.services import assignment as assignment_service
from app.services import shared_account as service

router = APIRouter(prefix="/shared-accounts", tags=["shared accounts"])
VIEW = require_any_permission("record.view", "employee.view")
MANAGE = require_permission("employee.manage")


async def _detail(db: AsyncSession, user, account_id: int) -> dict:
    return await service.overview(db, account_id, await access_service.allowed_type_ids(db, user), has_permission(user, "record.view"))


@router.get("", response_model=list[SharedAccountOut])
async def list_shared_accounts(db: AsyncSession = Depends(get_db, scope="function"), user=Depends(VIEW)):
    """Generic accounts (hr@, finance@) that can hold licenses without being employees."""
    return await service.list_accounts(db, await access_service.allowed_type_ids(db, user), has_permission(user, "record.view"))


@router.post("", response_model=SharedAccountOut, status_code=201)
async def create_shared_account(data: SharedAccountIn, db: AsyncSession = Depends(get_db, scope="function"), user=Depends(MANAGE)):
    account = await service.create(db, data, user.id)
    return (await _detail(db, user, account.id))["account"]


@router.post("/hand-over")
async def hand_over_shared_accounts(data: HandOverRequest, db: AsyncSession = Depends(get_db, scope="function"), user=Depends(MANAGE)) -> dict[str, int]:
    """Give several accounts other responsible people, or add some."""
    return {"updated": await service.hand_over_many(db, data.ids, data.responsible_ids, data.replace, user.id)}


@router.get("/typed-holders", response_model=list[TypedHolder])
async def list_typed_holders(db: AsyncSession = Depends(get_db, scope="function"), user=Depends(MANAGE)):
    """License holders that were typed in, which may really be shared accounts."""
    if not has_permission(user, "record.edit"):
        return []
    return await service.typed_holders(db, await access_service.editable_type_ids(db, user))


@router.post("/convert", response_model=ConvertResult)
async def convert_typed_holders(data: ConvertRequest, db: AsyncSession = Depends(get_db, scope="function"), user=Depends(MANAGE)):
    """Turn typed holders into shared accounts; their licenses and history are linked to them."""
    if not has_permission(user, "record.edit"):
        raise ForbiddenException("You need permission to edit records to change their holders")
    return await service.convert(db, data, await access_service.editable_type_ids(db, user), user.id)


@router.get("/free-licenses", response_model=list[SeatOut])
async def list_free_licenses(db: AsyncSession = Depends(get_db, scope="function"), user=Depends(require_permission("record.edit"))):
    """Licenses nobody holds, in the record types you can edit."""
    return await assignment_service.free_seats(db, await access_service.editable_type_ids(db, user))


@router.get("/{account_id}", response_model=SharedAccountDetail)
async def shared_account_overview(account_id: int, db: AsyncSession = Depends(get_db, scope="function"), user=Depends(VIEW)):
    return await _detail(db, user, account_id)


@router.put("/{account_id}", response_model=SharedAccountOut)
async def update_shared_account(account_id: int, data: SharedAccountUpdate, db: AsyncSession = Depends(get_db, scope="function"), user=Depends(MANAGE)):
    """A new name or address also changes the licenses it holds."""
    await service.update_account(db, account_id, data, user.id)
    return (await _detail(db, user, account_id))["account"]


@router.delete("/{account_id}", status_code=204)
async def delete_shared_account(account_id: int, db: AsyncSession = Depends(get_db, scope="function"), user=Depends(MANAGE)):
    await service.delete_account(db, account_id, user.id)
