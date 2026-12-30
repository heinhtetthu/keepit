"""how each session was signed in

auth_sessions.method records how the person proved who they are (password, passkey, sso, support),
so a session that only one company vouched for cannot reach the person's other workspaces.
Sessions from before this stay NULL, which counts as unproven until the next sign-in.

Revision ID: 0026
Revises: 0025
Create Date: 2026-12-31 12:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0026'
down_revision: Union[str, None] = '0025'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('auth_sessions', sa.Column('method', sa.String(length=20), nullable=True))


def downgrade() -> None:
    op.drop_column('auth_sessions', 'method')
