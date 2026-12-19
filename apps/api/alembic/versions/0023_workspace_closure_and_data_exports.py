"""workspace closure and data exports

Owners can export the whole workspace as a ZIP (data_exports, built by the worker)
and close it: closed_at / closed_by_name / delete_after on workspaces. The billing
worker deletes a closed workspace for good once delete_after has passed.
data_exports is a company table, so it gets the workspace RLS policies.

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-19 18:53:23.438860

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

from app.db.rls import grant_statements, tenant_disable_statements, tenant_statements


revision: str = '0023'
down_revision: Union[str, None] = '0022'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('data_exports',
    sa.Column('id', sa.String(length=64), nullable=False),
    sa.Column('requested_by_id', sa.Integer(), nullable=True),
    sa.Column('requested_by_name', sa.String(length=255), nullable=False),
    sa.Column('status', sa.String(length=20), server_default='pending', nullable=False),
    sa.Column('error', sa.Text(), nullable=True),
    sa.Column('claim_token', sa.String(length=64), nullable=True),
    sa.Column('leased_until', sa.DateTime(timezone=True), nullable=True),
    sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('size_bytes', sa.BigInteger(), nullable=True),
    sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('workspace_id', sa.Integer(), server_default=sa.text("(nullif(current_setting('app.workspace_id', true), ''))::integer"), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['requested_by_id'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['workspace_id'], ['workspaces.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_data_exports_expires_at'), 'data_exports', ['expires_at'], unique=False)
    op.create_index(op.f('ix_data_exports_requested_by_id'), 'data_exports', ['requested_by_id'], unique=False)
    op.create_index(op.f('ix_data_exports_status'), 'data_exports', ['status'], unique=False)
    op.create_index(op.f('ix_data_exports_workspace_id'), 'data_exports', ['workspace_id'], unique=False)
    op.add_column('workspaces', sa.Column('closed_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('workspaces', sa.Column('closed_by_name', sa.String(length=255), nullable=True))
    op.add_column('workspaces', sa.Column('delete_after', sa.DateTime(timezone=True), nullable=True))
    op.create_index(op.f('ix_workspaces_delete_after'), 'workspaces', ['delete_after'], unique=False)
    for sql in tenant_statements(("data_exports",)) + grant_statements():
        op.execute(sql)


def downgrade() -> None:
    for sql in tenant_disable_statements(("data_exports",)):
        op.execute(sql)
    op.drop_index(op.f('ix_workspaces_delete_after'), table_name='workspaces')
    op.drop_column('workspaces', 'delete_after')
    op.drop_column('workspaces', 'closed_by_name')
    op.drop_column('workspaces', 'closed_at')
    op.drop_index(op.f('ix_data_exports_workspace_id'), table_name='data_exports')
    op.drop_index(op.f('ix_data_exports_status'), table_name='data_exports')
    op.drop_index(op.f('ix_data_exports_requested_by_id'), table_name='data_exports')
    op.drop_index(op.f('ix_data_exports_expires_at'), table_name='data_exports')
    op.drop_table('data_exports')
