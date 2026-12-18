"""The workspace column every company-owned table carries.

Rows never set workspace_id by hand: the column defaults to the workspace of
the current database session (``app.workspace_id``, set per request by
``app.db.session.set_rls_context`` and per job by ``use_workspace``). A row
written with no workspace in context fails the NOT NULL check instead of
landing in the wrong company.
"""
from sqlalchemy import ForeignKey, text
from sqlalchemy.orm import Mapped, mapped_column

CURRENT_WORKSPACE = text("(nullif(current_setting('app.workspace_id', true), ''))::integer")


class WorkspaceMixin:
    workspace_id: Mapped[int] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True, server_default=CURRENT_WORKSPACE)


class OptionalWorkspaceMixin:
    """For tables that also hold platform-wide rows (workspace_id NULL)."""
    workspace_id: Mapped[int | None] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=True, index=True, server_default=CURRENT_WORKSPACE)
