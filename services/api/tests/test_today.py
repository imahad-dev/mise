"""Today's payments as bricks, against a usual day of the same weekday (owner redesign spec)."""

import itertools
import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from tests.helpers import as_member
from tests.test_floor_api import fv  # noqa: F401  (reuses the fixture)

from src.models.bill import Bill
from src.services.today import today_sales

KARACHI = ZoneInfo("Asia/Karachi")
THU = date(2026, 12, 24)
NOW = datetime(2026, 12, 24, 21, 20, tzinfo=KARACHI)
numbers = itertools.count(1)


def at(day: date, hh: int, mm: int = 0, zone: ZoneInfo = KARACHI) -> datetime:
    return datetime(day.year, day.month, day.day, hh, mm, tzinfo=zone)


async def paid(db, v, when: datetime, amount: str, **kw) -> Bill:
    bill = Bill(
        **{
            "restaurant_id": v.r.id,
            "table_id": v.t1.id,
            "bill_no": next(numbers),
            "status": "settled",
            "source": "live",
            "payment_method": "cash",
            "subtotal": Decimal(amount),
            "total": Decimal(amount),
            "settled_at": when,
            **kw,
        }
    )
    db.add(bill)
    await db.flush()
    return bill


def thursdays_ago(n: int) -> date:
    return date.fromordinal(THU.toordinal() - 7 * n)


async def test_todays_bricks_are_settled_bills_in_payment_order(db_session, fv):  # noqa: F811
    late = await paid(db_session, fv, at(THU, 20), "300")
    early = await paid(db_session, fv, at(THU, 13), "200")
    await paid(db_session, fv, at(date(2026, 12, 23), 23, 59), "999")  # yesterday
    db_session.add(
        Bill(restaurant_id=fv.r.id, table_id=fv.t2.id, bill_no=next(numbers), source="live")
    )
    await db_session.flush()

    got = await today_sales(db_session, fv.r, NOW)

    assert [b.id for b in got.bills] == [early.id, late.id]
    assert [b.label for b in got.bills] == ["T1", "T1"]
    assert got.paid_total == Decimal("500.00")
    assert (got.day, got.weekday) == (THU, "Thursday")
    assert len(got.hourly) == 22  # hours 0 to 21, the current one included
    assert [got.hourly[h] for h in (12, 13, 19, 20, 21)] == [0, 200, 200, 500, 500]


async def test_a_bill_just_paid_counts_when_the_clock_steps_back(db_session, fv):  # noqa: F811
    just_paid = await paid(db_session, fv, NOW + timedelta(seconds=2), "60")
    # A simulated party can pay after midnight, later than now: that one waits for its time.
    await paid(db_session, fv, NOW + timedelta(seconds=2), "999", source="simulated", bill_no=None)
    got = await today_sales(db_session, fv.r, NOW)
    assert [b.id for b in got.bills] == [just_paid.id]
    assert got.paid_total == Decimal("60.00")


async def test_amounts_leave_out_the_service_charge(db_session, fv):  # noqa: F811
    await paid(
        db_session,
        fv,
        at(THU, 20),
        "100",
        total=Decimal("110"),
        service_charge_rate=Decimal("0.1"),
        service_charge_amount=Decimal("10"),
    )
    assert (await today_sales(db_session, fv.r, NOW)).paid_total == Decimal("100.00")


async def test_counter_bills_carry_their_pickup_number(db_session, fv):  # noqa: F811
    fv.r.pickup_prefix = "K"
    await paid(db_session, fv, at(THU, 20), "60", table_id=None, pickup_no=7, pickup_day=THU)
    assert (await today_sales(db_session, fv.r, NOW)).bills[0].label == "K-007"


async def test_cancelled_bills_never_count(db_session, fv):  # noqa: F811
    db_session.add(
        Bill(
            restaurant_id=fv.r.id,
            table_id=fv.t1.id,
            bill_no=next(numbers),
            source="live",
            status="cancelled",
            subtotal=Decimal("50"),
            cancelled_at=at(THU, 20),
        )
    )
    await db_session.flush()
    got = await today_sales(db_session, fv.r, NOW)
    assert got.bills == [] and got.paid_total == 0


async def test_usual_averages_past_days_by_payment_time(db_session, fv):  # noqa: F811
    await paid(db_session, fv, at(thursdays_ago(1), 20), "100")
    await paid(db_session, fv, at(thursdays_ago(1), 22), "50")
    await paid(db_session, fv, at(thursdays_ago(2), 21, 20), "200")  # exactly now counts
    await paid(db_session, fv, at(date(2026, 12, 18), 20), "999")  # a Friday

    usual = (await today_sales(db_session, fv.r, NOW)).usual

    assert usual is not None and usual.days == 2
    assert usual.by_now == Decimal("150.00")
    assert usual.full_day == Decimal("175.00")
    assert len(usual.hourly) == 24
    assert [usual.hourly[h] for h in (19, 20, 21, 22, 23)] == [0, 50, 150, 175, 175]


async def test_usual_takes_the_last_four_open_days_and_skips_closed_ones(db_session, fv):  # noqa: F811
    # Week 2 was closed.
    for weeks, amount in ((1, "10"), (3, "20"), (4, "30"), (5, "40"), (6, "9999")):
        await paid(db_session, fv, at(thursdays_ago(weeks), 20), amount)
    usual = (await today_sales(db_session, fv.r, NOW)).usual
    assert (usual.days, usual.full_day) == (4, Decimal("25.00"))


@pytest.mark.parametrize("weeks", [(), (1,), (1, 9)])  # nine weeks ago is too old
async def test_too_few_past_days_means_no_usual(db_session, fv, weeks):  # noqa: F811
    for w in weeks:
        await paid(db_session, fv, at(thursdays_ago(w), 20), "10")
    assert (await today_sales(db_session, fv.r, NOW)).usual is None


@pytest.mark.parametrize("tz", ["Asia/Karachi", "Asia/Dubai", "Europe/London"])
async def test_the_day_changes_at_the_venues_midnight(db_session, fv, tz):  # noqa: F811
    fv.r.timezone = tz
    zone = ZoneInfo(tz)
    await paid(db_session, fv, at(date(2026, 12, 23), 23, 59, zone), "1")
    await paid(db_session, fv, at(THU, 0, 0, zone), "2")
    got = await today_sales(db_session, fv.r, at(THU, 0, 20, zone).astimezone(UTC))
    assert got.paid_total == 2 and got.day == THU


async def test_simulated_bills_are_declared(db_session, fv):  # noqa: F811
    await paid(db_session, fv, at(THU, 20), "10")
    assert (await today_sales(db_session, fv.r, NOW)).includes_simulated is False
    for w in (1, 2):
        await paid(db_session, fv, at(thursdays_ago(w), 20), "10", source="simulated", bill_no=None)
    assert (await today_sales(db_session, fv.r, NOW)).includes_simulated is True


async def test_the_route_is_for_owners(client, db_session, fv):  # noqa: F811
    url = f"/api/restaurants/{fv.r.slug}/today"
    await as_member(client, db_session, fv.r.id, "staff")
    assert (await client.get(url)).status_code == 403
    await as_member(client, db_session, fv.r.id, "owner")
    body = (await client.get(url)).json()
    assert body["paid_total"] == "0.00" and body["usual"] is None and body["bills"] == []
    other = f"/api/restaurants/nope-{uuid.uuid4().hex[:6]}/today"
    assert (await client.get(other)).status_code == 404
