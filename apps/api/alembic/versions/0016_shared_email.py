"""one email in several workspaces

An email address was unique across Keepit; now it is unique within a workspace,
so one person can belong to several companies (app/services/identity.py).
Emails are stored in lower case.

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-19 12:00:00

"""
from typing import Sequence, Union

from alembic import op

revision: str = '0016'
down_revision: Union[str, None] = '0015'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Lower-case emails where that does not clash with another row of the same workspace.
    op.execute("""
        UPDATE users u SET email = lower(u.email)
        WHERE u.email <> lower(u.email)
          AND NOT EXISTS (SELECT 1 FROM users o WHERE o.id <> u.id AND o.workspace_id = u.workspace_id AND lower(o.email) = lower(u.email))
    """)
    op.drop_index('ix_users_email', table_name='users')
    op.create_index(op.f('ix_users_email'), 'users', ['email'], unique=False)
    op.create_unique_constraint('uq_users_email', 'users', ['workspace_id', 'email'])


def downgrade() -> None:
    # Fails if one email is now used in several workspaces (that data cannot fit the old rule).
    op.drop_constraint('uq_users_email', 'users', type_='unique')
    op.drop_index(op.f('ix_users_email'), table_name='users')
    op.create_index('ix_users_email', 'users', ['email'], unique=True)
