"""Each demo venue is seeded with a made-up Wi-Fi network (waiter extras spec)."""

import pytest
from scripts.seed import load_seed_data, seed_data
from sqlalchemy import select

from src.models.restaurant import Restaurant

VENUES = [
    ("data/seed/angeethi_house.json", "angeethi-house"),
    ("data/seed/tikka_town.json", "tikka-town"),
    ("data/seed/noor_and_zaatar.json", "noor-and-zaatar"),
    ("data/seed/kehwa_and_crumb.json", "kehwa-and-crumb"),
]


@pytest.mark.parametrize("path,slug", VENUES)
async def test_venue_has_wifi(db_session, path, slug):
    await seed_data(load_seed_data(path), db_session, rotate_qr=False)
    r = (await db_session.execute(select(Restaurant).where(Restaurant.slug == slug))).scalar_one()
    assert r.wifi_name and r.wifi_password


async def test_reseed_without_wifi_keeps_the_owners(db_session):
    data = load_seed_data(VENUES[0][0])
    await seed_data(data, db_session, rotate_qr=False)
    r = (
        await db_session.execute(select(Restaurant).where(Restaurant.slug == "angeethi-house"))
    ).scalar_one()
    r.wifi_name = "Owner-Set"
    del data["restaurant"]["wifi"]
    await seed_data(data, db_session, rotate_qr=False)
    assert r.wifi_name == "Owner-Set"
