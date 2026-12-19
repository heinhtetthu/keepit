"""Settings > Your data: export everything, and close (or reopen) the workspace. Owner only."""
from datetime import datetime

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.workspace import Workspace
from app.services import closure, data_export
from app.services.audit import log_audit

router = APIRouter(prefix="/workspace", tags=["workspace-data"])
DB = Depends(get_db, scope="function")


class ExportOut(BaseModel):
    id: str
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


@router.post("/exports", response_model=ExportOut, status_code=202)
async def request_export(db: AsyncSession = DB, user=Depends(get_current_user)):
    """Queue a ZIP of all workspace data; the owner is emailed when it is ready."""
    return data_export.export_out(await data_export.request_export(db, user))


@router.get("/exports/{export_id}/download")
async def download_export(export_id: str, db: AsyncSession = DB, user=Depends(get_current_user)):
    data_export.ensure_owner(user)
    e = await data_export.get_ready(db, user.workspace_id, export_id)
    ws = await db.get(Workspace, user.workspace_id)
    await log_audit(db, "workspace.export_download", "workspace", ws.id, ws.name, user_id=user.id, details="Downloaded the data export")
    await db.commit()
    stamp = e.created_at.strftime("%Y-%m-%d")
    filename = f"keepit-{ws.slug}-{stamp}.zip"
    return StreamingResponse(data_export.read_chunks(data_export.artifact_path(e.id)), media_type="application/zip",
                             headers={"Content-Disposition": f'attachment; filename="{filename}"', "Cache-Control": "no-store"})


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
