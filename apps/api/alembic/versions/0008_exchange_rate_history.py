"""daily exchange rate history

Revision ID: 0008
Revises: 0007
Create Date: 2026-11-29 23:30:00

"""
import json
from datetime import date, datetime
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

from app.db.rls import grant_statements


revision: str = '0008'
down_revision: Union[str, None] = '0007'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('exchange_rates',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('currency', sa.String(length=10), nullable=False),
    sa.Column('base_currency', sa.String(length=10), nullable=False),
    sa.Column('rate', sa.Numeric(precision=20, scale=6), nullable=False),
    sa.Column('rate_date', sa.Date(), nullable=False),
    sa.Column('note', sa.Text(), nullable=True),
    sa.Column('created_by', sa.Integer(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['created_by'], ['users.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('currency', 'base_currency', 'rate_date', name='uq_exchange_rate_day')
    )
    op.create_index(op.f('ix_exchange_rates_currency'), 'exchange_rates', ['currency'], unique=False)
    op.create_index(op.f('ix_exchange_rates_rate_date'), 'exchange_rates', ['rate_date'], unique=False)

    # Carry the single saved rate per currency over as its first history entry.
    conn = op.get_bind()
    settings = dict(conn.execute(sa.text(
        "SELECT key, value FROM system_settings WHERE key IN ('default_currency', 'exchange_rates', 'exchange_rates_updated')")).all())
    base = (settings.get('default_currency') or 'USD').upper()
    try:
        rates = json.loads(settings.get('exchange_rates') or '{}')
        stamps = json.loads(settings.get('exchange_rates_updated') or '{}')
    except ValueError:
        rates, stamps = {}, {}
    for code, rate in rates.items():
        try:
            day = datetime.fromisoformat(stamps[code]).date()
        except (KeyError, TypeError, ValueError):
            day = date.today()
        if code.upper() != base and float(rate) > 0:
            conn.execute(sa.text("INSERT INTO exchange_rates (currency, base_currency, rate, rate_date) VALUES (:c, :b, :r, :d) "
                                 "ON CONFLICT DO NOTHING"), {"c": code.upper(), "b": base, "r": rate, "d": day})
    for sql in grant_statements():
        op.execute(sql)


def downgrade() -> None:
    op.drop_index(op.f('ix_exchange_rates_rate_date'), table_name='exchange_rates')
    op.drop_index(op.f('ix_exchange_rates_currency'), table_name='exchange_rates')
    op.drop_table('exchange_rates')
