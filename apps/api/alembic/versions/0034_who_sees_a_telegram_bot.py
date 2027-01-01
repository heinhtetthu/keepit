"""Who added a Telegram bot, and who it is shared with

telegram_bots.created_by stays empty for bots that exist already. telegram_bot_users is a
company table, so it gets the workspace RLS policies.

Revision ID: 0034
Revises: 0033
Create Date: 2027-01-01 15:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

from app.db.rls import grant_statements, tenant_disable_statements, tenant_statements


revision: str = '0034'
down_revision: Union[str, None] = '0033'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('telegram_bots', sa.Column('created_by', sa.Integer(), nullable=True))
    op.create_foreign_key('fk_telegram_bots_created_by', 'telegram_bots', 'users', ['created_by'], ['id'], ondelete='SET NULL')
    op.create_index(op.f('ix_telegram_bots_created_by'), 'telegram_bots', ['created_by'], unique=False)
    op.create_table('telegram_bot_users',
    sa.Column('bot_id', sa.Integer(), nullable=False),
    sa.Column('user_id', sa.Integer(), nullable=False),
    sa.Column('workspace_id', sa.Integer(), server_default=sa.text("(nullif(current_setting('app.workspace_id', true), ''))::integer"), nullable=False),
    sa.ForeignKeyConstraint(['bot_id'], ['telegram_bots.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['workspace_id'], ['workspaces.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('bot_id', 'user_id')
    )
    op.create_index(op.f('ix_telegram_bot_users_user_id'), 'telegram_bot_users', ['user_id'], unique=False)
    op.create_index(op.f('ix_telegram_bot_users_workspace_id'), 'telegram_bot_users', ['workspace_id'], unique=False)
    for sql in tenant_statements(("telegram_bot_users",)) + grant_statements():
        op.execute(sql)


def downgrade() -> None:
    for sql in tenant_disable_statements(("telegram_bot_users",)):
        op.execute(sql)
    op.drop_table('telegram_bot_users')
    op.drop_index(op.f('ix_telegram_bots_created_by'), table_name='telegram_bots')
    op.drop_constraint('fk_telegram_bots_created_by', 'telegram_bots', type_='foreignkey')
    op.drop_column('telegram_bots', 'created_by')
