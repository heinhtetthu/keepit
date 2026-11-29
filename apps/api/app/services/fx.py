"""Currency conversion with the daily exchange rate history.

`await converter(db)` returns (base_currency, convert) where
`convert(amount, currency, on)` gives the amount in the default currency using
the latest rate on or before `on` (the oldest rate when none is that old), or
None when the currency has no rate at all.
"""
from bisect import bisect_right
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.exchange_rate import ExchangeRate
from app.models.settings import SystemSetting


async def converter(db: AsyncSession):
    base = ((await db.execute(select(SystemSetting.value).where(SystemSetting.key == "default_currency"))).scalar_one_or_none() or "USD").upper()
    rows = (await db.execute(select(ExchangeRate.currency, ExchangeRate.rate_date, ExchangeRate.rate)
                             .where(ExchangeRate.base_currency == base).order_by(ExchangeRate.currency, ExchangeRate.rate_date))).all()
    series: dict[str, tuple[list[date], list[float]]] = {}
    for code, day, rate in rows:
        days, rates = series.setdefault(code, ([], []))
        days.append(day)
        rates.append(float(rate))

    def convert(amount, currency: str | None, on: date | None) -> float | None:
        if amount is None:
            return 0.0
        code = (currency or base).upper()
        if code == base:
            return float(amount)
        if code not in series:
            return None
        days, rates = series[code]
        i = bisect_right(days, on or date.max) - 1
        return float(amount) * rates[max(i, 0)]

    return base, convert
