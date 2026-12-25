"""GET /today: today's paid bills against a usual day of the same weekday."""

import uuid
from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel


class PaidBill(BaseModel):
    id: uuid.UUID
    # The table, or the pickup number of a counter order.
    label: str | None
    amount: Decimal
    settled_at: datetime


class UsualDay(BaseModel):
    days: int  # how many past days were averaged
    by_now: Decimal
    full_day: Decimal
    hourly: list[Decimal]  # 24 running totals, one at the end of each local hour


class TodayResponse(BaseModel):
    day: date
    weekday: str
    server_time: datetime
    timezone: str
    paid_total: Decimal
    bills: list[PaidBill]
    hourly: list[Decimal]  # running totals up to and including the current local hour
    usual: UsualDay | None
    includes_simulated: bool
    prices_include_tax: bool
