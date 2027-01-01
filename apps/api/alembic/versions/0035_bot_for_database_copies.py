"""The Telegram bot that sends database copies

export_schedules.bot_id is the bot the owner chose. A schedule saved before this
keeps going with a bot its people are already connected to.

Revision ID: 0035
Revises: 0034
Create Date: 2027-01-01 16:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0035'
down_revision: Union[str, None] = '0034'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('export_schedules', sa.Column('bot_id', sa.Integer(), nullable=True))
    op.create_foreign_key('fk_export_schedules_bot_id', 'export_schedules', 'telegram_bots', ['bot_id'], ['id'], ondelete='SET NULL')
    op.execute("""
        UPDATE export_schedules s SET bot_id = (
            SELECT min(b.id) FROM telegram_bots b JOIN notification_recipient_bots rb ON rb.bot_id = b.id
            WHERE b.active AND b.workspace_id = s.workspace_id AND s.recipient_ids @> to_jsonb(rb.recipient_id))
    """)


def downgrade() -> None:
    op.drop_constraint('fk_export_schedules_bot_id', 'export_schedules', type_='foreignkey')
    op.drop_column('export_schedules', 'bot_id')
