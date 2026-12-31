"""Teams, comments and tasks: how people in a workspace tell each other what to do.

Comments and tasks point at an item by (entity_type, entity_id), like document
links. Who may read them is decided by who may open the item itself
(app/services/collab.py)."""
from datetime import date, datetime

from sqlalchemy import Column, Date, DateTime, ForeignKey, Index, Integer, String, Table, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin
from app.db.tenant import CURRENT_WORKSPACE, WorkspaceMixin

COLLAB_ENTITIES = ("asset", "employee", "record", "document")
TASK_ACTIONS = ("update", "add", "delete", "review", "other")
TASK_STATUSES = ("open", "in_progress", "done")

team_members = Table(
    "team_members",
    Base.metadata,
    Column("team_id", ForeignKey("teams.id", ondelete="CASCADE"), primary_key=True),
    Column("user_id", ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True),
    Column("workspace_id", ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True, server_default=CURRENT_WORKSPACE),
)


class Team(WorkspaceMixin, Base, TimestampMixin):
    """A named group of users that can be mentioned and given tasks."""
    __tablename__ = "teams"
    __table_args__ = (UniqueConstraint("workspace_id", "name", name="uq_teams_name"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str | None] = mapped_column(String(300))

    members: Mapped[list["User"]] = relationship(secondary=team_members, lazy="selectin", order_by="User.name")  # noqa: F821


class Comment(WorkspaceMixin, Base, TimestampMixin):
    """Mentions are written in the text as @[Name](user:5) or @[Name](team:3)."""
    __tablename__ = "comments"
    __table_args__ = (Index("ix_comments_entity", "entity_type", "entity_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    entity_type: Mapped[str] = mapped_column(String(20), nullable=False)
    entity_id: Mapped[int] = mapped_column(Integer, nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    author_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    author_name: Mapped[str] = mapped_column(String(255), nullable=False)  # snapshot
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The comment that started the thread; replies are one level deep.
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("comments.id", ondelete="CASCADE"), index=True)
    # Deleted, but others replied: the text is gone and only its place in the thread stays.
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Task(WorkspaceMixin, Base, TimestampMixin):
    """Something a person or a team should do, usually about one item."""
    __tablename__ = "tasks"
    __table_args__ = (Index("ix_tasks_entity", "entity_type", "entity_id"), Index("ix_tasks_ws_status_due", "workspace_id", "status", "due_date"))

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    details: Mapped[str | None] = mapped_column(Text)
    action: Mapped[str] = mapped_column(String(20), default="update", nullable=False)
    entity_type: Mapped[str | None] = mapped_column(String(20))
    entity_id: Mapped[int | None] = mapped_column(Integer)
    entity_label: Mapped[str | None] = mapped_column(String(500))  # snapshot, kept if the item is deleted
    assignee_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    assignee_team_id: Mapped[int | None] = mapped_column(ForeignKey("teams.id", ondelete="SET NULL"), index=True)
    assignee_name: Mapped[str | None] = mapped_column(String(255))  # snapshot
    due_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(20), default="open", server_default="open", nullable=False, index=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    created_by_name: Mapped[str] = mapped_column(String(255), nullable=False)  # snapshot
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_by_name: Mapped[str | None] = mapped_column(String(255))
