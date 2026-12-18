"""loaner lending (borrow kind, covered repair) and in-app notifications

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-18 12:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

from app.db.rls import grant_statements


revision: str = '0011'
down_revision: Union[str, None] = '0010'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('asset_borrows', sa.Column('kind', sa.String(length=20), server_default='borrow', nullable=False))
    op.add_column('asset_borrows', sa.Column('covers_repair_id', sa.Integer(), nullable=True))
    op.create_foreign_key('asset_borrows_covers_repair_id_fkey', 'asset_borrows', 'asset_repairs', ['covers_repair_id'], ['id'], ondelete='SET NULL')
    op.create_index(op.f('ix_asset_borrows_kind'), 'asset_borrows', ['kind'], unique=False)
    op.create_index(op.f('ix_asset_borrows_covers_repair_id'), 'asset_borrows', ['covers_repair_id'], unique=False)
    op.create_table('user_notifications',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('kind', sa.String(length=30), nullable=False),
    sa.Column('title', sa.String(length=255), nullable=False),
    sa.Column('body', sa.Text(), nullable=True),
    sa.Column('link', sa.String(length=500), nullable=True),
    sa.Column('dedupe_key', sa.String(length=200), nullable=True),
    sa.Column('read_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('user_id', 'dedupe_key', name='uq_user_notification_dedupe')
    )
    op.create_index(op.f('ix_user_notifications_user_id'), 'user_notifications', ['user_id'], unique=False)
    op.create_index(op.f('ix_user_notifications_created_at'), 'user_notifications', ['created_at'], unique=False)
    op.create_index('ix_user_notifications_unread', 'user_notifications', ['user_id'], unique=False, postgresql_where=sa.text('read_at IS NULL'))
    for sql in grant_statements():
        op.execute(sql)


def downgrade() -> None:
    op.drop_index('ix_user_notifications_unread', table_name='user_notifications', postgresql_where=sa.text('read_at IS NULL'))
    op.drop_index(op.f('ix_user_notifications_created_at'), table_name='user_notifications')
    op.drop_index(op.f('ix_user_notifications_user_id'), table_name='user_notifications')
    op.drop_table('user_notifications')
    op.drop_index(op.f('ix_asset_borrows_covers_repair_id'), table_name='asset_borrows')
    op.drop_index(op.f('ix_asset_borrows_kind'), table_name='asset_borrows')
    op.drop_constraint('asset_borrows_covers_repair_id_fkey', 'asset_borrows', type_='foreignkey')
    op.drop_column('asset_borrows', 'covers_repair_id')
    op.drop_column('asset_borrows', 'kind')
