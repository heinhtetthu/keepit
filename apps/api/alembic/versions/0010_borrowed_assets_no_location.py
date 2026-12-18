"""borrowed assets have no location either (they are with the borrower)

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-18 09:00:00

"""
from typing import Sequence, Union

from alembic import op


revision: str = '0010'
down_revision: Union[str, None] = '0009'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("UPDATE assets SET location = NULL WHERE assignment_status = 'Borrowed' AND location IS NOT NULL")


def downgrade() -> None:
    pass  # cleared locations are not recoverable from the schema
