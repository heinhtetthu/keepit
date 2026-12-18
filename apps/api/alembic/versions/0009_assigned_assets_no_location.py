"""assigned assets have no location (they are with the holder)

Revision ID: 0009
Revises: 0008
Create Date: 2026-11-30 10:00:00

"""
from typing import Sequence, Union

from alembic import op


revision: str = '0009'
down_revision: Union[str, None] = '0008'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("UPDATE assets SET location = NULL WHERE assignment_status = 'Assigned' AND location IS NOT NULL")


def downgrade() -> None:
    pass  # the cleared locations are not recoverable from the schema
