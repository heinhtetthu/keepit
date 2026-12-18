"""workspaces: every company-owned row belongs to one workspace

Keepit becomes multi-company. A new ``workspaces`` table holds one row per
customer company; the data that exists today becomes workspace 1, "Demo".
Every company-owned table gets ``workspace_id`` (defaulting to the session's
workspace), names that had to be unique are now unique per workspace, and
row-level security policies keep workspaces apart (app/db/rls.py). Worker
heartbeats (worker_schedule_*, worker_dispatch_*, worker_reports_*) stay
platform-wide (workspace_id NULL). Adds users.is_platform_admin.

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-18 21:00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

from app.db.rls import grant_statements, tenant_disable_statements, tenant_statements

revision: str = '0013'
down_revision: Union[str, None] = '0012'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

CURRENT = sa.text("(nullif(current_setting('app.workspace_id', true), ''))::integer")

# Frozen copy of app.db.rls.TENANT_TABLES as of this revision.
TABLES = (
    "users", "user_record_type_access", "record_types", "record_fields", "record_field_options",
    "records", "record_values", "record_renewals", "record_assignments", "employees",
    "business_units", "departments", "exchange_rates", "reference_items",
    "assets", "asset_assignments", "asset_repairs", "asset_maintenance", "asset_borrows",
    "asset_type_templates", "asset_serial_settings", "documents", "document_links",
    "reminder_rules", "reminder_logs", "reminder_deliveries", "telegram_bots", "notification_recipients",
    "user_notifications", "saved_views", "report_jobs", "system_settings", "audit_logs", "roles",
)
OPTIONAL = {"system_settings", "audit_logs", "roles"}


def upgrade() -> None:
    op.create_table(
        'workspaces',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('slug', sa.String(length=63), nullable=False),
        sa.Column('plan', sa.String(length=20), server_default='free', nullable=False),
        sa.Column('plan_expires_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('status', sa.String(length=20), server_default='active', nullable=False),
        sa.Column('is_demo', sa.Boolean(), server_default='false', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_workspaces_slug'), 'workspaces', ['slug'], unique=True)
    # The existing company becomes the demo workspace, with every feature on.
    op.execute("INSERT INTO workspaces (id, name, slug, plan, is_demo) VALUES (1, 'Demo', 'demo', 'pro', true)")
    op.execute("SELECT setval(pg_get_serial_sequence('workspaces', 'id'), 1)")

    for t in TABLES:
        op.add_column(t, sa.Column('workspace_id', sa.Integer(), nullable=True))
        if t == "system_settings":
            # Only the worker heartbeats (app/services/operations.py) are platform-wide.
            op.execute("UPDATE system_settings SET workspace_id = 1 WHERE key !~ '^worker_(schedule|dispatch|reports)_'")
        elif t == "roles":
            op.execute("UPDATE roles SET workspace_id = 1 WHERE NOT is_system")  # custom roles; system roles stay shared
        else:
            op.execute(f"UPDATE {t} SET workspace_id = 1")  # nosec B608 - fixed table names
        op.alter_column(t, 'workspace_id', nullable=t in OPTIONAL, server_default=CURRENT)
        op.create_index(op.f(f'ix_{t}_workspace_id'), t, ['workspace_id'], unique=False)
        op.create_foreign_key(f'{t}_workspace_id_fkey', t, 'workspaces', ['workspace_id'], ['id'], ondelete='CASCADE')

    # Names that were unique company-wide are now unique per workspace.
    for table, name, cols in (
        ("business_units", "uq_business_unit_name", ["name"]),
        ("departments", "uq_department_name", ["name"]),
        ("reference_items", "uq_reference_kind_name", ["kind", "name"]),
        ("exchange_rates", "uq_exchange_rate_day", ["currency", "base_currency", "rate_date"]),
    ):
        op.drop_constraint(name, table, type_='unique')
        op.create_unique_constraint(name, table, ['workspace_id', *cols])
    op.drop_constraint('telegram_bots_name_key', 'telegram_bots', type_='unique')
    op.create_unique_constraint('uq_telegram_bots_name', 'telegram_bots', ['workspace_id', 'name'])
    for table, col, uq in (
        ("record_types", "slug", "uq_record_types_slug"),
        ("notification_recipients", "telegram_chat_id", "uq_notification_recipients_chat"),
        ("system_settings", "key", "uq_system_settings_key"),
        ("roles", "name", "uq_roles_name"),
    ):
        op.drop_index(op.f(f'ix_{table}_{col}'), table_name=table)
        op.create_index(op.f(f'ix_{table}_{col}'), table, [col], unique=False)
        op.create_unique_constraint(uq, table, ['workspace_id', col], postgresql_nulls_not_distinct=table in ("system_settings", "roles"))

    # Keyed by asset type alone before; a surrogate id lets two workspaces share a type name.
    for table, uq in (("asset_type_templates", "uq_asset_type_templates_type"), ("asset_serial_settings", "uq_asset_serial_settings_type")):
        op.drop_constraint(f'{table}_pkey', table, type_='primary')
        op.execute(f"ALTER TABLE {table} ADD COLUMN id SERIAL NOT NULL")  # nosec B608 - fixed table names
        op.create_primary_key(f'{table}_pkey', table, ['id'])
        op.create_unique_constraint(uq, table, ['workspace_id', 'asset_type'])

    op.add_column('users', sa.Column('is_platform_admin', sa.Boolean(), server_default='false', nullable=False))

    for sql in tenant_statements(TABLES) + grant_statements():
        op.execute(sql)


def downgrade() -> None:
    for sql in tenant_disable_statements(TABLES):
        op.execute(sql)
    op.drop_column('users', 'is_platform_admin')
    for table, uq in (("asset_type_templates", "uq_asset_type_templates_type"), ("asset_serial_settings", "uq_asset_serial_settings_type")):
        op.execute(f"DELETE FROM {table} WHERE workspace_id <> 1")  # nosec B608 - fixed table names
        op.drop_constraint(uq, table, type_='unique')
        op.drop_constraint(f'{table}_pkey', table, type_='primary')
        op.drop_column(table, 'id')
        op.create_primary_key(f'{table}_pkey', table, ['asset_type'])
    # Only the demo workspace can go back to the single-company schema.
    op.execute("DELETE FROM workspaces WHERE id <> 1")
    for table, col, uq in (
        ("record_types", "slug", "uq_record_types_slug"),
        ("notification_recipients", "telegram_chat_id", "uq_notification_recipients_chat"),
        ("system_settings", "key", "uq_system_settings_key"),
        ("roles", "name", "uq_roles_name"),
    ):
        op.drop_constraint(uq, table, type_='unique')
        op.drop_index(op.f(f'ix_{table}_{col}'), table_name=table)
        op.create_index(op.f(f'ix_{table}_{col}'), table, [col], unique=True)
    op.drop_constraint('uq_telegram_bots_name', 'telegram_bots', type_='unique')
    op.create_unique_constraint('telegram_bots_name_key', 'telegram_bots', ['name'])
    for table, name, cols in (
        ("business_units", "uq_business_unit_name", ["name"]),
        ("departments", "uq_department_name", ["name"]),
        ("reference_items", "uq_reference_kind_name", ["kind", "name"]),
        ("exchange_rates", "uq_exchange_rate_day", ["currency", "base_currency", "rate_date"]),
    ):
        op.drop_constraint(name, table, type_='unique')
        op.create_unique_constraint(name, table, cols)
    for t in TABLES:
        op.drop_constraint(f'{t}_workspace_id_fkey', t, type_='foreignkey')
        op.drop_index(op.f(f'ix_{t}_workspace_id'), table_name=t)
        op.drop_column(t, 'workspace_id')
    op.drop_index(op.f('ix_workspaces_slug'), table_name='workspaces')
    op.drop_table('workspaces')
