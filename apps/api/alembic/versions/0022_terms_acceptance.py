"""terms acceptance: the Terms of Service / Privacy Policy version accepted at sign-up, and when

Stored on the pending sign-up and copied to the workspace when the email is confirmed
(app/core/legal.py). Existing workspaces keep NULL: they signed up before the terms existed.

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-19 18:21:52.044678

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0022'
down_revision: Union[str, None] = '0021'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('signup_requests', sa.Column('terms_version', sa.String(length=20), nullable=True))
    op.add_column('signup_requests', sa.Column('terms_accepted_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('workspaces', sa.Column('terms_version', sa.String(length=20), nullable=True))
    op.add_column('workspaces', sa.Column('terms_accepted_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column('workspaces', 'terms_accepted_at')
    op.drop_column('workspaces', 'terms_version')
    op.drop_column('signup_requests', 'terms_accepted_at')
    op.drop_column('signup_requests', 'terms_version')
