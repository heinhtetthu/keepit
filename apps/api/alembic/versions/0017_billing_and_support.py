"""manual payment, archived workspaces and staff support access

Pro prices over time (starting at MMK 2,000,000/year), payment methods, customer
payments with their slips and numbered receipts, the archived/suspended
workspace states and renewal notices, and Keepit staff support visits.

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-19 15:00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

from app.db.rls import grant_statements, tenant_disable_statements, tenant_statements

revision: str = '0017'
down_revision: Union[str, None] = '0016'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

CURRENT_WORKSPACE = sa.text("(nullif(current_setting('app.workspace_id', true), ''))::integer")


def upgrade() -> None:
    op.create_table(
        'plan_prices',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('amount', sa.Integer(), nullable=False),
        sa.Column('currency', sa.String(length=3), server_default='MMK', nullable=False),
        sa.Column('effective_from', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('note', sa.Text(), nullable=True),
        sa.Column('created_by', sa.String(length=255), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.execute("INSERT INTO plan_prices (amount, currency, note, created_by) VALUES (2000000, 'MMK', 'Launch price', 'migration')")
    op.create_table(
        'payment_methods',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('kind', sa.String(length=20), nullable=False),
        sa.Column('label', sa.String(length=100), nullable=False),
        sa.Column('account_name', sa.String(length=255), nullable=True),
        sa.Column('account_number', sa.String(length=100), nullable=True),
        sa.Column('bank_name', sa.String(length=255), nullable=True),
        sa.Column('instructions', sa.Text(), nullable=True),
        sa.Column('qr_data', sa.LargeBinary(), nullable=True),
        sa.Column('qr_mime', sa.String(length=100), nullable=True),
        sa.Column('active', sa.Boolean(), server_default='true', nullable=False),
        sa.Column('sort_order', sa.Integer(), server_default='0', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_table(
        'payments',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('workspace_id', sa.Integer(), server_default=CURRENT_WORKSPACE, nullable=False),
        sa.Column('amount', sa.Integer(), nullable=False),
        sa.Column('currency', sa.String(length=3), server_default='MMK', nullable=False),
        sa.Column('years', sa.Integer(), server_default='1', nullable=False),
        sa.Column('method_id', sa.Integer(), nullable=True),
        sa.Column('method_label', sa.String(length=100), nullable=False),
        sa.Column('reference', sa.String(length=100), nullable=True),
        sa.Column('slip_data', sa.LargeBinary(), nullable=False),
        sa.Column('slip_mime', sa.String(length=100), nullable=False),
        sa.Column('slip_name', sa.String(length=255), nullable=False),
        sa.Column('status', sa.String(length=20), server_default='pending', nullable=False),
        sa.Column('submitted_by_id', sa.Integer(), nullable=True),
        sa.Column('submitted_by_name', sa.String(length=255), nullable=True),
        sa.Column('reviewed_by_name', sa.String(length=255), nullable=True),
        sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('review_note', sa.Text(), nullable=True),
        sa.Column('period_start', sa.DateTime(timezone=True), nullable=True),
        sa.Column('period_end', sa.DateTime(timezone=True), nullable=True),
        sa.Column('receipt_number', sa.String(length=30), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['method_id'], ['payment_methods.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['submitted_by_id'], ['users.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['workspace_id'], ['workspaces.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('receipt_number'),
    )
    op.create_index(op.f('ix_payments_status'), 'payments', ['status'], unique=False)
    op.create_index(op.f('ix_payments_workspace_id'), 'payments', ['workspace_id'], unique=False)
    op.create_table(
        'support_access',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('staff_user_id', sa.Integer(), nullable=False),
        sa.Column('workspace_id', sa.Integer(), nullable=False),
        sa.Column('support_user_id', sa.Integer(), nullable=False),
        sa.Column('reason', sa.Text(), nullable=False),
        sa.Column('started_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('ended_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['staff_user_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['support_user_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['workspace_id'], ['workspaces.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_support_access_staff_user_id'), 'support_access', ['staff_user_id'], unique=False)
    op.create_index(op.f('ix_support_access_support_user_id'), 'support_access', ['support_user_id'], unique=False)
    op.create_index(op.f('ix_support_access_workspace_id'), 'support_access', ['workspace_id'], unique=False)
    op.add_column('users', sa.Column('support_for_id', sa.Integer(), nullable=True))
    op.create_foreign_key('users_support_for_id_fkey', 'users', 'users', ['support_for_id'], ['id'], ondelete='CASCADE')
    op.add_column('workspaces', sa.Column('status_reason', sa.Text(), nullable=True))
    op.add_column('workspaces', sa.Column('archived_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('workspaces', sa.Column('renewal_notice', sa.String(length=60), nullable=True))
    op.execute("CREATE SEQUENCE IF NOT EXISTS receipt_number_seq")
    for sql in tenant_statements(["payments"]) + grant_statements():
        op.execute(sql)


def downgrade() -> None:
    for sql in tenant_disable_statements(["payments"]):
        op.execute(sql)
    op.execute("DROP SEQUENCE IF EXISTS receipt_number_seq")
    op.drop_column('workspaces', 'renewal_notice')
    op.drop_column('workspaces', 'archived_at')
    op.drop_column('workspaces', 'status_reason')
    op.drop_constraint('users_support_for_id_fkey', 'users', type_='foreignkey')
    op.drop_column('users', 'support_for_id')
    op.drop_table('support_access')
    op.drop_table('payments')
    op.drop_table('payment_methods')
    op.drop_table('plan_prices')
