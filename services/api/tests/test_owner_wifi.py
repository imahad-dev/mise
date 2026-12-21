"""Owners set the venue Wi-Fi in settings; staff never read it (waiter extras spec)."""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession
from tests.helpers import as_member
from tests.test_payment_details import _venue


async def test_owner_sets_reads_and_clears_wifi(client: AsyncClient, db_session: AsyncSession):
    r = await _venue(db_session)
    await as_member(client, db_session, r.id, "owner")
    url = f"/api/restaurants/{r.slug}/settings"
    resp = await client.patch(url, json={"wifi_name": " Cafe-Guest ", "wifi_password": "naan2026"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["wifi_name"] == "Cafe-Guest"
    assert resp.json()["wifi_password"] == "naan2026"
    assert (await client.get(url)).json()["wifi_name"] == "Cafe-Guest"

    # Omitted keeps; blank or null clears.
    resp = await client.patch(url, json={"pickup_prefix": "P"})
    assert resp.json()["wifi_password"] == "naan2026"
    resp = await client.patch(url, json={"wifi_name": None, "wifi_password": "  "})
    assert resp.json()["wifi_name"] is None
    assert resp.json()["wifi_password"] is None


@pytest.mark.parametrize(
    "body", [{"wifi_name": "x" * 65}, {"wifi_password": "p" * 129}, {"wifi_name": 5}]
)
async def test_wifi_too_long_is_refused(client: AsyncClient, db_session: AsyncSession, body):
    r = await _venue(db_session)
    await as_member(client, db_session, r.id, "owner")
    resp = await client.patch(f"/api/restaurants/{r.slug}/settings", json=body)
    assert resp.status_code == 422


async def test_staff_cannot_read_wifi(client: AsyncClient, db_session: AsyncSession):
    r = await _venue(db_session)
    await as_member(client, db_session, r.id, "staff")
    resp = await client.get(f"/api/restaurants/{r.slug}/settings")
    assert resp.status_code == 403


async def test_wifi_is_404_for_non_members(client: AsyncClient, db_session: AsyncSession):
    r = await _venue(db_session)
    other = await _venue(db_session)
    await as_member(client, db_session, other.id, "owner")
    resp = await client.patch(f"/api/restaurants/{r.slug}/settings", json={"wifi_name": "x"})
    assert resp.status_code == 404
