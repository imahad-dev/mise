"""What a venue has been paid today, and by this time on a usual day of the same weekday.

Money is dated by payment (settled_at) on both sides. Guests pay about an hour after ordering, so
the order-dated figures in analytics.py would make every evening look behind. Amounts are bill
subtotals: menu prices, before any service charge, the same money a table's running total shows.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import TYPE_CHECKING
from zoneinfo import ZoneInfo

from sqlalchemy import and_, or_, select

from src.models.bill import Bill
from src.models.dining_table import DiningTable
from src.schemas.today import PaidBill, TodayResponse, UsualDay
from src.services.counter import pickup_label
from src.services.tax import price_tax_factor

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession

    from src.models.restaurant import Restaurant

WEEKS_BACK = 8
USUAL_DAYS = 4
MIN_USUAL_DAYS = 2
CENTS = Decimal("0.01")


async def today_sales(db: AsyncSession, restaurant: Restaurant, now: datetime) -> TodayResponse:
    zone = ZoneInfo(restaurant.timezone)
    local_now = now.astimezone(zone)
    today = local_now.date()
    days = [today - timedelta(weeks=w) for w in range(WEEKS_BACK + 1)]

    def midnight(d: date) -> datetime:
        return datetime.combine(d, time(0), tzinfo=zone).astimezone(UTC)

    rows = (
        await db.execute(
            select(
                Bill.id,
                Bill.subtotal,
                Bill.settled_at,
                Bill.source,
                Bill.pickup_no,
                DiningTable.label,
            )
            .outerjoin(DiningTable, DiningTable.id == Bill.table_id)
            .where(
                Bill.restaurant_id == restaurant.id,
                Bill.status == "settled",
                # A clock that steps back must not hide a live bill just paid.
                or_(Bill.source == "live", Bill.settled_at <= now),
                or_(
                    *(
                        and_(
                            Bill.settled_at >= midnight(d),
                            Bill.settled_at < midnight(d + timedelta(days=1)),
                        )
                        for d in days
                    )
                ),
            )
            .order_by(Bill.settled_at, Bill.id)
        )
    ).all()

    by_day: dict[date, list] = defaultdict(list)
    for row in rows:
        by_day[row.settled_at.astimezone(zone).date()].append(row)

    def taken(day_rows: list, until: time | None = None) -> Decimal:
        return sum(
            (
                r.subtotal or Decimal(0)
                for r in day_rows
                if until is None or r.settled_at.astimezone(zone).time() <= until
            ),
            Decimal(0),
        ).quantize(CENTS)

    def by_hour(day_rows: list, hours: int) -> list[Decimal]:
        return [taken(day_rows, time(h, 59, 59, 999999)) for h in range(hours)]

    mine = by_day.get(today, [])
    # A day without a paid bill was a closed day, not a zero.
    past = [by_day[d] for d in days[1:] if by_day.get(d)][:USUAL_DAYS]
    usual = None
    if len(past) >= MIN_USUAL_DAYS:
        n = len(past)
        hourly = [by_hour(p, 24) for p in past]
        usual = UsualDay(
            days=n,
            by_now=(sum(taken(p, local_now.time()) for p in past) / n).quantize(CENTS),
            full_day=(sum(taken(p) for p in past) / n).quantize(CENTS),
            hourly=[(sum(hour) / n).quantize(CENTS) for hour in zip(*hourly, strict=True)],
        )

    return TodayResponse(
        day=today,
        weekday=today.strftime("%A"),
        server_time=now,
        timezone=restaurant.timezone,
        paid_total=taken(mine),
        bills=[
            PaidBill(
                id=r.id,
                label=pickup_label(restaurant.pickup_prefix, r.pickup_no)
                if r.pickup_no
                else r.label,
                amount=(r.subtotal or Decimal(0)).quantize(CENTS),
                settled_at=r.settled_at,
            )
            for r in mine
        ],
        hourly=by_hour(mine, local_now.hour + 1),
        usual=usual,
        includes_simulated=any(
            r.source == "simulated"
            for r in [*mine, *(r for p in (past if usual else []) for r in p)]
        ),
        prices_include_tax=price_tax_factor(restaurant.tax_jurisdiction, today) != 1,
    )
