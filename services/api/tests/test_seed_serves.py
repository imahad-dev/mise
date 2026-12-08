"""Every orderable dish in the four seeds says how many it serves (voice waiter spec)."""

import copy
import uuid

import pytest
from scripts.seed import load_seed_data, seed_data
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from src.models.menu import MenuItem
from src.models.restaurant import Restaurant
from src.services.simulator import SEED_ITEM_NAMESPACE

SEEDS = {
    "angeethi-house": "data/seed/angeethi_house.json",
    "kehwa-and-crumb": "data/seed/kehwa_and_crumb.json",
    "tikka-town": "data/seed/tikka_town.json",
    "noor-and-zaatar": "data/seed/noor_and_zaatar.json",
}


async def _items(db_session, slug):
    await seed_data(load_seed_data(SEEDS[slug]), db_session, rotate_qr=False)
    r = (await db_session.execute(select(Restaurant).where(Restaurant.slug == slug))).scalar_one()
    return (
        (
            await db_session.execute(
                select(MenuItem)
                .options(selectinload(MenuItem.options), selectinload(MenuItem.translations))
                .where(MenuItem.restaurant_id == r.id)
                .execution_options(populate_existing=True)
            )
        )
        .scalars()
        .all()
    )


@pytest.mark.parametrize("slug", list(SEEDS))
async def test_every_dish_or_every_size_has_a_figure(db_session, slug):
    for item in await _items(db_session, slug):
        if item.options:
            assert all(o.serves_min for o in item.options), item.id
        else:
            assert item.serves_min, item.id


async def test_karahi_sizes(db_session):
    items = await _items(db_session, "angeethi-house")
    karahi = next(i for i in items if any(t.name == "Chicken Karahi" for t in i.translations))
    assert [(o.serves_min, o.serves_max) for o in karahi.options] == [(2, None), (3, 4)]
    assert (karahi.serves_min, karahi.serves_max) == (None, None)


async def test_seed_clears_a_dropped_figure(db_session):
    data = load_seed_data(SEEDS["tikka-town"])
    await seed_data(copy.deepcopy(data), db_session, rotate_qr=False)
    first = data["items"][0]  # lamb_chops: no sizes, so it carries a dish-level figure
    first.pop("serves_min")
    first.pop("serves_max", None)
    await seed_data(data, db_session, rotate_qr=False)
    item_id = uuid.uuid5(SEED_ITEM_NAMESPACE, f"tikka-town:{first['key']}")
    got = (
        await db_session.execute(
            select(MenuItem.serves_min)
            .where(MenuItem.id == item_id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    assert got is None


async def test_guest_menu_shows_serves(client, db_session):
    from datetime import UTC, datetime, timedelta

    from src.auth import GUEST_COOKIE_NAME, sign_value
    from src.models.session import GuestSession

    items = await _items(db_session, "angeethi-house")
    s = GuestSession(
        restaurant_id=items[0].restaurant_id,
        language="en",
        expires_at=datetime.now(UTC) + timedelta(hours=2),
    )
    db_session.add(s)
    await db_session.flush()
    client.cookies.set(GUEST_COOKIE_NAME, sign_value(str(s.id)))
    menu = (await client.get("/api/guest/menu")).json()
    karahi = next(i for i in menu["items"] if i["name"] == "Chicken Karahi")
    assert [(o["serves_min"], o["serves_max"]) for o in karahi["options"]] == [(2, None), (3, 4)]
    raita = next(i for i in menu["items"] if i["name"] == "Raita")
    assert (raita["serves_min"], raita["serves_max"]) == (2, None)
