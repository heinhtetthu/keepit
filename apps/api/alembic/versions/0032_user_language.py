"""the language each person uses Keepit in

Like the theme, it belongs to the person and is copied to their other workspaces. Everyone starts in English, as before.

Revision ID: 0032
Revises: 0031
Create Date: 2026-12-31 21:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0032'
down_revision: Union[str, None] = '0031'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('users', sa.Column('language', sa.String(length=10), server_default='en', nullable=False))


def downgrade() -> None:
    op.drop_column('users', 'language')
