from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

CollabEntity = Literal["asset", "employee", "record", "document"]
TaskAction = Literal["update", "add", "delete", "review", "other"]
TaskStatus = Literal["open", "in_progress", "done"]


class PersonOut(BaseModel):
    id: int
    name: str
    can_open: bool = True


class TeamMemberOut(BaseModel):
    id: int
    name: str
    model_config = {"from_attributes": True}


class TeamOut(BaseModel):
    id: int
    name: str
    description: str | None = None
    members: list[TeamMemberOut] = []
    model_config = {"from_attributes": True}


class PeopleOut(BaseModel):
    people: list[PersonOut]
    teams: list[TeamOut]


class TeamIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=300)
    member_ids: list[int] = Field(default=[], max_length=500)


class CommentIn(BaseModel):
    entity_type: CollabEntity
    entity_id: int
    body: str = Field(min_length=1, max_length=5000, description="Mentions are written @[Name](user:5) or @[Name](team:3)")
    parent_id: int | None = Field(default=None, description="The comment this replies to. A reply to a reply joins the same thread.")


class CommentUpdate(BaseModel):
    body: str = Field(min_length=1, max_length=5000)


class CommentOut(BaseModel):
    id: int
    entity_type: CollabEntity
    entity_id: int
    body: str
    author_id: int | None
    author_name: str
    created_at: datetime
    edited_at: datetime | None = None
    # The comment that started the thread this is a reply in.
    parent_id: int | None = None
    # Deleted while it had replies: no text, only its place in the thread.
    removed: bool = False
    can_edit: bool = False
    can_delete: bool = False
    # People mentioned (or on a mentioned team) who cannot open this item, so were not notified.
    not_notified: list[str] = []


class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    details: str | None = Field(default=None, max_length=5000)
    action: TaskAction = "update"
    entity_type: CollabEntity | None = None
    entity_id: int | None = None
    assignee_user_id: int | None = None
    assignee_team_id: int | None = None
    due_date: date | None = None

    @model_validator(mode="after")
    def _pairs(self):
        if (self.entity_type is None) != (self.entity_id is None):
            raise ValueError("entity_type and entity_id go together")
        if self.assignee_user_id is not None and self.assignee_team_id is not None:
            raise ValueError("Assign a person or a team, not both")
        return self


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    details: str | None = Field(default=None, max_length=5000)
    action: TaskAction | None = None
    assignee_user_id: int | None = None
    assignee_team_id: int | None = None
    due_date: date | None = None
    status: TaskStatus | None = None


class TaskOut(BaseModel):
    id: int
    title: str
    details: str | None
    action: TaskAction
    entity_type: CollabEntity | None
    entity_id: int | None
    entity_label: str | None
    link: str | None = None
    assignee_user_id: int | None
    assignee_team_id: int | None
    assignee_name: str | None
    due_date: date | None
    status: TaskStatus
    created_by: int | None
    created_by_name: str
    created_at: datetime
    completed_at: datetime | None
    completed_by_name: str | None
    mine: bool = False
    can_edit: bool = False
    can_progress: bool = False
    not_notified: list[str] = []


class TaskPage(BaseModel):
    items: list[TaskOut]
    page: int
    page_size: int
    total: int
    total_pages: int


class TaskCounts(BaseModel):
    mine: int
    overdue: int
    created: int
    all: int
    done: int
    mentions: int = Field(default=0, description="Unread mentions of you or your teams")


class MentionOut(BaseModel):
    """A comment that mentions you or one of your teams."""
    id: int
    entity_type: CollabEntity
    entity_id: int
    entity_label: str
    link: str | None
    body: str
    author_name: str
    created_at: datetime
    unread: bool
    # Mentioned by name; otherwise through a team.
    to_me: bool


class MentionPage(BaseModel):
    items: list[MentionOut]
    page: int
    page_size: int
    total: int
    total_pages: int


class MentionsRead(BaseModel):
    ids: list[int] | None = Field(default=None, max_length=500, description="Comment ids; leave out to mark all as read")


class DiscussionOut(BaseModel):
    label: str
    comments: list[CommentOut]
    tasks: list[TaskOut]
