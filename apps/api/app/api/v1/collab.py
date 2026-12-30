from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_permission
from app.db.session import get_db
from app.schemas.collab import (CollabEntity, CommentIn, CommentOut, CommentUpdate, DiscussionOut, MentionPage, MentionsRead,
                                PeopleOut, TaskCounts, TaskIn, TaskOut, TaskPage, TaskUpdate, TeamIn, TeamOut)
from app.services import collab as svc

# Every route here checks access to the item itself (svc.open_item / svc.visible_tasks).
router = APIRouter(tags=["comments and tasks"])
DB = Depends(get_db, scope="function")
ME = Depends(get_current_user)


@router.get("/people", response_model=PeopleOut)
async def people(entity_type: CollabEntity | None = None, entity_id: int | None = None, db: AsyncSession = DB, user=ME):
    """Who can be mentioned or given a task. With an item, `can_open` says who can see it."""
    item = await svc.open_item(db, user, entity_type, entity_id) if entity_type and entity_id else None
    return await svc.people_and_teams(db, item)


@router.get("/teams", response_model=list[TeamOut])
async def teams(db: AsyncSession = DB, user=ME):
    return await svc.list_teams(db)


@router.post("/teams", response_model=TeamOut, status_code=201)
async def create_team(data: TeamIn, db: AsyncSession = DB, user=Depends(require_permission("user.edit"))):
    return await svc.save_team(db, data, user)


@router.put("/teams/{team_id}", response_model=TeamOut)
async def update_team(team_id: int, data: TeamIn, db: AsyncSession = DB, user=Depends(require_permission("user.edit"))):
    return await svc.save_team(db, data, user, team_id)


@router.delete("/teams/{team_id}", status_code=204)
async def delete_team(team_id: int, db: AsyncSession = DB, user=Depends(require_permission("user.edit"))):
    await svc.delete_team(db, team_id, user)


@router.get("/discussion/{entity_type}/{entity_id}", response_model=DiscussionOut)
async def discussion(entity_type: CollabEntity, entity_id: int, db: AsyncSession = DB, user=ME):
    """The comments (oldest first) and tasks on one item."""
    return await svc.discussion(db, user, entity_type, entity_id)


@router.post("/comments", response_model=CommentOut, status_code=201)
async def add_comment(data: CommentIn, db: AsyncSession = DB, user=ME):
    return await svc.add_comment(db, data, user)


@router.patch("/comments/{comment_id}", response_model=CommentOut)
async def edit_comment(comment_id: int, data: CommentUpdate, db: AsyncSession = DB, user=ME):
    return await svc.edit_comment(db, comment_id, data.body, user)


@router.delete("/comments/{comment_id}", status_code=204)
async def delete_comment(comment_id: int, db: AsyncSession = DB, user=ME):
    await svc.delete_comment(db, comment_id, user)


@router.get("/mentions", response_model=MentionPage)
async def mentions(unread: bool = False, q: str | None = Query(None, max_length=200), page: int = Query(1, ge=1, le=100_000),
                   page_size: int = Query(25, ge=1, le=100), db: AsyncSession = DB, user=ME):
    """Comments by others that mention you or one of your teams, newest first."""
    return await svc.list_mentions(db, user, unread=unread, q=q, page=page, page_size=page_size)


@router.post("/mentions/read", status_code=204)
async def read_mentions(data: MentionsRead, db: AsyncSession = DB, user=ME):
    await svc.read_mentions(db, user, data.ids)


@router.get("/tasks", response_model=TaskPage)
async def tasks(scope: str = Query("mine", pattern="^(mine|created|all)$"), status: str = Query("open", pattern="^(open|done|all)$"),
                q: str | None = Query(None, max_length=200), page: int = Query(1, ge=1, le=100_000), page_size: int = Query(50, ge=1, le=200),
                db: AsyncSession = DB, user=ME):
    """Tasks given to you or your teams (mine), that you created, or on anything you can open (all)."""
    return await svc.list_tasks(db, user, scope=scope, status=status, q=q, page=page, page_size=page_size)


@router.get("/tasks/counts", response_model=TaskCounts)
async def task_counts(db: AsyncSession = DB, user=ME):
    return await svc.task_counts(db, user)


@router.post("/tasks", response_model=TaskOut, status_code=201)
async def create_task(data: TaskIn, db: AsyncSession = DB, user=ME):
    return await svc.create_task(db, data, user)


@router.patch("/tasks/{task_id}", response_model=TaskOut)
async def update_task(task_id: int, data: TaskUpdate, db: AsyncSession = DB, user=ME):
    return await svc.update_task(db, task_id, data, user)


@router.delete("/tasks/{task_id}", status_code=204)
async def delete_task(task_id: int, db: AsyncSession = DB, user=ME):
    await svc.delete_task(db, task_id, user)
