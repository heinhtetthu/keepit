"""dropdowns use managed lists only: copy values already in use into the lists

Dropdowns no longer offer built-in suggestions, so every value that existing
assets, repairs and maintenance already use is added to its list (Settings >
Lists and Spec values) once. Nothing is removed; names that differ only in
case are not duplicated. Repair vendors get the "repair shop" tag.

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-18 18:00:00

"""
from typing import Sequence, Union

from alembic import op


revision: str = '0012'
down_revision: Union[str, None] = '0011'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# (kind, SELECT producing a "name" column, meta for new items)
SOURCES = [
    ("asset_type", "SELECT asset_type AS name FROM assets", "{}"),
    ("brand", "SELECT brand AS name FROM assets", "{}"),
    ("location", "SELECT location AS name FROM assets", "{}"),
    ("vendor", "SELECT supplier AS name FROM assets", "{}"),
    ("vendor", "SELECT vendor AS name FROM asset_repairs", '{"roles": ["repair_shop"]}'),
    ("spec:os", "SELECT operating_system AS name FROM asset_maintenance", "{}"),
]


def _insert(kind_sql: str, source: str, meta: str) -> None:
    op.execute(f"""
        INSERT INTO reference_items (kind, name, sort_order, meta)
        SELECT v.kind, v.name,
               COALESCE((SELECT max(sort_order) FROM reference_items r WHERE r.kind = v.kind), -1)
                 + row_number() OVER (PARTITION BY v.kind ORDER BY lower(v.name)),
               '{meta}'::jsonb
        FROM (
            SELECT DISTINCT ON (kind, lower(name)) kind, name FROM (
                SELECT {kind_sql} AS kind, left(btrim(src.name), 200) AS name FROM ({source}) src
            ) x
            WHERE name IS NOT NULL AND name <> ''
            ORDER BY kind, lower(name), name
        ) v
        WHERE NOT EXISTS (SELECT 1 FROM reference_items r WHERE r.kind = v.kind AND lower(r.name) = lower(v.name))
    """)


def upgrade() -> None:
    for kind, source, meta in SOURCES:
        _insert(f"'{kind}'", source, meta)
    # Every spec value on assets, for spec keys that can be a list (spec:<key>).
    _insert("'spec:' || src.key", """SELECT e.key, e.value AS name FROM assets a, jsonb_each_text(a.specs) e
                                     WHERE e.key ~ '^[A-Za-z][A-Za-z0-9_]{0,24}$'""", "{}")
    # Vendors already used for repairs are repair shops.
    op.execute("""
        UPDATE reference_items r SET meta = jsonb_set(r.meta, '{roles}', '["repair_shop"]'::jsonb)
        WHERE r.kind = 'vendor' AND NOT (r.meta ? 'roles')
          AND EXISTS (SELECT 1 FROM asset_repairs ar WHERE lower(btrim(ar.vendor)) = lower(r.name))
    """)


def downgrade() -> None:
    # Data-only: the added list values are kept (they may have been edited since).
    pass
