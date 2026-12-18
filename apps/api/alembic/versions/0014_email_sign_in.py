"""email sign-in: usernames unique per workspace, staff workspace flag

Sign-in is by email only, so a username needs to be unique only within its
workspace (two companies may both have an "allen"). Emails stay unique across
all workspaces; keepit_email_taken() lets a workspace check that without
seeing other workspaces' users. workspaces.is_internal marks Keepit's own
staff workspace, where platform admins live.

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-19 00:30:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

from app.db.rls import email_lookup_statements

revision: str = '0014'
down_revision: Union[str, None] = '0013'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_index(op.f('ix_users_username'), table_name='users')
    op.create_index(op.f('ix_users_username'), 'users', ['username'], unique=False)
    op.create_unique_constraint('uq_users_username', 'users', ['workspace_id', 'username'])
    op.add_column('workspaces', sa.Column('is_internal', sa.Boolean(), server_default='false', nullable=False))
    for sql in email_lookup_statements():
        op.execute(sql)


def downgrade() -> None:
    op.execute("DROP FUNCTION IF EXISTS keepit_email_taken(text, integer)")
    op.drop_column('workspaces', 'is_internal')
    op.drop_constraint('uq_users_username', 'users', type_='unique')
    op.drop_index(op.f('ix_users_username'), table_name='users')
    op.create_index(op.f('ix_users_username'), 'users', ['username'], unique=True)
