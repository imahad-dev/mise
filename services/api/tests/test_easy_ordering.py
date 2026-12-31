"""Fewer steps for guests: no allergy tick without an allergy, the full cost before ordering,
and the way back to an order that is still to pay."""

import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from sqlalchemy import select
from tests.helpers import as_member, open_table
from tests.test_table_ordering import act, post_order, tv  # noqa: F401 - fixture

from src.auth import GUEST_COOKIE_NAME, sign_value
from src.models.audit import AuditLog
from src.models.order import Order, OrderItem


def as_guest(client, session):
    client.cookies.set(GUEST_COOKIE_NAME, sign_value(str(session.id)))


async def test_a_guest_without_allergies_orders_an_unchecked_dish_without_a_tick(
    client,
    db_session,
    tv,  # noqa: F811
):
    await open_table(db_session, tv.t1.id)
    tv.naan.allergen_verified = False
    await db_session.flush()
    resp = await post_order(client, tv.s1, tv.naan)
    assert resp.status_code == 201, resp.text
    # The kitchen still sees that nobody checked the dish; nobody accepted a risk.
    assert resp.json()["allergen_conflict_acknowledged"] is False
    line = await db_session.get(OrderItem, uuid.UUID(resp.json()["items"][0]["id"]))
    assert line.allergen_status == "unverified"
    log = select(AuditLog).where(
        AuditLog.restaurant_id == tv.r.id,
        AuditLog.event_type == "allergen_conflict_acknowledged",
    )
    assert (await db_session.execute(log)).first() is None


@pytest.mark.parametrize("dish_allergens", [["peanuts"], []])
async def test_a_guest_with_an_allergy_is_still_asked(client, db_session, tv, dish_allergens):  # noqa: F811
    await open_table(db_session, tv.t1.id)
    tv.s1.allergens_to_avoid = ["peanuts"]
    tv.naan.allergens, tv.naan.allergen_verified = dish_allergens, False
    await db_session.flush()
    resp = await post_order(client, tv.s1, tv.naan)
    assert resp.status_code == 409
    assert resp.json()["detail"]["error"] == "allergen_ack_required"


async def test_an_allergy_told_after_scanning_counts_from_then_on(client, db_session, tv):  # noqa: F811
    await open_table(db_session, tv.t1.id)
    tv.naan.allergens = ["peanuts"]
    await db_session.flush()
    as_guest(client, tv.s1)
    told = await client.patch("/api/guest/session", json={"allergens_to_avoid": ["peanuts"]})
    assert told.status_code == 200, told.text
    assert (await post_order(client, tv.s1, tv.naan)).status_code == 409


async def test_the_cart_shows_what_each_way_of_paying_costs(client, db_session, tv):  # noqa: F811
    as_guest(client, tv.s1)
    resp = await client.get("/api/guest/cart-total", params={"subtotal": "1000.00"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    by_method = {m["method"]: m for m in body["methods"]}
    for m in by_method.values():
        assert Decimal(m["total"]) == Decimal("1000") + Decimal(m["tax_amount"])
        assert m["tax_included"] is False
    # Punjab: cash carries a higher rate than a digital payment.
    assert Decimal(by_method["cash"]["total"]) > Decimal(by_method["raast"]["total"])
    assert Decimal(body["service_charge_amount"]) == 0


async def test_the_cart_total_is_the_bill_total(client, db_session, tv):  # noqa: F811
    """The same rules as the bill: VAT in the price, optional service at a table only."""
    tv.r.tax_jurisdiction, tv.r.currency = "GB", "GBP"
    tv.r.service_charge_rate = Decimal("0.1000")
    await open_table(db_session, tv.t1.id)
    await db_session.flush()
    as_guest(client, tv.s1)
    cart = (await client.get("/api/guest/cart-total", params={"subtotal": "60.00"})).json()
    assert (cart["service_charge_amount"], cart["methods"][0]["total"]) == ("6.00", "60.00")
    order_id = (await post_order(client, tv.s1, tv.naan)).json()["id"]
    await as_member(client, db_session, tv.r.id, "staff")
    assert (await act(client, tv, "approve", [order_id])).status_code == 200
    as_guest(client, tv.s1)
    bill = (await client.get("/api/guest/bill")).json()
    for key in ("methods", "service_charge_rate", "service_charge_amount"):
        assert bill[key] == cart[key]

    tv.t1.kind = "counter"
    await db_session.flush()
    cart = (await client.get("/api/guest/cart-total", params={"subtotal": "60.00"})).json()
    assert Decimal(cart["service_charge_amount"]) == 0


@pytest.mark.parametrize("subtotal", ["-1", "NaN", "1.234", "100000000", "x", None])
async def test_a_bad_cart_total_is_422(client, tv, subtotal):  # noqa: F811
    as_guest(client, tv.s1)
    params = {} if subtotal is None else {"subtotal": subtotal}
    assert (await client.get("/api/guest/cart-total", params=params)).status_code == 422


async def test_cart_total_needs_a_session(client):
    resp = await client.get("/api/guest/cart-total", params={"subtotal": "1"})
    assert resp.status_code == 401


async def test_the_session_names_the_phones_latest_order_and_whether_it_is_to_pay(
    client,
    db_session,
    tv,  # noqa: F811
):
    await open_table(db_session, tv.t1.id)

    async def latest():
        as_guest(client, tv.s1)
        body = (await client.get("/api/guest/session")).json()
        return body["latest_order_id"], body["latest_order_to_pay"]

    assert await latest() == (None, False)
    first = (await post_order(client, tv.s1, tv.naan)).json()["id"]
    assert await latest() == (first, False)  # waiting for the waiter: on no bill yet
    await as_member(client, db_session, tv.r.id, "staff")
    assert (await act(client, tv, "approve", [first])).status_code == 200
    assert await latest() == (first, True)
    # One transaction has one clock time, so the first order is moved back by hand.
    order = await db_session.get(Order, uuid.UUID(first))
    order.placed_at -= timedelta(minutes=1)
    await db_session.flush()
    second = (await post_order(client, tv.s1, tv.naan)).json()["id"]
    assert await latest() == (second, True)


async def test_a_declined_order_is_not_offered_again(client, db_session, tv):  # noqa: F811
    await open_table(db_session, tv.t1.id)
    first = (await post_order(client, tv.s1, tv.naan)).json()["id"]
    await as_member(client, db_session, tv.r.id, "staff")
    assert (await act(client, tv, "decline", [first])).status_code == 200
    as_guest(client, tv.s1)
    assert (await client.get("/api/guest/session")).json()["latest_order_id"] is None
