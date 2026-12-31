"""several responsible people per shared account

shared_account_responsible replaces shared_accounts.responsible_id; the people already set are kept.

Revision ID: 0029
Revises: 0028
Create Date: 2026-12-31 23:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

from app.db.rls import grant_statements, tenant_disable_statements, tenant_statements


revision: str = '0029'
down_revision: Union[str, None] = '0028'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("shared_account_responsible",)


def upgrade() -> None:
    op.create_table('shared_account_responsible',
    sa.Column('shared_account_id', sa.Integer(), nullable=False),
    sa.Column('employee_id', sa.Integer(), nullable=False),
    sa.Column('workspace_id', sa.Integer(), server_default=sa.text("(nullif(current_setting('app.workspace_id', true), ''))::integer"), nullable=False),
    sa.ForeignKeyConstraint(['shared_account_id'], ['shared_accounts.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['employee_id'], ['employees.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['workspace_id'], ['workspaces.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('shared_account_id', 'employee_id')
    )
    op.create_index(op.f('ix_shared_account_responsible_employee_id'), 'shared_account_responsible', ['employee_id'], unique=False)
    op.create_index(op.f('ix_shared_account_responsible_workspace_id'), 'shared_account_responsible', ['workspace_id'], unique=False)
    op.execute("INSERT INTO shared_account_responsible (shared_account_id, employee_id, workspace_id) "
               "SELECT id, responsible_id, workspace_id FROM shared_accounts WHERE responsible_id IS NOT NULL")
    op.drop_index(op.f('ix_shared_accounts_responsible_id'), table_name='shared_accounts')
    op.drop_column('shared_accounts', 'responsible_id')
    for sql in tenant_statements(TABLES) + grant_statements():
        op.execute(sql)


def downgrade() -> None:
    """One person per account again: the first one stays."""
    op.add_column('shared_accounts', sa.Column('responsible_id', sa.Integer(), nullable=True))
    op.create_foreign_key('shared_accounts_responsible_id_fkey', 'shared_accounts', 'employees', ['responsible_id'], ['id'], ondelete='SET NULL')
    op.create_index(op.f('ix_shared_accounts_responsible_id'), 'shared_accounts', ['responsible_id'], unique=False)
    op.execute("UPDATE shared_accounts a SET responsible_id = "
               "(SELECT min(r.employee_id) FROM shared_account_responsible r WHERE r.shared_account_id = a.id)")
    for sql in tenant_disable_statements(TABLES):
        op.execute(sql)
    op.drop_table('shared_account_responsible')
