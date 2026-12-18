"""Owners set a dish's spice level; guests and the waiter read it (smart waiter spec)."""

import pytest
from tests.test_owner_serves import _url, venue  # noqa: F401  (reuses the venue fixture)


async def test_owner_sets_and_clears_spice(client, venue):  # noqa: F811
    r, plain, *_ = venue
    resp = await client.patch(_url(r, plain), json={"spice_level": 2})
    assert resp.status_code == 200, resp.text
    assert resp.json()["spice_level"] == 2
    resp = await client.patch(_url(r, plain), json={"spice_level": None})
    assert resp.json()["spice_level"] is None


async def test_spice_untouched_when_not_sent(client, venue):  # noqa: F811
    r, plain, *_ = venue
    await client.patch(_url(r, plain), json={"spice_level": 3})
    resp = await client.patch(_url(r, plain), json={"featured": True})
    assert resp.json()["spice_level"] == 3


@pytest.mark.parametrize("bad", [-1, 4, "hot"])
async def test_spice_outside_0_to_3_is_refused(client, venue, bad):  # noqa: F811
    r, plain, *_ = venue
    resp = await client.patch(_url(r, plain), json={"spice_level": bad})
    assert resp.status_code == 422
