"""self-service sign-up, email invitations, workspace row security

``signup_requests`` holds sign-ups until their email is confirmed;
``users.invitation_pending`` marks invited users who have not chosen a password
yet; ``password_reset_tokens.purpose`` tells invite links from reset links.
Row-level security on ``workspaces``: a workspace reads only its own row.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-19 10:00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

from app.db.rls import grant_statements, workspace_table_statements

revision: str = '0015'
down_revision: Union[str, None] = '0014'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'signup_requests',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('email', sa.String(length=255), nullable=False),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('company_name', sa.String(length=255), nullable=False),
        sa.Column('hashed_password', sa.String(length=255), nullable=False),
        sa.Column('token_hash', sa.String(length=64), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('used_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('token_hash'),
    )
    op.create_index(op.f('ix_signup_requests_email'), 'signup_requests', ['email'], unique=False)
    op.add_column('users', sa.Column('invitation_pending', sa.Boolean(), server_default='false', nullable=False))
    op.add_column('password_reset_tokens', sa.Column('purpose', sa.String(length=20), server_default='reset', nullable=False))
    for sql in workspace_table_statements() + grant_statements():
        op.execute(sql)


def downgrade() -> None:
    for p in ("tenant_base", "tenant_select", "tenant_insert", "tenant_update", "tenant_delete"):
        op.execute(f"DROP POLICY IF EXISTS keepit_{p} ON workspaces")
    op.execute("ALTER TABLE workspaces NO FORCE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE workspaces DISABLE ROW LEVEL SECURITY")
    op.drop_column('password_reset_tokens', 'purpose')
    op.drop_column('users', 'invitation_pending')
    op.drop_index(op.f('ix_signup_requests_email'), table_name='signup_requests')
    op.drop_table('signup_requests')
