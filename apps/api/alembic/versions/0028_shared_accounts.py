"""shared accounts

Generic accounts (hr@, finance@) that can hold licenses without being employees, each with a
responsible person. record_assignments.shared_account_id links "Who had it" to them.

Revision ID: 0028
Revises: 0027
Create Date: 2026-12-31 21:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

from app.db.rls import grant_statements, tenant_disable_statements, tenant_statements


revision: str = '0028'
down_revision: Union[str, None] = '0027'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("shared_accounts",)


def upgrade() -> None:
    op.create_table('shared_accounts',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('name', sa.String(length=200), nullable=False),
    sa.Column('email', sa.String(length=255), nullable=False),
    sa.Column('business_unit', sa.String(length=100), nullable=True),
    sa.Column('responsible_id', sa.Integer(), nullable=True),
    sa.Column('needs_license', sa.Boolean(), server_default='false', nullable=False),
    sa.Column('notes', sa.Text(), nullable=True),
    sa.Column('workspace_id', sa.Integer(), server_default=sa.text("(nullif(current_setting('app.workspace_id', true), ''))::integer"), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['responsible_id'], ['employees.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['workspace_id'], ['workspaces.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_shared_accounts_responsible_id'), 'shared_accounts', ['responsible_id'], unique=False)
    op.create_index(op.f('ix_shared_accounts_workspace_id'), 'shared_accounts', ['workspace_id'], unique=False)
    op.create_index('uq_shared_accounts_email', 'shared_accounts', ['workspace_id', sa.text('lower(email)')], unique=True)
    op.create_index('uq_shared_accounts_name', 'shared_accounts', ['workspace_id', sa.text('lower(name)')], unique=True)
    op.add_column('record_assignments', sa.Column('shared_account_id', sa.Integer(), nullable=True))
    op.create_index(op.f('ix_record_assignments_shared_account_id'), 'record_assignments', ['shared_account_id'], unique=False)
    op.create_foreign_key('record_assignments_shared_account_id_fkey', 'record_assignments', 'shared_accounts',
                          ['shared_account_id'], ['id'], ondelete='SET NULL')
    for sql in tenant_statements(TABLES) + grant_statements():
        op.execute(sql)


def downgrade() -> None:
    op.drop_constraint('record_assignments_shared_account_id_fkey', 'record_assignments', type_='foreignkey')
    op.drop_index(op.f('ix_record_assignments_shared_account_id'), table_name='record_assignments')
    op.drop_column('record_assignments', 'shared_account_id')
    for sql in tenant_disable_statements(TABLES):
        op.execute(sql)
    op.drop_table('shared_accounts')
