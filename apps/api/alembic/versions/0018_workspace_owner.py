"""workspace owner

The person who created a workspace is its owner: a system administrator that
other admins cannot remove, demote, deactivate or edit. Existing workspaces get
their first active system administrator as owner.

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-19 18:00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = '0018'
down_revision: Union[str, None] = '0017'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('users', sa.Column('is_owner', sa.Boolean(), server_default='false', nullable=False))
    op.execute("""
        UPDATE users SET is_owner = true WHERE id IN (
            SELECT DISTINCT ON (u.workspace_id) u.id FROM users u JOIN workspaces w ON w.id = u.workspace_id
            WHERE NOT w.is_internal AND u.is_superuser AND u.is_active AND NOT u.invitation_pending
              AND NOT u.is_platform_admin AND u.support_for_id IS NULL
            ORDER BY u.workspace_id, u.id)
    """)


def downgrade() -> None:
    op.drop_column('users', 'is_owner')
