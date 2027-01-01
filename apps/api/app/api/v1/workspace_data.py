"""Settings > Your data: export everything, and close (or reopen) the workspace. Owner only."""
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.api.v1.security import Verify, checked_user
from app.core.exceptions import ForbiddenException
from app.db.session import get_db
from app.models.workspace import Workspace
from app.services import closure, data_export, mfa, scheduled_export
from app.services.audit import log_audit

router = APIRouter(prefix="/workspace", tags=["workspace-data"])
DB = Depends(get_db, scope="function")


class ExportOut(BaseModel):
    id: str
    kind: str
    status: str
    error: str | None = None
    requested_by_name: str
    created_at: datetime
    finished_at: datetime | None = None
    expires_at: datetime
    size_bytes: int | None = None


class ClosureOut(BaseModel):
    status: str
    closed_at: datetime | None = None
    closed_by_name: str | None = None
    delete_after: datetime | None = None
    retention_days: int = closure.RETENTION.days
    export_days: int = data_export.EXPORT_DAYS


class CloseIn(BaseModel):
    password: str = Field(min_length=1, max_length=1024)


@router.get("/exports", response_model=list[ExportOut])
async def list_exports(db: AsyncSession = DB, user=Depends(get_current_user)):
    data_export.ensure_owner(user)
    return [data_export.export_out(e) for e in await data_export.list_exports(db, user.workspace_id)]


class ExportIn(BaseModel):
    kind: Literal["zip", "sql"] = "zip"


@router.post("/exports", response_model=ExportOut, status_code=202)
async def request_export(data: ExportIn | None = None, db: AsyncSession = DB, user=Depends(get_current_user)):
    """Queue a ZIP or an SQL file of all workspace data; the owner is emailed when it is ready."""
    return data_export.export_out(await data_export.request_export(db, user, data.kind if data else "zip"))


async def _confirm(db: AsyncSession, user, password: str, code: str):
    """The SQL file holds Secret field values, so it asks for what revealing one in the app asks for."""
    user = await checked_user(db, user, password)
    if user.mfa_secret:
        await mfa.verify_limited(db, user, code)
    return user


async def _file(db: AsyncSession, user, e) -> StreamingResponse:
    ws = await db.get(Workspace, user.workspace_id)
    sql = e.kind == "sql"
    await log_audit(db, "workspace.export_download", "workspace", ws.id, ws.name, user_id=user.id,
                    details="Downloaded the SQL file" if sql else "Downloaded the data export")
    await db.commit()
    return StreamingResponse(data_export.read_chunks(data_export.artifact_path(e.id)),
                             media_type="application/sql" if sql else "application/zip",
                             headers={"Content-Disposition": f'attachment; filename="{data_export.file_name(ws.slug, e.kind, e.created_at)}"',
                                      "Cache-Control": "no-store"})


@router.get("/exports/{export_id}/download")
async def download_export(export_id: str, db: AsyncSession = DB, user=Depends(get_current_user)):
    data_export.ensure_owner(user)
    e = await data_export.get_ready(db, user.workspace_id, export_id)
    if e.kind == "sql":
        raise ForbiddenException("Confirm your password to download the SQL file")
    return await _file(db, user, e)


@router.post("/exports/{export_id}/download")
async def download_sql(export_id: str, data: Verify, db: AsyncSession = DB, user=Depends(get_current_user)):
    """Download an export after confirming the password (and authenticator code). The SQL file can only be had this way."""
    data_export.ensure_owner(user)
    user = await _confirm(db, user, data.password, data.code)
    return await _file(db, user, await data_export.get_ready(db, user.workspace_id, export_id))


class AdminChat(BaseModel):
    id: int
    name: str
    chat: str


class Delivery(BaseModel):
    recipient_id: int
    name: str
    ok: bool
    error: str | None = None


class SentCopy(BaseModel):
    id: str
    status: str
    error: str | None = None
    created_at: datetime
    finished_at: datetime | None = None
    size_bytes: int | None = None
    deliveries: list[Delivery] = []


class BotChoice(BaseModel):
    id: int
    name: str


class ScheduleOut(BaseModel):
    enabled: bool
    every: str
    weekday: int
    monthday: int
    hour: int
    has_password: bool
    bot_id: int | None = None
    bots: list[BotChoice]
    recipient_ids: list[int]
    next_run_at: datetime | None = None
    timezone: str
    admins: list[AdminChat]
    history: list[SentCopy]


class ScheduleIn(BaseModel):
    enabled: bool
    every: Literal["day", "week", "month"] = "week"
    weekday: int = Field(default=0, ge=0, le=6)
    monthday: int = Field(default=1, ge=1, le=31)
    hour: int = Field(default=8, ge=0, le=23)
    bot_id: int | None = None
    recipient_ids: list[int] = Field(default_factory=list, max_length=50)
    # Empty keeps the saved one.
    file_password: str = Field(default="", max_length=128)
    password: str = Field(default="", max_length=1024)
    code: str = Field(default="", max_length=128)


@router.get("/export-schedule", response_model=ScheduleOut)
async def export_schedule(db: AsyncSession = DB, user=Depends(get_current_user)):
    data_export.ensure_owner(user)
    return await scheduled_export.schedule_out(db, user.workspace_id)


@router.put("/export-schedule", response_model=ScheduleOut)
async def save_export_schedule(data: ScheduleIn, db: AsyncSession = DB, user=Depends(get_current_user)):
    """Send the SQL file to admins on Telegram every day, week or month. Switching it on or changing it needs the owner's password."""
    data_export.ensure_owner(user)
    if data.enabled:
        user = await _confirm(db, user, data.password, data.code)
    await scheduled_export.save_schedule(db, user, data)
    return await scheduled_export.schedule_out(db, user.workspace_id)


@router.post("/export-schedule/send", status_code=202)
async def send_copy_now(db: AsyncSession = DB, user=Depends(get_current_user)):
    """Send a copy now, to the same people and with the same password as the schedule."""
    data_export.ensure_owner(user)
    await scheduled_export.send_now(db, user)
    return {"queued": True}


@router.get("/closure", response_model=ClosureOut)
async def closure_status(db: AsyncSession = DB, user=Depends(get_current_user)):
    data_export.ensure_owner(user)
    return closure.closure_out(await db.get(Workspace, user.workspace_id))


@router.post("/close", response_model=ClosureOut)
async def close(data: CloseIn, db: AsyncSession = DB, user=Depends(get_current_user)):
    """Close the workspace at once; it is deleted for good after 30 days unless reopened."""
    return closure.closure_out(await closure.close_workspace(db, user, data.password))


@router.post("/reopen", response_model=ClosureOut)
async def reopen(db: AsyncSession = DB, user=Depends(get_current_user)):
    return closure.closure_out(await closure.reopen_workspace(db, user))
