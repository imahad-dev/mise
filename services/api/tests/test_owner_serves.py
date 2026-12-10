"""Owners set how many a dish or a size serves; other venues' staff get 404 (voice waiter spec)."""

import uuid
from decimal import Decimal

import pytest_asyncio
from sqlalchemy import select
from tests.helpers import as_member

from src.models.menu import MenuItem, MenuItemOption
from src.models.restaurant import Restaurant


def _venue() -> Restaurant:
    return Restaurant(
        name="Serves Venue",
        slug=f"srv-{uuid.uuid4().hex[:8]}",
        currency="PKR",
        timezone="Asia/Karachi",
        languages=["en"],
        default_language="en",
    )


def _dish(restaurant_id) -> MenuItem:
    return MenuItem(
        restaurant_id=restaurant_id,
        category="mains",
        price=Decimal("900.00"),
        unit_cost=Decimal("300.00"),
        ingredients=[],
        allergens=[],
        allergen_verified=True,
        dietary_verified=True,
        sort_order=1,
    )


def _size(item_id, label, price, position) -> MenuItemOption:
    return MenuItemOption(
        menu_item_id=item_id,
        label=label,
        price=Decimal(price),
        unit_cost=Decimal("300"),
        sort_order=position,
    )


@pytest_asyncio.fixture
async def venue(client, db_session):
    r = _venue()
    db_session.add(r)
    await db_session.flush()
    plain, sized = _dish(r.id), _dish(r.id)
    db_session.add_all([plain, sized])
    await db_session.flush()
    half, full = _size(sized.id, "Half", "900", 0), _size(sized.id, "Full", "1700", 1)
    db_session.add_all([half, full])
    await db_session.flush()
    await as_member(client, db_session, r.id, "owner")
    return r, plain, sized, half, full


def _url(r, item):
    return f"/api/restaurants/{r.slug}/menu-items/{item.id}"


async def test_owner_sets_and_clears_dish_serves(client, venue):
    r, plain, *_ = venue
    resp = await client.patch(_url(r, plain), json={"serves_min": 3, "serves_max": 4})
    assert resp.status_code == 200, resp.text
    assert (resp.json()["serves_min"], resp.json()["serves_max"]) == (3, 4)
    resp = await client.patch(_url(r, plain), json={"serves_min": None, "serves_max": None})
    assert (resp.json()["serves_min"], resp.json()["serves_max"]) == (None, None)


async def test_other_fields_leave_serves_alone(client, venue):
    r, plain, *_ = venue
    await client.patch(_url(r, plain), json={"serves_min": 2})
    resp = await client.patch(_url(r, plain), json={"available": False})
    assert resp.json()["serves_min"] == 2


async def test_owner_sets_size_serves_and_sees_sizes(client, venue):
    r, _, sized, half, full = venue
    body = {
        "sizes": [
            {"id": str(half.id), "serves_min": 1, "serves_max": 2},
            {"id": str(full.id), "serves_min": 3, "serves_max": 4},
        ]
    }
    resp = await client.patch(_url(r, sized), json=body)
    assert resp.status_code == 200, resp.text
    got = [(s["label"], s["serves_min"], s["serves_max"]) for s in resp.json()["sizes"]]
    assert got == [("Half", 1, 2), ("Full", 3, 4)]
    listed = (await client.get(f"/api/restaurants/{r.slug}/menu-items")).json()
    assert any(i["sizes"] for i in listed)


async def test_bad_figures_are_422(client, venue):
    r, plain, sized, half, _ = venue
    for body in ({"serves_min": 4, "serves_max": 3}, {"serves_max": 3}, {"serves_min": 0}):
        assert (await client.patch(_url(r, plain), json=body)).status_code == 422, body
    bad = {"sizes": [{"id": str(half.id), "serves_min": 5, "serves_max": 2}]}
    assert (await client.patch(_url(r, sized), json=bad)).status_code == 422


async def test_size_of_another_dish_is_404(client, venue):
    r, plain, _, half, _ = venue
    body = {"sizes": [{"id": str(half.id), "serves_min": 1}]}
    assert (await client.patch(_url(r, plain), json=body)).status_code == 404


async def test_non_member_gets_404(client, db_session, venue):
    r, plain, *_ = venue
    other = _venue()
    db_session.add(other)
    await db_session.flush()
    await as_member(client, db_session, other.id, "owner")  # now signed in as the other owner
    resp = await client.patch(_url(r, plain), json={"serves_min": 2})
    assert resp.status_code == 404
    got = await db_session.scalar(select(MenuItem.serves_min).where(MenuItem.id == plain.id))
    assert got is None
