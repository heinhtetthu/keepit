"""Teams, comments with @mentions, and tasks.

One rule decides everything: a person can read and write comments and tasks on
an item exactly when they can open that item. Nobody is notified about, or
given a task on, something they cannot open."""
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from math import ceil
from typing import Any

from sqlalchemy import and_, delete, false, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import ConflictException, ForbiddenException, NotFoundException, ValidationException
from app.models.asset import Asset
from app.models.collab import Comment, Task, Team, team_members
from app.models.document import Document
from app.models.employee import Employee
from app.models.inbox import UserNotification
from app.models.record import Record
from app.models.record_type import RecordType
from app.models.user import Role, User, UserRecordTypeAccess
from app.schemas.collab import CommentIn, TaskIn, TaskUpdate, TeamIn
from app.services import access as access_service
from app.services.audit import log_audit
from app.services.clock import app_today
from app.services.inbox import notify

MENTION = re.compile(r"@\[([^\]\n]{1,255})\]\((user|team):(\d{1,9})\)")
VIEW_PERMISSIONS = {"asset": ("asset.view",), "employee": ("employee.view", "record.view"),
                    "record": ("record.view",), "document": ("document.view",)}
OPEN = ("open", "in_progress")


@dataclass
class Item:
    entity_type: str
    entity_id: int
    label: str
    link: str
    record_type_id: int | None = None


def _can(user: User, entity_type: str) -> bool:
    return user.is_superuser or any(p in user.permissions for p in VIEW_PERMISSIONS[entity_type])


async def open_item(db: AsyncSession, user: User, entity_type: str, entity_id: int) -> Item:
    """The item, if this person may open it (403/404 otherwise)."""
    if not _can(user, entity_type):
        raise ForbiddenException("You do not have access to this item")
    if entity_type == "asset":
        a = await db.get(Asset, entity_id)
        if a is not None:
            return Item("asset", a.id, a.display_name, f"/assets/{a.id}?tab=discussion")
    elif entity_type == "employee":
        e = await db.get(Employee, entity_id)
        if e is not None:
            return Item("employee", e.id, e.name, f"/employees/{e.id}?tab=discussion")
    elif entity_type == "document":
        d = await db.get(Document, entity_id)
        if d is not None and d.deleted_at is None:
            return Item("document", d.id, d.title, f"/documents?discuss={d.id}")
    else:
        row = (await db.execute(select(Record.id, Record.name, Record.record_type_id, RecordType.slug)
                                .join(RecordType, RecordType.id == Record.record_type_id)
                                .where(Record.id == entity_id, or_(Record.deleted_at.is_(None), Record.archived.is_(True))))).first()
        if row is not None:
            await access_service.ensure_type_access(db, user, row.record_type_id)
            return Item("record", row.id, row.name, f"/records/{row.slug}/{row.id}?tab=discussion", row.record_type_id)
    raise NotFoundException(f"{entity_type.capitalize()} not found")


# --- People and teams -------------------------------------------------------

async def active_people(db: AsyncSession) -> list[User]:
    """Everyone who can be mentioned or given a task (not support visits or pending invitations)."""
    return list((await db.execute(select(User).where(
        User.is_active.is_(True), User.invitation_pending.is_(False), User.support_for_id.is_(None))
        .options(selectinload(User.roles).selectinload(Role.permissions)).order_by(User.name, User.id))).scalars())


async def _who_can_open(db: AsyncSession, people: list[User], item: Item | None) -> set[int]:
    if item is None:
        return {u.id for u in people}
    able = {u.id for u in people if _can(u, item.entity_type)}
    if item.record_type_id is not None:
        granted = set((await db.execute(select(UserRecordTypeAccess.user_id).where(
            UserRecordTypeAccess.record_type_id == item.record_type_id))).scalars())
        able = {u.id for u in people if u.id in able and (u.is_superuser or u.id in granted)}
    return able


async def list_teams(db: AsyncSession) -> list[Team]:
    return list((await db.execute(select(Team).order_by(func.lower(Team.name)))).scalars())


def _active_members(team: Team) -> list[User]:
    return [m for m in team.members if m.is_active and not m.invitation_pending and m.support_for_id is None]


async def people_and_teams(db: AsyncSession, item: Item | None) -> dict[str, Any]:
    people = await active_people(db)
    able = await _who_can_open(db, people, item)
    return {"people": [{"id": u.id, "name": u.name, "can_open": u.id in able} for u in people],
            # Only members who would be told: not pending invitations or deactivated accounts.
            "teams": [{"id": t.id, "name": t.name, "description": t.description,
                       "members": [{"id": m.id, "name": m.name} for m in _active_members(t)]} for t in await list_teams(db)]}


async def _team(db: AsyncSession, team_id: int) -> Team:
    team = (await db.execute(select(Team).where(Team.id == team_id))).scalar_one_or_none()
    if team is None:
        raise NotFoundException("Team not found")
    return team


async def save_team(db: AsyncSession, data: TeamIn, user: User, team_id: int | None = None) -> Team:
    name = data.name.strip()
    if not name:
        raise ValidationException("Give the team a name")
    ids = set(data.member_ids)
    members = list((await db.execute(select(User).where(User.id.in_(ids), User.support_for_id.is_(None)))).scalars()) if ids else []
    if len(members) != len(ids):
        raise ValidationException("One or more people are not in this workspace")
    clash = (await db.execute(select(Team.id).where(func.lower(Team.name) == name.lower()))).scalars().first()
    if clash is not None and clash != team_id:
        raise ConflictException(f"A team named '{name}' already exists")
    team = await _team(db, team_id) if team_id else Team()
    old = {"name": team.name, "members": [m.name for m in team.members]} if team_id else None
    team.name, team.description, team.members = name, (data.description or "").strip() or None, members
    db.add(team)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise ConflictException(f"A team named '{name}' already exists")
    await db.refresh(team, attribute_names=["members"])
    await log_audit(db, "team.update" if team_id else "team.create", "team", team.id, team.name, user_id=user.id,
                    old_values=old, new_values={"name": team.name, "members": [m.name for m in team.members]})
    return team


async def delete_team(db: AsyncSession, team_id: int, user: User) -> None:
    team = await _team(db, team_id)
    open_tasks = await db.scalar(select(func.count(Task.id)).where(Task.assignee_team_id == team_id, Task.status.in_(OPEN)))
    if open_tasks:
        raise ConflictException(f"{team.name} still has {open_tasks} open task{'s' if open_tasks != 1 else ''}. Finish or reassign them first.")
    await db.execute(delete(Team).where(Team.id == team_id))
    await log_audit(db, "team.delete", "team", team_id, team.name, user_id=user.id)


# --- Mentions and notifications --------------------------------------------

def plain(body: str) -> str:
    """The text as people read it: @[Name](user:5) -> @Name."""
    return MENTION.sub(lambda m: f"@{m.group(1)}", body)


async def _resolve(db: AsyncSession, body: str) -> tuple[str, dict[int, User]]:
    """Check the mentions in a comment. Names are rewritten to the real ones and unknown
    ids become plain text. Returns the text and the people mentioned."""
    found = MENTION.findall(body)
    if not found:
        return body, {}
    people = {u.id: u for u in await active_people(db)}
    teams = {t.id: t for t in await list_teams(db)}
    hit: dict[int, User] = {}

    def swap(m: re.Match) -> str:
        kind, ref = m.group(2), int(m.group(3))
        target = (people if kind == "user" else teams).get(ref)
        if target is None:
            return f"@{m.group(1)}"
        for u in ([target] if kind == "user" else _active_members(target)):
            hit[u.id] = people.get(u.id, u)
        return f"@[{re.sub(r'[\[\]\n]', ' ', target.name)}]({kind}:{ref})"
    return MENTION.sub(swap, body), hit


async def _tell(db: AsyncSession, people: list[User], actor: User, item: Item | None, kind: str, title: str,
                body: str | None, link: str, key: str | None = None) -> list[str]:
    """Notify everyone but the actor; returns the names of people who cannot open the item."""
    able = await _who_can_open(db, people, item)
    left_out = []
    for u in people:
        if u.id == actor.id:
            continue
        if u.id in able:
            await notify(db, u.id, kind, title, (body or "")[:300] or None, link, key)
        else:
            left_out.append(u.name)
    return left_out


# --- Comments ---------------------------------------------------------------

def _comment_out(c: Comment, user: User, not_notified: list[str] | None = None) -> dict[str, Any]:
    here = c.removed_at is None
    mine = here and c.author_id == user.id
    return {"id": c.id, "entity_type": c.entity_type, "entity_id": c.entity_id, "body": c.body, "author_id": c.author_id,
            "author_name": c.author_name, "created_at": c.created_at, "edited_at": c.edited_at, "parent_id": c.parent_id, "removed": not here,
            "can_edit": mine, "can_delete": mine or (here and user.is_superuser), "not_notified": not_notified or []}


async def add_comment(db: AsyncSession, data: CommentIn, user: User) -> dict[str, Any]:
    item = await open_item(db, user, data.entity_type, data.entity_id)
    if not data.body.strip():
        raise ValidationException("Write something first")
    root, replied_to = await _thread(db, item, data.parent_id)
    body, mentioned = await _resolve(db, data.body.strip())
    c = Comment(entity_type=item.entity_type, entity_id=item.entity_id, body=body, author_id=user.id, author_name=user.name,
                parent_id=root.id if root else None)
    db.add(c)
    await db.flush()
    await db.refresh(c)
    left_out = await _tell(db, list(mentioned.values()), user, item, "mention",
                           f"{user.name} mentioned you on {item.label}", plain(body), item.link, _mention_key(c.id))
    # People already in the conversation hear about new comments too.
    earlier = set((await db.execute(select(Comment.author_id).where(
        Comment.entity_type == item.entity_type, Comment.entity_id == item.entity_id, Comment.author_id.isnot(None),
        Comment.removed_at.is_(None)).distinct())).scalars())
    others = [u for u in await active_people(db) if u.id in earlier and u.id not in mentioned]
    await _tell(db, [u for u in others if u.id in replied_to], user, item, "comment",
                f"{user.name} replied to your comment on {item.label}", plain(body), item.link)
    await _tell(db, [u for u in others if u.id not in replied_to], user, item, "comment",
                f"{user.name} commented on {item.label}", plain(body), item.link)
    await log_audit(db, "comment.create", "comment", c.id, item.label, user_id=user.id, details=plain(body)[:500])
    return _comment_out(c, user, left_out)


async def _thread(db: AsyncSession, item: Item, parent_id: int | None) -> tuple[Comment | None, set[int | None]]:
    """The comment that starts the thread being replied in, and whose words are answered."""
    if parent_id is None:
        return None, set()
    to = await db.get(Comment, parent_id)
    if to is None or to.removed_at is not None or (to.entity_type, to.entity_id) != (item.entity_type, item.entity_id):
        raise NotFoundException("The comment you are replying to was deleted")
    # Locked, so it cannot be deleted while the reply is being added.
    root = await _lock(db, to.parent_id or to.id)
    if root is None:
        raise NotFoundException("The comment you are replying to was deleted")
    return root, {to.author_id} | ({root.author_id} if root.removed_at is None else set())


async def _lock(db: AsyncSession, comment_id: int) -> Comment | None:
    return (await db.execute(select(Comment).where(Comment.id == comment_id).with_for_update()
                             .execution_options(populate_existing=True))).scalar_one_or_none()


async def _comment(db: AsyncSession, comment_id: int, user: User) -> tuple[Comment, Item]:
    c = await db.get(Comment, comment_id)
    if c is None or c.removed_at is not None:
        raise NotFoundException("Comment not found")
    return c, await open_item(db, user, c.entity_type, c.entity_id)


async def edit_comment(db: AsyncSession, comment_id: int, text: str, user: User) -> dict[str, Any]:
    c, item = await _comment(db, comment_id, user)
    if c.author_id != user.id:
        raise ForbiddenException("Only the person who wrote a comment can edit it")
    if not text.strip():
        raise ValidationException("Write something first")
    _, before = await _resolve(db, c.body)
    old = plain(c.body)
    c.body, mentioned = await _resolve(db, text.strip())
    c.edited_at = datetime.now(timezone.utc)
    await db.flush()
    added = [u for i, u in mentioned.items() if i not in before]
    left_out = await _tell(db, added, user, item, "mention", f"{user.name} mentioned you on {item.label}", plain(c.body), item.link,
                           _mention_key(c.id))
    await log_audit(db, "comment.update", "comment", c.id, item.label, user_id=user.id,
                    old_values={"comment": old}, new_values={"comment": plain(c.body)})
    return _comment_out(c, user, left_out)


async def delete_comment(db: AsyncSession, comment_id: int, user: User) -> None:
    c, item = await _comment(db, comment_id, user)
    if c.author_id != user.id and not user.is_superuser:
        raise ForbiddenException("Only the person who wrote a comment, or a system administrator, can delete it")
    root = await _lock(db, c.parent_id or c.id)
    replies = await db.scalar(select(func.count()).select_from(Comment).where(Comment.parent_id == (c.parent_id or c.id))) or 0
    if c.parent_id is None and replies:
        c.body, c.removed_at = "", datetime.now(timezone.utc)  # other people's replies stay
    else:
        await db.delete(c)
        await db.flush()
        if c.parent_id is not None and root is not None and root.removed_at is not None and replies == 1:
            await db.delete(root)  # that was the last reply to a comment already deleted
    await log_audit(db, "comment.delete", "comment", c.id, item.label, user_id=user.id,
                    details=f"Comment by {c.author_name}")


# --- Mentions in the inbox --------------------------------------------------

def _mention_key(comment_id: int) -> str:
    """Ties the bell notification of a mention to its comment, so both are read together."""
    return f"mention:{comment_id}"


async def _my_mentions(db: AsyncSession, user: User):
    """WHERE clause: comments by others that mention this person or one of their teams, on items they can open."""
    teams = (await db.execute(_my_teams(user.id))).scalars().all()
    tokens = [f"](user:{user.id})", *(f"](team:{t})" for t in teams)]
    return and_(or_(*(Comment.body.contains(t, autoescape=True) for t in tokens)),
                or_(Comment.author_id.is_(None), Comment.author_id != user.id), await _on_items(db, user))


def _unread_mention(user: User):
    return select(UserNotification.id).where(
        UserNotification.user_id == user.id, UserNotification.read_at.is_(None),
        UserNotification.dedupe_key == func.concat("mention:", Comment.id)).exists()


async def list_mentions(db: AsyncSession, user: User, *, unread: bool = False, q: str | None = None,
                        page: int = 1, page_size: int = 25) -> dict[str, Any]:
    is_unread = _unread_mention(user)
    stmt = select(Comment, is_unread.label("unread")).where(await _my_mentions(db, user))
    if unread:
        stmt = stmt.where(is_unread)
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Comment.body.ilike(like), Comment.author_name.ilike(like)))
    total = await db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = (await db.execute(stmt.order_by(Comment.created_at.desc(), Comment.id.desc())
                             .offset((page - 1) * page_size).limit(page_size))).all()
    items = await _items(db, {(c.entity_type, c.entity_id) for c, _ in rows})
    me = f"](user:{user.id})"
    out = []
    for c, new in rows:
        item = items.get((c.entity_type, c.entity_id))
        out.append({"id": c.id, "entity_type": c.entity_type, "entity_id": c.entity_id, "entity_label": item.label if item else "",
                    "link": item.link if item else None, "body": c.body, "author_name": c.author_name, "created_at": c.created_at,
                    "unread": new, "to_me": me in c.body})
    return {"items": out, "page": page, "page_size": page_size, "total": total, "total_pages": max(1, ceil(total / page_size))}


async def read_mentions(db: AsyncSession, user: User, ids: list[int] | None) -> None:
    """Mark mentions read (all of them without ids); the bell shows them as read too."""
    stmt = update(UserNotification).where(UserNotification.user_id == user.id, UserNotification.read_at.is_(None))
    stmt = stmt.where(UserNotification.dedupe_key.like("mention:%") if ids is None
                      else UserNotification.dedupe_key.in_([_mention_key(i) for i in ids]))
    await db.execute(stmt.values(read_at=datetime.now(timezone.utc)))


async def _items(db: AsyncSession, refs: set[tuple[str, int]]) -> dict[tuple[str, int], Item]:
    """Names and links of several items, in one query per kind. The caller has checked access."""
    ids: dict[str, list[int]] = {}
    for kind, ref in refs:
        ids.setdefault(kind, []).append(ref)
    out: dict[tuple[str, int], Item] = {}
    if "asset" in ids:
        for a in (await db.execute(select(Asset).where(Asset.id.in_(ids["asset"])))).scalars():
            out["asset", a.id] = Item("asset", a.id, a.display_name, f"/assets/{a.id}?tab=discussion")
    if "employee" in ids:
        for i, name in (await db.execute(select(Employee.id, Employee.name).where(Employee.id.in_(ids["employee"])))).all():
            out["employee", i] = Item("employee", i, name, f"/employees/{i}?tab=discussion")
    if "document" in ids:
        for i, title in (await db.execute(select(Document.id, Document.title).where(Document.id.in_(ids["document"])))).all():
            out["document", i] = Item("document", i, title, f"/documents?discuss={i}")
    if "record" in ids:
        for i, name, slug in (await db.execute(select(Record.id, Record.name, RecordType.slug).join(
                RecordType, RecordType.id == Record.record_type_id).where(Record.id.in_(ids["record"])))).all():
            out["record", i] = Item("record", i, name, f"/records/{slug}/{i}?tab=discussion")
    return out


# --- Tasks ------------------------------------------------------------------

def _my_teams(user_id: int):
    return select(team_members.c.team_id).where(team_members.c.user_id == user_id)


def _assigned_to(user_id: int):
    return or_(Task.assignee_user_id == user_id, Task.assignee_team_id.in_(_my_teams(user_id)))


async def _on_items(db: AsyncSession, user: User):
    """WHERE clause: comments on items this person can open now (deleted documents and records are left out)."""
    parts = [Comment.entity_type == kind for kind in ("asset", "employee") if _can(user, kind)]
    if _can(user, "document"):
        parts.append(and_(Comment.entity_type == "document", Comment.entity_id.in_(select(Document.id).where(Document.deleted_at.is_(None)))))
    if _can(user, "record"):
        allowed = await access_service.allowed_type_ids(db, user)
        rows = select(Record.id).where(or_(Record.deleted_at.is_(None), Record.archived.is_(True)))
        if allowed is not None:
            rows = rows.where(Record.record_type_id.in_(allowed)) if allowed else rows.where(false())
        parts.append(and_(Comment.entity_type == "record", Comment.entity_id.in_(rows)))
    return or_(false(), *parts)


async def visible_tasks(db: AsyncSession, user: User):
    """WHERE clause: tasks on items this person can open, plus general tasks they are part of."""
    general = Task.entity_type.is_(None)
    parts = [general if user.is_superuser else and_(general, or_(Task.created_by == user.id, _assigned_to(user.id)))]
    for kind in ("asset", "employee", "document"):
        if _can(user, kind):
            parts.append(Task.entity_type == kind)
    if _can(user, "record"):
        allowed = await access_service.allowed_type_ids(db, user)
        mine = select(Record.id)
        if allowed is not None:
            mine = mine.where(Record.record_type_id.in_(allowed)) if allowed else mine.where(false())
        parts.append(and_(Task.entity_type == "record", Task.entity_id.in_(mine)))
    return or_(*parts)


async def _tasks_out(db: AsyncSession, tasks: list[Task], user: User) -> list[dict[str, Any]]:
    record_ids = [t.entity_id for t in tasks if t.entity_type == "record"]
    slugs = dict((await db.execute(select(Record.id, RecordType.slug).join(RecordType, RecordType.id == Record.record_type_id)
                                   .where(Record.id.in_(record_ids)))).all()) if record_ids else {}
    teams = set((await db.execute(_my_teams(user.id))).scalars())
    cols = [c.key for c in Task.__table__.columns if c.key not in ("workspace_id", "updated_at")]
    out = []
    for t in tasks:
        link = {"asset": f"/assets/{t.entity_id}?tab=discussion", "employee": f"/employees/{t.entity_id}?tab=discussion",
                "document": f"/documents?discuss={t.entity_id}"}.get(t.entity_type or "")
        if t.entity_type == "record" and t.entity_id in slugs:
            link = f"/records/{slugs[t.entity_id]}/{t.entity_id}?tab=discussion"
        mine = t.assignee_user_id == user.id or t.assignee_team_id in teams
        owns = t.created_by == user.id or user.is_superuser
        out.append({**{c: getattr(t, c) for c in cols}, "link": link, "mine": mine, "can_edit": owns, "can_progress": owns or mine})
    return out


async def _assignee(db: AsyncSession, item: Item | None, user_id: int | None, team_id: int | None) -> tuple[str | None, list[User]]:
    """(name to show, people to tell) after checking that they can open the item."""
    if user_id is not None:
        person = next((u for u in await active_people(db) if u.id == user_id), None)
        if person is None:
            raise ValidationException("Choose an active person in this workspace")
        if person.id not in await _who_can_open(db, [person], item):
            raise ValidationException(f"{person.name} cannot open this item, so they could not do the task. Change their access first or choose someone else.")
        return person.name, [person]
    if team_id is not None:
        team = await _team(db, team_id)
        ids = {m.id for m in _active_members(team)}
        members = [u for u in await active_people(db) if u.id in ids]
        if not members:
            raise ValidationException(f"{team.name} has no active members yet")
        if not await _who_can_open(db, members, item):
            raise ValidationException(f"Nobody in {team.name} can open this item. Change their access first or choose someone else.")
        return team.name, members
    return None, []


async def create_task(db: AsyncSession, data: TaskIn, user: User) -> dict[str, Any]:
    if not data.title.strip():
        raise ValidationException("Give the task a title")
    item = await open_item(db, user, data.entity_type, data.entity_id) if data.entity_type else None
    name, people = await _assignee(db, item, data.assignee_user_id, data.assignee_team_id)
    t = Task(**data.model_dump(exclude={"title"}), title=data.title.strip(), entity_label=item.label[:500] if item else None,
             assignee_name=name, created_by=user.id, created_by_name=user.name)
    db.add(t)
    await db.flush()
    await db.refresh(t)
    left_out = await _announce(db, t, people, user, item)
    await log_audit(db, "task.create", "task", t.id, t.title, user_id=user.id,
                    new_values={"about": t.entity_label, "assigned_to": name, "due": t.due_date.isoformat() if t.due_date else None})
    return {**(await _tasks_out(db, [t], user))[0], "not_notified": left_out}


async def _announce(db: AsyncSession, t: Task, people: list[User], actor: User, item: Item | None) -> list[str]:
    who = f"{t.assignee_name} (your team)" if t.assignee_team_id else "you"
    body = " · ".join(x for x in (t.entity_label, f"due {t.due_date.strftime('%d %b %Y')}" if t.due_date else None, t.details) if x)
    return await _tell(db, people, actor, item, "task", f"{actor.name} gave {who} a task: {t.title}", body, item.link if item else "/inbox?view=mine")


async def _task(db: AsyncSession, task_id: int, user: User) -> Task:
    t = (await db.execute(select(Task).where(Task.id == task_id, await visible_tasks(db, user)))).scalar_one_or_none()
    if t is None:
        raise NotFoundException("Task not found")
    return t


async def update_task(db: AsyncSession, task_id: int, data: TaskUpdate, user: User) -> dict[str, Any]:
    t = await _task(db, task_id, user)
    flags = (await _tasks_out(db, [t], user))[0]
    changes = data.model_dump(exclude_unset=True)
    for key in ("title", "action", "status"):
        if key in changes and changes[key] is None:
            del changes[key]
    if "title" in changes and not changes["title"].strip():
        raise ValidationException("Give the task a title")
    if set(changes) - {"status"} and not flags["can_edit"]:
        raise ForbiddenException("Only the person who created a task, or a system administrator, can change it")
    if "status" in changes and not flags["can_progress"]:
        raise ForbiddenException("Only the people working on a task, or the person who created it, can change its status")

    item = None
    if t.entity_type:
        try:
            item = await open_item(db, user, t.entity_type, t.entity_id)
        except NotFoundException:  # the item is in the trash; the task can still be finished
            item = Item(t.entity_type, t.entity_id, t.entity_label or "", "/inbox?view=done")
    old = {k: getattr(t, k) for k in changes}
    left_out: list[str] = []
    if {"assignee_user_id", "assignee_team_id"} & set(changes):
        who, team = changes.pop("assignee_user_id", None), changes.pop("assignee_team_id", None)
        if who is not None and team is not None:
            raise ValidationException("Assign a person or a team, not both")
        if (who, team) != (t.assignee_user_id, t.assignee_team_id):
            old["assigned_to"] = t.assignee_name
            t.assignee_name, people = await _assignee(db, item, who, team)
            t.assignee_user_id, t.assignee_team_id = who, team
            left_out = await _announce(db, t, people, user, item)
    was = t.status
    for k, v in changes.items():
        setattr(t, k, v.strip() if k == "title" else v)
    if t.status != was:
        t.completed_at = datetime.now(timezone.utc) if t.status == "done" else None
        t.completed_by_name = user.name if t.status == "done" else None
        if t.status == "done" and t.created_by:
            creator = [u for u in await active_people(db) if u.id == t.created_by]
            await _tell(db, creator, user, item, "task_done", f"{user.name} finished: {t.title}", t.entity_label,
                        item.link if item else "/inbox?view=done")
    await db.flush()
    new = {k: getattr(t, k) for k in changes}
    if "assigned_to" in old:
        new["assigned_to"] = t.assignee_name
    old = {k: (v.isoformat() if hasattr(v, "isoformat") else v) for k, v in old.items() if not k.startswith("assignee_")}
    new = {k: (v.isoformat() if hasattr(v, "isoformat") else v) for k, v in new.items()}
    if old != new:
        await log_audit(db, "task.status" if set(new) == {"status"} else "task.update", "task", t.id, t.title,
                        old_values=old, new_values=new, user_id=user.id)
    return {**(await _tasks_out(db, [t], user))[0], "not_notified": left_out}


async def delete_task(db: AsyncSession, task_id: int, user: User) -> None:
    t = await _task(db, task_id, user)
    if t.created_by != user.id and not user.is_superuser:
        raise ForbiddenException("Only the person who created a task, or a system administrator, can delete it")
    await db.delete(t)
    await log_audit(db, "task.delete", "task", t.id, t.title, user_id=user.id)


async def list_tasks(db: AsyncSession, user: User, *, scope: str = "mine", status: str = "open", q: str | None = None,
                     page: int = 1, page_size: int = 50) -> dict[str, Any]:
    stmt = select(Task).where(await visible_tasks(db, user))
    if scope == "mine":
        stmt = stmt.where(_assigned_to(user.id))
    elif scope == "created":
        stmt = stmt.where(Task.created_by == user.id)
    if status == "open":
        stmt = stmt.where(Task.status.in_(OPEN))
    elif status == "done":
        stmt = stmt.where(Task.status == "done")
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(Task.title.ilike(like), Task.entity_label.ilike(like), Task.assignee_name.ilike(like), Task.details.ilike(like)))
    total = await db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    order = (Task.completed_at.desc().nulls_last(),) if status == "done" else ((Task.status == "done").asc(), Task.due_date.asc().nulls_last())
    rows = list((await db.execute(stmt.order_by(*order, Task.id.desc()).offset((page - 1) * page_size).limit(page_size))).scalars())
    return {"items": await _tasks_out(db, rows, user), "page": page, "page_size": page_size, "total": total,
            "total_pages": max(1, ceil(total / page_size))}


async def task_counts(db: AsyncSession, user: User) -> dict[str, int]:
    is_open, mine = Task.status.in_(OPEN), _assigned_to(user.id)
    today = await app_today(db)
    row = (await db.execute(select(
        func.count(Task.id).filter(is_open, mine),
        func.count(Task.id).filter(is_open, mine, Task.due_date < today),
        func.count(Task.id).filter(is_open, Task.created_by == user.id),
        func.count(Task.id).filter(is_open),
        func.count(Task.id).filter(Task.status == "done"),
    ).where(await visible_tasks(db, user)))).one()
    mentions = await db.scalar(select(func.count(Comment.id)).where(await _my_mentions(db, user), _unread_mention(user)))
    return {**dict(zip(("mine", "overdue", "created", "all", "done"), row)), "mentions": mentions or 0}


async def due_tasks(db: AsyncSession, user: User, d0) -> list[Task]:
    """Open tasks for this person that are due today or late (the bell)."""
    return list((await db.execute(select(Task).where(await visible_tasks(db, user), _assigned_to(user.id), Task.status.in_(OPEN),
                                                     Task.due_date <= d0).order_by(Task.due_date).limit(100))).scalars())


async def discussion(db: AsyncSession, user: User, entity_type: str, entity_id: int) -> dict[str, Any]:
    item = await open_item(db, user, entity_type, entity_id)
    comments = (await db.execute(select(Comment).where(Comment.entity_type == entity_type, Comment.entity_id == entity_id)
                                 .order_by(Comment.created_at.desc(), Comment.id.desc()).limit(500))).scalars().all()
    tasks = list((await db.execute(select(Task).where(Task.entity_type == entity_type, Task.entity_id == entity_id)
                                   .order_by((Task.status == "done").asc(), Task.due_date.asc().nulls_last(), Task.id.desc()).limit(500))).scalars())
    return {"label": item.label, "comments": [_comment_out(c, user) for c in reversed(comments)], "tasks": await _tasks_out(db, tasks, user)}


async def forget(db: AsyncSession, entity_type: str, ids: list[int]) -> None:
    """The items are being deleted for good: remove their comments, and keep their tasks
    (with the item's name) for the people involved."""
    if not ids:
        return
    await db.execute(delete(Comment).where(Comment.entity_type == entity_type, Comment.entity_id.in_(ids)))
    await db.execute(update(Task).where(Task.entity_type == entity_type, Task.entity_id.in_(ids)).values(entity_type=None, entity_id=None))
