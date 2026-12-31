"""layered locations and regions, and why an asset was written off

reference_items.parent_id puts a location or region inside another one. Assets and employees keep the
whole path ("Head Office > IT Cabinet"), so existing values stay as they are. Written-off assets get a
reason, a date and a note; every workspace starts with a list of reasons.

Revision ID: 0030
Revises: 0029
Create Date: 2026-12-31 23:30:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0030'
down_revision: Union[str, None] = '0029'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

REASONS = ("Broken", "Lost", "Stolen", "Given away", "Traded in", "Sold", "Recycled", "Too old")


def upgrade() -> None:
    op.add_column('reference_items', sa.Column('parent_id', sa.Integer(), nullable=True))
    op.create_foreign_key('reference_items_parent_id_fkey', 'reference_items', 'reference_items', ['parent_id'], ['id'], ondelete='CASCADE')
    op.create_index(op.f('ix_reference_items_parent_id'), 'reference_items', ['parent_id'], unique=False)
    op.drop_constraint('uq_reference_kind_name', 'reference_items', type_='unique')
    op.create_index('uq_reference_kind_name', 'reference_items', ['workspace_id', 'kind', sa.text('coalesce(parent_id, 0)'), 'name'], unique=True)
    op.alter_column('assets', 'location', type_=sa.String(500), existing_type=sa.String(200), existing_nullable=True)
    op.add_column('assets', sa.Column('write_off_reason', sa.String(200), nullable=True))
    op.add_column('assets', sa.Column('write_off_note', sa.Text(), nullable=True))
    op.add_column('assets', sa.Column('written_off_on', sa.Date(), nullable=True))
    values = ", ".join(f"('{name}', {i})" for i, name in enumerate(REASONS))
    op.execute("INSERT INTO reference_items (workspace_id, kind, name, sort_order, meta) "
               f"SELECT w.id, 'write_off_reason', v.name, v.n, '{{}}'::jsonb FROM workspaces w CROSS JOIN (VALUES {values}) AS v(name, n)")


def downgrade() -> None:
    """Layers become plain names again: an inner value keeps its path as its name."""
    op.drop_column('assets', 'written_off_on')
    op.drop_column('assets', 'write_off_note')
    op.drop_column('assets', 'write_off_reason')
    op.execute("UPDATE assets SET location = left(location, 200) WHERE length(location) > 200")
    op.alter_column('assets', 'location', type_=sa.String(200), existing_type=sa.String(500), existing_nullable=True)
    op.execute("DELETE FROM reference_items WHERE kind = 'write_off_reason'")
    op.drop_index('uq_reference_kind_name', table_name='reference_items')
    op.execute("""
        WITH RECURSIVE tree AS (
            SELECT id, name::text AS path FROM reference_items WHERE parent_id IS NULL
            UNION ALL SELECT r.id, t.path || ' > ' || r.name FROM reference_items r JOIN tree t ON r.parent_id = t.id)
        UPDATE reference_items r SET name = left(t.path, 200) FROM tree t WHERE t.id = r.id AND r.parent_id IS NOT NULL""")
    op.create_unique_constraint('uq_reference_kind_name', 'reference_items', ['workspace_id', 'kind', 'name'])
    op.drop_index(op.f('ix_reference_items_parent_id'), table_name='reference_items')
    op.drop_constraint('reference_items_parent_id_fkey', 'reference_items', type_='foreignkey')
    op.drop_column('reference_items', 'parent_id')
