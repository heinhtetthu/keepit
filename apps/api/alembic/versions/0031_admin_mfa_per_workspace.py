"""whether a workspace's admins must use an authenticator

Keepit staff can switch the server's REQUIRE_ADMIN_MFA rule off for one workspace. Every workspace starts with it on, as before.

Revision ID: 0031
Revises: 0030
Create Date: 2026-12-31 20:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0031'
down_revision: Union[str, None] = '0030'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('workspaces', sa.Column('admin_mfa_required', sa.Boolean(), server_default='true', nullable=False))


def downgrade() -> None:
    op.drop_column('workspaces', 'admin_mfa_required')
