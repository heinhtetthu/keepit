"""starter record types: renewal date field and default reminders

Workspaces created by sign-up got Subscription, Domain and License types with no
reminder date field, so Renewals stayed empty and no reminder was ever sent.
Point each at its Renewal/Expiry Date field and add the default reminders
(licenses 30/7/1/0 days before, the others 7/3/1/0) where a type has none.

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-19 23:30:00

"""
from typing import Sequence, Union

from alembic import op

revision: str = '0021'
down_revision: Union[str, None] = '0020'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DAYS = {"license": (30, 7, 1, 0), "subscription": (7, 3, 1, 0), "domain": (7, 3, 1, 0)}


def upgrade() -> None:
    op.execute("""
        UPDATE record_types rt SET reminder_field_id = f.id
        FROM record_fields f
        WHERE f.record_type_id = rt.id AND rt.reminder_field_id IS NULL
          AND rt.slug IN ('subscription', 'domain', 'license') AND f.name IN ('Renewal Date', 'Expiry Date')
    """)
    # Only types that had no reminders before this migration (rules added here share the transaction's now()).
    for slug, days in DAYS.items():
        for d in days:
            name = "On the day" if d == 0 else f"{d} days before"
            op.execute(f"""
                INSERT INTO reminder_rules (record_type_id, name, days_before, active, workspace_id)
                SELECT rt.id, '{name}', {d}, true, rt.workspace_id FROM record_types rt
                WHERE rt.slug = '{slug}' AND rt.reminder_field_id IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM reminder_rules r WHERE r.record_type_id = rt.id AND r.days_before = {d})
                  AND NOT EXISTS (SELECT 1 FROM reminder_rules r WHERE r.record_type_id = rt.id AND r.created_at < now() - interval '1 second')
            """)


def downgrade() -> None:
    pass  # data repair; nothing to undo
