"""A dish and a size carry an optional serving size; max is never below min (voice waiter spec)."""

import pytest
from scripts.seed import load_seed_data, seed_data
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from src.models.menu import MenuItem, MenuItemOption
from src.models.restaurant import Restaurant


async def _angeethi(db_session) -> Restaurant:
    await seed_data(load_seed_data("data/seed/angeethi_house.json"), db_session, rotate_qr=False)
    return (
        await db_session.execute(select(Restaurant).where(Restaurant.slug == "angeethi-house"))
    ).scalar_one()


async def _first_item(db_session) -> MenuItem:
    r = await _angeethi(db_session)
    return (
        (
            await db_session.execute(
                select(MenuItem).where(MenuItem.restaurant_id == r.id).order_by(MenuItem.sort_order)
            )
        )
        .scalars()
        .first()
    )


async def _first_option(db_session) -> MenuItemOption:
    r = await _angeethi(db_session)
    return (
        (
            await db_session.execute(
                select(MenuItemOption)
                .join(MenuItem, MenuItem.id == MenuItemOption.menu_item_id)
                .where(MenuItem.restaurant_id == r.id)
            )
        )
        .scalars()
        .first()
    )


async def test_dish_serves_round_trip(db_session):
    item = await _first_item(db_session)
    item.serves_min, item.serves_max = 3, 4
    await db_session.flush()
    row = (
        await db_session.execute(
            select(MenuItem.serves_min, MenuItem.serves_max).where(MenuItem.id == item.id)
        )
    ).one()
    assert tuple(row) == (3, 4)


async def test_size_serves_round_trip(db_session):
    opt = await _first_option(db_session)
    opt.serves_min, opt.serves_max = 2, None
    await db_session.flush()
    row = (
        await db_session.execute(
            select(MenuItemOption.serves_min, MenuItemOption.serves_max).where(
                MenuItemOption.id == opt.id
            )
        )
    ).one()
    assert tuple(row) == (2, None)


@pytest.mark.parametrize(("lo", "hi"), [(3, 2), (None, 2), (0, None)])
async def test_bad_dish_serves_is_refused(db_session, lo, hi):
    item = await _first_item(db_session)
    item.serves_min, item.serves_max = lo, hi
    with pytest.raises(IntegrityError):
        await db_session.flush()


@pytest.mark.parametrize(("lo", "hi"), [(3, 2), (None, 2)])
async def test_bad_size_serves_is_refused(db_session, lo, hi):
    opt = await _first_option(db_session)
    opt.serves_min, opt.serves_max = lo, hi
    with pytest.raises(IntegrityError):
        await db_session.flush()
