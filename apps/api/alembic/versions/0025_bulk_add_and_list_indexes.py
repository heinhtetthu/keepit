"""bulk add per record type, indexes for lists

record_types.bulk_add switches "Several at once" on per record type. It starts on only for the
types that track holders (track_ownership), which is where it was meant to be used.

Revision ID: 0025
Revises: 0024
Create Date: 2026-12-31 10:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0025'
down_revision: Union[str, None] = '0024'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('record_types', sa.Column('bulk_add', sa.Boolean(), server_default='false', nullable=False))
    op.execute("UPDATE record_types SET bulk_add = true WHERE track_ownership")
    # Default order and lookups of each list, inside one workspace (see _name_workspace in app/db/session.py).
    op.create_index('ix_asset_borrows_ws_date', 'asset_borrows', ['workspace_id', sa.text('borrowed_date DESC NULLS LAST'), sa.text('id DESC')], unique=False)
    op.create_index('ix_asset_maintenance_ws_date', 'asset_maintenance', ['workspace_id', sa.text('maintenance_date DESC NULLS LAST'), sa.text('id DESC')], unique=False)
    op.create_index('ix_asset_repairs_ws_date', 'asset_repairs', ['workspace_id', sa.text('repair_date DESC NULLS LAST'), sa.text('id DESC')], unique=False)
    op.create_index('ix_assets_ws_created', 'assets', ['workspace_id', sa.text('created_at DESC NULLS LAST'), sa.text('id DESC')], unique=False)
    op.create_index('ix_assets_ws_serial', 'assets', ['workspace_id', sa.text('lower(serial_number)')], unique=False)
    op.create_index('ix_assets_ws_trash', 'assets', ['workspace_id', 'deleted_at'], unique=False, postgresql_where=sa.text('deleted_at IS NOT NULL'))
    op.create_index('ix_audit_logs_entity', 'audit_logs', ['entity_type', 'entity_id'], unique=False)
    op.create_index('ix_audit_logs_ws_time', 'audit_logs', ['workspace_id', sa.text('timestamp DESC NULLS LAST'), sa.text('id DESC')], unique=False)
    op.create_index('ix_documents_ws_created', 'documents', ['workspace_id', sa.text('created_at DESC NULLS LAST'), sa.text('id DESC')], unique=False)
    op.create_index('ix_documents_ws_trash', 'documents', ['workspace_id', 'deleted_at'], unique=False, postgresql_where=sa.text('deleted_at IS NOT NULL'))
    op.create_index('ix_employees_ws_name', 'employees', ['workspace_id', 'name'], unique=False)
    op.create_index('ix_record_renewals_ws_created', 'record_renewals', ['workspace_id', 'created_at', 'id'], unique=False)
    op.create_index('ix_records_ws_created', 'records', ['workspace_id', 'created_at'], unique=False)
    op.create_index('ix_records_ws_trash', 'records', ['workspace_id', 'deleted_at'], unique=False, postgresql_where=sa.text('deleted_at IS NOT NULL'))
    op.create_index('ix_reminder_logs_recipient_id', 'reminder_logs', ['recipient_id'], unique=False)
    op.create_index('ix_reminder_logs_ws_date', 'reminder_logs', ['workspace_id', 'scheduled_date'], unique=False)
    op.create_index('ix_tasks_ws_status_due', 'tasks', ['workspace_id', 'status', 'due_date'], unique=False)
    op.create_index('ix_user_notifications_user_created', 'user_notifications', ['user_id', 'created_at', 'id'], unique=False)
    op.create_index('ix_users_lower_email', 'users', [sa.text('lower(email)')], unique=False)


def downgrade() -> None:
    op.drop_index('ix_users_lower_email', table_name='users')
    op.drop_index('ix_user_notifications_user_created', table_name='user_notifications')
    op.drop_index('ix_tasks_ws_status_due', table_name='tasks')
    op.drop_index('ix_reminder_logs_ws_date', table_name='reminder_logs')
    op.drop_index('ix_reminder_logs_recipient_id', table_name='reminder_logs')
    op.drop_index('ix_records_ws_trash', table_name='records', postgresql_where=sa.text('deleted_at IS NOT NULL'))
    op.drop_index('ix_records_ws_created', table_name='records')
    op.drop_index('ix_record_renewals_ws_created', table_name='record_renewals')
    op.drop_index('ix_employees_ws_name', table_name='employees')
    op.drop_index('ix_documents_ws_trash', table_name='documents', postgresql_where=sa.text('deleted_at IS NOT NULL'))
    op.drop_index('ix_documents_ws_created', table_name='documents')
    op.drop_index('ix_audit_logs_ws_time', table_name='audit_logs')
    op.drop_index('ix_audit_logs_entity', table_name='audit_logs')
    op.drop_index('ix_assets_ws_trash', table_name='assets', postgresql_where=sa.text('deleted_at IS NOT NULL'))
    op.drop_index('ix_assets_ws_serial', table_name='assets')
    op.drop_index('ix_assets_ws_created', table_name='assets')
    op.drop_index('ix_asset_repairs_ws_date', table_name='asset_repairs')
    op.drop_index('ix_asset_maintenance_ws_date', table_name='asset_maintenance')
    op.drop_index('ix_asset_borrows_ws_date', table_name='asset_borrows')
    op.drop_column('record_types', 'bulk_add')
