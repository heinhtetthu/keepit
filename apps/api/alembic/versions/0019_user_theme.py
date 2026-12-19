"""light/dark per person

Each person keeps one light/dark choice in every workspace they belong to;
light unless they pick dark or "same as device".

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-19 22:00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = '0019'
down_revision: Union[str, None] = '0018'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('users', sa.Column('theme', sa.String(length=10), server_default='light', nullable=False))


def downgrade() -> None:
    op.drop_column('users', 'theme')
