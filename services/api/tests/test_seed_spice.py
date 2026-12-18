"""Every demo dish has a spice level, and seeding stores it (smart waiter spec)."""

import json
from pathlib import Path

import pytest
from scripts.seed import load_seed_data, seed_data
from sqlalchemy import select, update

from src.auth import GUEST_COOKIE_NAME
from src.models.dining_table import DiningTable
from src.models.menu import MenuItem, MenuTranslation
from src.models.restaurant import Restaurant

SEEDS = ["angeethi_house", "tikka_town", "noor_and_zaatar", "kehwa_and_crumb"]


@pytest.mark.parametrize("name", SEEDS)
def test_every_dish_has_a_level(name):
    items = json.loads(Path(f"data/seed/{name}.json").read_text(encoding="utf-8"))["items"]
    assert all(i.get("spice_level") in (0, 1, 2, 3) for i in items), name


async def test_seed_stores_the_level(db_session):
    await seed_data(load_seed_data("data/seed/tikka_town.json"), db_session, rotate_qr=False)
    r = (
        await db_session.execute(select(Restaurant).where(Restaurant.slug == "tikka-town"))
    ).scalar_one()
    levels = (
        (
            await db_session.execute(
                select(MenuItem.spice_level).where(MenuItem.restaurant_id == r.id)
            )
        )
        .scalars()
        .all()
    )
    assert levels and None not in levels


async def test_guest_menu_returns_the_level_or_null(client, db_session):
    await seed_data(load_seed_data("data/seed/tikka_town.json"), db_session, rotate_qr=False)
    r = (
        await db_session.execute(select(Restaurant).where(Restaurant.slug == "tikka-town"))
    ).scalar_one()
    qr = (
        (
            await db_session.execute(
                select(DiningTable.qr_token).where(DiningTable.restaurant_id == r.id)
            )
        )
        .scalars()
        .first()
    )
    by_name = dict(
        (
            await db_session.execute(
                select(MenuTranslation.name, MenuItem.id)
                .join(MenuItem)
                .where(MenuItem.restaurant_id == r.id, MenuTranslation.language == "en")
            )
        ).all()
    )
    # Neither has a Spice choice; Lamb Chops has one, so its level is not shown.
    hot = by_name["Bombay Potatoes"]
    unset = by_name["Pilau Rice"]
    chosen = by_name["Lamb Chops"]
    await db_session.execute(update(MenuItem).where(MenuItem.id == hot).values(spice_level=3))
    await db_session.execute(update(MenuItem).where(MenuItem.id == unset).values(spice_level=None))
    await db_session.commit()
    created = await client.post("/api/guest/sessions", json={"qr_token": qr})
    client.cookies.set(GUEST_COOKIE_NAME, created.cookies[GUEST_COOKIE_NAME])
    by_id = {i["id"]: i for i in (await client.get("/api/guest/menu")).json()["items"]}
    assert by_id[str(hot)]["spice_level"] == 3
    assert by_id[str(unset)]["spice_level"] is None
    assert by_id[str(chosen)]["spice_level"] is None
