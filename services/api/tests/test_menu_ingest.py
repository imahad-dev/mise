"""Dishes read from a menu photo stay hidden from guests until the owner checks them."""

import uuid

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import func, select
from tests.helpers import as_member
from tests.test_table_ordering import new_session, open_table, post_order, tv  # noqa: F401

from src.auth import GUEST_COOKIE_NAME, sign_value
from src.inference.client import get_inference_client
from src.main import app
from src.models.audit import AuditLog
from src.models.menu import MenuItem
from src.services.guest_chat import handle_guest_chat

DISH = {
    "name": "Photo Korma",
    "category": "mains",
    "price": 900,
    "allergens": ["Tree nuts", "milk"],
}


class FakeVision:
    """Answers as InferenceClient does: the raw answer when it does not fit the schema."""

    def __init__(self, items: list[dict]) -> None:
        self.items = items

    async def vision(self, messages, *, schema):
        return {"items": self.items}, {}


@pytest_asyncio.fixture
async def ingest(client: AsyncClient, db_session, tv, monkeypatch):  # noqa: F811
    async def no_metrics(*_):
        return None

    monkeypatch.setattr("src.services.menu_ingest.record_metrics", no_metrics)
    await as_member(client, db_session, tv.r.id, "owner")

    async def send(items: list[dict], **over):
        app.dependency_overrides[get_inference_client] = lambda: FakeVision(items)
        body = {"image_url": "https://example.com/menu.jpg", "language": "en", **over}
        return await client.post(f"/api/restaurants/{tv.r.slug}/menu-items/ingest", json=body)

    yield send
    app.dependency_overrides.pop(get_inference_client, None)


async def _count(db, rid) -> int:
    return await db.scalar(
        select(func.count()).select_from(MenuItem).where(MenuItem.restaurant_id == rid)
    )


async def _guest_menu(client: AsyncClient, session) -> str:
    client.cookies.set(GUEST_COOKIE_NAME, sign_value(str(session.id)))
    resp = await client.get("/api/guest/menu")
    assert resp.status_code == 200, resp.text
    return resp.text


async def test_a_photo_dish_reaches_guests_only_after_the_owners_check(
    client,
    db_session,
    tv,  # noqa: F811
    ingest,
):
    resp = await ingest([DISH])
    assert resp.status_code == 201, resp.text
    made = resp.json()["items"][0]
    assert made["held"] is True
    assert made["allergens"] == ["tree_nuts", "milk"]

    await open_table(db_session, tv.t1.id)
    dish = await db_session.get(MenuItem, uuid.UUID(made["id"]))
    assert "Photo Korma" not in await _guest_menu(client, tv.s1)
    refused = await post_order(client, tv.s1, dish, acknowledge_allergen_risk=True)
    assert refused.status_code == 400
    reply = await handle_guest_chat(
        inference=None, db=db_session, session=tv.s1, message="Is the Photo Korma safe with nuts?"
    )
    assert "Photo Korma" not in reply.reply

    checked = await client.post(f"/api/restaurants/{tv.r.slug}/menu-items/{made['id']}/verify")
    assert checked.status_code == 200
    assert checked.json()["held"] is False
    assert "Photo Korma" in await _guest_menu(client, tv.s1)
    ordered = await post_order(client, tv.s1, dish, acknowledge_allergen_risk=True)
    assert ordered.status_code == 201, ordered.text


async def test_the_audit_log_names_who_added_the_dishes(db_session, tv, ingest):  # noqa: F811
    assert (await ingest([DISH])).status_code == 201
    actor = await db_session.scalar(
        select(AuditLog.actor).where(
            AuditLog.restaurant_id == tv.r.id, AuditLog.event_type == "ai_menu_ingest"
        )
    )
    assert actor.startswith("user:")


@pytest.mark.parametrize(
    "bad",
    [
        {"allergens": ["dairy"]},  # would never match a guest who avoids milk
        {"price": -5},
        {"price": "nan"},
        {"price": 1e12},
        {"name": None},
    ],
)
async def test_an_unusable_answer_adds_nothing(db_session, tv, ingest, bad):  # noqa: F811
    before = await _count(db_session, tv.r.id)
    resp = await ingest([DISH, {**DISH, **bad}])
    assert resp.status_code == 503
    assert await _count(db_session, tv.r.id) == before


@pytest.mark.parametrize(
    "over", [{"language": "ar"}, {"image_url": "file:///etc/passwd"}, {"image_url": "menu.jpg"}]
)
async def test_a_language_or_address_the_venue_cannot_use_is_refused(ingest, over):
    assert (await ingest([DISH], **over)).status_code == 422


async def test_owner_cannot_save_an_allergen_guests_cannot_name(client, tv, ingest):  # noqa: F811
    url = f"/api/restaurants/{tv.r.slug}/menu-items/{tv.naan.id}"
    assert (await client.patch(url, json={"allergens": ["dairy"]})).status_code == 422
    assert (await client.patch(url, json={"allergens": ["milk"]})).status_code == 200
