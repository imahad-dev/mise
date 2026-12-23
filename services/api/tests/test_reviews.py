"""Guest reviews: one per phone per settled bill, private to the owner (reviews spec)."""

import asyncio
import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from tests.helpers import as_member, settle, sign_in
from tests.test_bills import (  # noqa: F401  (reuses the fixtures)
    bill_id_of,
    committed_venue,
    guest,
    place,
    venue,
)
from tests.test_counter import bill_of, cv, seat  # noqa: F401
from tests.test_counter import order as counter_order
from tests.test_pay_forward import pf  # noqa: F401

from src.auth import GUEST_COOKIE_NAME, sign_value
from src.database import async_session_factory
from src.main import app
from src.models.bill import Bill
from src.models.order import OrderItem
from src.models.review import Review, ReviewDish
from src.models.session import GuestSession
from src.services.reviews import save_review


async def a_bill(db, v) -> Bill:
    bill = Bill(restaurant_id=v.r.id, table_id=v.t1.id, bill_no=1, status="open", source="live")
    db.add(bill)
    await db.flush()
    return bill


@pytest.mark.parametrize(
    ("bad", "constraint"),
    [
        ({"stars": 0}, "chk_review_stars"),
        ({"stars": 6}, "chk_review_stars"),
        ({"stars": 3, "comment": "x" * 501}, "chk_review_comment"),
    ],
)
async def test_the_database_refuses_a_bad_review(db_session, venue, bad, constraint):  # noqa: F811
    bill = await a_bill(db_session, venue)
    db_session.add(Review(restaurant_id=venue.r.id, bill_id=bill.id, **bad))
    with pytest.raises(IntegrityError, match=constraint):
        await db_session.flush()


async def test_one_review_per_phone_per_bill_and_it_goes_with_the_bill(db_session, venue):  # noqa: F811
    bill = await a_bill(db_session, venue)
    fields = {
        "restaurant_id": venue.r.id,
        "bill_id": bill.id,
        "guest_session_id": venue.session_t1.id,
        "stars": 4,
    }
    first = Review(**fields)
    db_session.add(first)
    await db_session.flush()
    db_session.add(
        ReviewDish(review_id=first.id, menu_item_id=venue.naan.id, name="Naan", liked=True)
    )
    await db_session.flush()
    with pytest.raises(IntegrityError):
        async with db_session.begin_nested():
            db_session.add(Review(**fields))
            await db_session.flush()
    review_id = first.id
    await db_session.execute(delete(Bill).where(Bill.id == bill.id))
    left = select(func.count()).select_from(ReviewDish).where(ReviewDish.review_id == review_id)
    assert await db_session.scalar(left) == 0


NOT_YET = "This order can't be reviewed yet"
ALREADY = "You have already sent a review"


async def pay(client, db, r, order_id) -> None:
    await as_member(client, db, r.id, "staff")
    resp = await settle(client, r.slug, await bill_id_of(db, order_id))
    assert resp.status_code == 200, resp.text


async def review_state(client, session, order_id) -> dict | None:
    guest(client, session)
    resp = await client.get(f"/api/guest/bill?order_id={order_id}")
    assert resp.status_code == 200, resp.text
    return resp.json()["review"]


async def send(client, session, order_id, **body):
    guest(client, session)
    return await client.post(
        f"/api/guest/bill/review?order_id={order_id}", json={"stars": 5, **body}
    )


async def collect(client, r, order_id) -> None:
    """Staff, already signed in, finish a paid counter order and hand it over."""
    base = f"/api/restaurants/{r.slug}"
    assert (await client.post(f"{base}/kitchen/orders/{order_id}/bump")).status_code == 200
    assert (await client.post(f"{base}/orders/{order_id}/collect")).status_code == 200


async def test_review_after_paying(client, db_session, venue):  # noqa: F811
    venue.r.google_review_url = "https://g.page/r/abc/review"
    s = venue.session_t1
    o = await place(client, s, [(venue.karahi, 1, venue.half), (venue.naan, 2)])
    assert await review_state(client, s, o) is None
    early = await send(client, s, o)
    assert (early.status_code, early.json()["detail"]) == (409, NOT_YET)

    await pay(client, db_session, venue.r, o)
    state = await review_state(client, s, o)
    assert (state["sent"], state["google_url"]) == (False, "https://g.page/r/abc/review")
    assert {d["name"] for d in state["dishes"]} == {"Chicken Karahi", "Naan"}

    naan = [{"menu_item_id": str(venue.naan.id), "liked": False}]
    resp = await send(client, s, o, stars=2, comment="  Cold naan  ", dishes=naan)
    assert resp.status_code == 201, resp.text
    assert resp.json()["review"]["sent"] is True
    # A low rating still gets the Google link.
    assert resp.json()["review"]["google_url"] == "https://g.page/r/abc/review"
    assert (await review_state(client, s, o))["sent"] is True

    stored = (await db_session.execute(select(Review))).scalar_one()
    assert (stored.stars, stored.comment, stored.restaurant_id) == (2, "Cold naan", venue.r.id)
    dish = (await db_session.execute(select(ReviewDish))).scalar_one()
    assert (dish.menu_item_id, dish.name, dish.liked) == (venue.naan.id, "Naan", False)

    again = await send(client, s, o)
    assert (again.status_code, again.json()["detail"]) == (409, ALREADY)


async def test_a_phone_rates_only_its_own_dishes_once_each(client, db_session, venue):  # noqa: F811
    s = venue.session_t1
    friend = GuestSession(
        restaurant_id=venue.r.id,
        table_id=venue.t1.id,
        language="en",
        expires_at=datetime.now(UTC) + timedelta(hours=2),
    )
    db_session.add(friend)
    await db_session.flush()
    mine = await place(client, s, [(venue.karahi, 1, venue.half), (venue.karahi, 1, venue.full)])
    await place(client, s, [(venue.karahi, 1, venue.half)])
    dropped = await place(client, s, [(venue.naan, 1)])
    theirs = await place(client, friend, [(venue.naan, 1)])
    await as_member(client, db_session, venue.r.id, "staff")
    void = await client.post(
        f"/api/restaurants/{venue.r.slug}/orders/{dropped}/void", json={"reason": "Wrong table"}
    )
    assert void.status_code == 200, void.text
    await pay(client, db_session, venue.r, mine)

    state = await review_state(client, s, mine)
    assert [d["name"] for d in state["dishes"]] == ["Chicken Karahi"]
    naan = [{"menu_item_id": str(venue.naan.id), "liked": True}]
    assert (await send(client, s, mine, dishes=naan)).status_code == 422
    assert (await send(client, s, theirs)).status_code == 404  # another phone's order
    # Both phones may review the shared bill.
    assert (await send(client, s, mine)).status_code == 201
    assert (await send(client, friend, theirs, dishes=naan)).status_code == 201


@pytest.mark.parametrize(
    "body",
    [
        {"stars": 0},
        {"stars": 6},
        {"stars": None},
        {"comment": "x" * 501},
        {"comment": "a\x00b"},
        {"dishes": "twice"},
    ],
)
async def test_bad_reviews_are_refused(client, db_session, venue, body):  # noqa: F811
    s = venue.session_t1
    o = await place(client, s, [(venue.naan, 1)])
    await pay(client, db_session, venue.r, o)
    if body.get("dishes") == "twice":
        body = {"dishes": [{"menu_item_id": str(venue.naan.id), "liked": True}] * 2}
    assert (await send(client, s, o, **body)).status_code == 422
    assert (await review_state(client, s, o))["sent"] is False


async def test_a_blank_comment_is_stored_as_none(client, db_session, venue):  # noqa: F811
    s = venue.session_t1
    o = await place(client, s, [(venue.naan, 1)])
    await pay(client, db_session, venue.r, o)
    assert (await send(client, s, o, comment="   ")).status_code == 201
    assert (await db_session.execute(select(Review.comment))).scalar_one() is None


async def test_a_dish_without_a_default_name_keeps_the_guests(client, db_session, venue):  # noqa: F811
    s = venue.session_t1
    o = await place(client, s, [(venue.naan, 1)])
    # As order_snapshot stores a dish with no name in the venue's default language.
    line = (await db_session.execute(select(OrderItem).where(OrderItem.order_id == o))).scalar_one()
    line.kitchen_name = ""
    await db_session.flush()
    await pay(client, db_session, venue.r, o)
    naan = [{"menu_item_id": str(venue.naan.id), "liked": True}]
    assert (await send(client, s, o, dishes=naan)).status_code == 201
    assert (await db_session.execute(select(ReviewDish.name))).scalar_one() == "Naan"


async def test_the_guest_and_the_owner_each_read_their_own_dish_name(client, db_session, venue):  # noqa: F811
    s = venue.session_t1
    o = await place(client, s, [(venue.naan, 1)])
    line = (await db_session.execute(select(OrderItem).where(OrderItem.order_id == o))).scalar_one()
    line.item_name = "نان"
    await db_session.flush()
    await pay(client, db_session, venue.r, o)
    assert [d["name"] for d in (await review_state(client, s, o))["dishes"]] == ["نان"]
    naan = [{"menu_item_id": str(venue.naan.id), "liked": True}]
    assert (await send(client, s, o, dishes=naan)).status_code == 201
    assert (await db_session.execute(select(ReviewDish.name))).scalar_one() == "Naan"


async def test_no_session_is_refused(client):
    resp = await client.post(f"/api/guest/bill/review?order_id={uuid.uuid4()}", json={"stars": 5})
    assert resp.status_code == 401


async def test_pay_it_forward_is_not_rated(client, db_session, pf):  # noqa: F811
    o = await place(client, pf.party, [(pf.naan, 1), (pf.chai, 1)])
    await pay(client, db_session, pf.r, o)
    assert [d["name"] for d in (await review_state(client, pf.party, o))["dishes"]] == ["Naan"]


async def test_nothing_to_rate_means_no_review(client, db_session, pf):  # noqa: F811
    o = await place(client, pf.party, [(pf.chai, 1)])
    await pay(client, db_session, pf.r, o)
    assert await review_state(client, pf.party, o) is None
    assert (await send(client, pf.party, o)).status_code == 409


async def test_a_counter_order_is_reviewed_once_collected(client, db_session, cv):  # noqa: F811
    s = await seat(db_session, cv.counter)
    o = (await counter_order(client, cv, s))["id"]
    bill = await bill_of(db_session, o)
    await as_member(client, db_session, cv.r.id, "staff")
    assert (await settle(client, cv.r.slug, bill.id)).status_code == 200
    assert await review_state(client, s, o) is None  # paid, but not eaten yet
    assert (await send(client, s, o)).status_code == 409
    await collect(client, cv.r, o)
    assert (await review_state(client, s, o))["sent"] is False
    assert (await send(client, s, o)).status_code == 201
    undo = await client.post(f"/api/restaurants/{cv.r.slug}/orders/{o}/uncollect")
    assert undo.status_code == 200, undo.text
    assert (await review_state(client, s, o))["sent"] is True


async def test_a_review_leaves_the_next_bill_open(client, db_session, cv):  # noqa: F811
    s = await seat(db_session, cv.counter)
    orders = [(await counter_order(client, cv, s))["id"] for _ in range(2)]
    for o in orders:
        await pay(client, db_session, cv.r, uuid.UUID(o))
        await collect(client, cv.r, o)
    assert (await send(client, s, orders[0])).status_code == 201
    assert (await review_state(client, s, orders[1]))["sent"] is False
    assert (await send(client, s, orders[1])).status_code == 201


async def test_parallel_sends_leave_one_review(committed_venue, monkeypatch):  # noqa: F811
    # Hold all five after the "already sent?" check, so only the database can refuse the rest.
    gate = asyncio.Barrier(5)

    async def together(*args):
        await gate.wait()
        return await save_review(*args)

    monkeypatch.setattr("src.routers.guest.save_review", together)
    _, slug, item_id, session_id, staff = committed_venue
    async with async_session_factory() as s:
        session = await s.get(GuestSession, session_id)
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test",
        cookies={GUEST_COOKIE_NAME: sign_value(str(session_id))},
    ) as c:
        o = await place(c, session, [(SimpleNamespace(id=item_id), 1)])
        async with async_session_factory() as s:
            bill_id = await bill_id_of(s, o)
        sign_in(c, staff)
        assert (await settle(c, slug, bill_id)).status_code == 200
        async with asyncio.timeout(30):
            got = await asyncio.gather(*[send(c, session, o) for _ in range(5)])
    assert sorted(r.status_code for r in got) == [201, 409, 409, 409, 409]
    assert {r.json()["detail"] for r in got if r.status_code == 409} == {ALREADY}
    async with async_session_factory() as s:
        count = select(func.count()).select_from(Review).where(Review.bill_id == bill_id)
        assert await s.scalar(count) == 1
