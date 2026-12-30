from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import Session, with_loader_criteria

from app.core.config import get_settings
from app.db.tenant import WorkspaceMixin

settings = get_settings()

engine = create_async_engine(
    settings.DATABASE_URL, echo=False, pool_pre_ping=True, pool_size=settings.DB_POOL_SIZE,
    max_overflow=settings.DB_MAX_OVERFLOW, pool_recycle=settings.DB_POOL_RECYCLE_SECONDS, pool_timeout=15,
)

AsyncSessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


_RLS_SQL = text("SELECT set_config('app.user_id', :uid, true), set_config('app.is_admin', :admin, true), "
                "set_config('app.workspace_id', :ws, true)")


def _rls_params(ctx: dict) -> dict:
    return {"uid": str(ctx["user_id"] or ""), "admin": "on" if ctx["is_admin"] else "off",
            "ws": str(ctx["workspace_id"] or "")}


@event.listens_for(Session, "after_begin")
def _reapply_rls(session, transaction, connection):
    """Row-level security context survives commits: re-set it for every new transaction."""
    ctx = session.info.get("rls")
    if ctx:
        connection.execute(_RLS_SQL, _rls_params(ctx))


@event.listens_for(Session, "do_orm_execute")
def _name_workspace(state):
    """Say which workspace a query is about, in the query itself.

    Row-level security already hides other workspaces, but its rule contains an OR, so Postgres cannot
    use an index for it and would read every company's rows to answer one. This repeats the same rule in
    a form the (workspace_id, ...) indexes can serve. It never replaces the policies.
    """
    if state.is_column_load or state.is_relationship_load:  # they inherit the criteria of the query they follow
        if state.execution_options.get("yield_per"):
            # Having this hook makes SQLAlchemy pass a streamed query's batch size on to its selectin loads, which refuse it.
            state.update_execution_options(yield_per=None)
        return
    ws = (state.session.info.get("rls") or {}).get("workspace_id")
    if ws is None or not (state.is_select or state.is_update or state.is_delete):
        return
    from app.models.audit import AuditLog  # may hold platform rows, but its policy is just as strict
    state.statement = state.statement.options(
        with_loader_criteria(WorkspaceMixin, lambda cls: cls.workspace_id == ws, include_aliases=True),
        with_loader_criteria(AuditLog, lambda cls: cls.workspace_id == ws, include_aliases=True))


async def _apply(db: AsyncSession, ctx: dict) -> None:
    db.sync_session.info["rls"] = ctx
    if db.in_transaction():  # otherwise the after_begin hook applies it
        await db.execute(_RLS_SQL, _rls_params(ctx))


async def set_rls_context(db: AsyncSession, user) -> None:
    """Scope this request's database session to the signed-in user and their
    workspace (see app/db/rls.py)."""
    await _apply(db, {"user_id": user.id, "is_admin": bool(user.is_superuser), "workspace_id": user.workspace_id})


async def use_workspace(db: AsyncSession, workspace_id: int | None) -> None:
    """Scope a system job (worker, seed, sign-in before the user is known) to one
    workspace: it sees and writes that workspace's rows only. None = all
    workspaces (system context)."""
    if workspace_id is None:
        db.sync_session.info.pop("rls", None)
        if db.in_transaction():
            await db.execute(_RLS_SQL, {"uid": "", "admin": "off", "ws": ""})
        return
    await _apply(db, {"user_id": None, "is_admin": False, "workspace_id": workspace_id})


@asynccontextmanager
async def workspace_session(workspace_id: int | None = None) -> AsyncIterator[AsyncSession]:
    """A session for a job inside one workspace (default: the demo workspace)."""
    from app.models.workspace import DEMO_WORKSPACE_ID
    async with AsyncSessionLocal() as db:
        await use_workspace(db, workspace_id or DEMO_WORKSPACE_ID)
        yield db


def current_workspace_id(db: AsyncSession) -> int | None:
    return (db.sync_session.info.get("rls") or {}).get("workspace_id")


async def ensure_rls_enforced() -> None:
    """Workspace isolation depends on row-level security. A superuser or BYPASSRLS
    login skips it, so production refuses to run the API or worker as one."""
    import logging
    async with engine.connect() as conn:
        bypass = (await conn.execute(text(
            "SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user"))).scalar()
    if bypass:
        if settings.APP_ENV == "production":
            raise RuntimeError("DATABASE_URL must use the keepit_app role: this login bypasses row-level security, "
                               "so workspaces would not be isolated")
        logging.getLogger("security").warning("Database login bypasses row-level security; workspaces are NOT isolated")
