"""SQL exports and sending them to Telegram on a schedule

data_exports also holds SQL files (kind) and copies sent to admins on Telegram
(destination, attempts, deliveries). export_schedules says when, to whom and with
which password; it is a company table, so it gets the workspace RLS policies.

Revision ID: 0033
Revises: 0032
Create Date: 2027-01-01 13:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from app.db.rls import grant_statements, tenant_disable_statements, tenant_statements


revision: str = '0033'
down_revision: Union[str, None] = '0032'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('data_exports', sa.Column('kind', sa.String(length=10), server_default='zip', nullable=False))
    op.add_column('data_exports', sa.Column('destination', sa.String(length=20), server_default='download', nullable=False))
    op.add_column('data_exports', sa.Column('attempts', sa.Integer(), server_default='0', nullable=False))
    op.add_column('data_exports', sa.Column('deliveries', postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.create_table('export_schedules',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('enabled', sa.Boolean(), server_default='false', nullable=False),
    sa.Column('every', sa.String(length=10), server_default='week', nullable=False),
    sa.Column('weekday', sa.Integer(), server_default='0', nullable=False),
    sa.Column('monthday', sa.Integer(), server_default='1', nullable=False),
    sa.Column('hour', sa.Integer(), server_default='8', nullable=False),
    sa.Column('password', sa.Text(), nullable=True),
    sa.Column('recipient_ids', postgresql.JSONB(astext_type=sa.Text()), server_default='[]', nullable=False),
    sa.Column('next_run_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('workspace_id', sa.Integer(), server_default=sa.text("(nullif(current_setting('app.workspace_id', true), ''))::integer"), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['workspace_id'], ['workspaces.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('workspace_id', name='uq_export_schedules_workspace')
    )
    op.create_index(op.f('ix_export_schedules_next_run_at'), 'export_schedules', ['next_run_at'], unique=False)
    op.create_index(op.f('ix_export_schedules_workspace_id'), 'export_schedules', ['workspace_id'], unique=False)
    for sql in tenant_statements(("export_schedules",)) + grant_statements():
        op.execute(sql)


def downgrade() -> None:
    for sql in tenant_disable_statements(("export_schedules",)):
        op.execute(sql)
    op.drop_table('export_schedules')
    for name in ('deliveries', 'attempts', 'destination', 'kind'):
        op.drop_column('data_exports', name)
