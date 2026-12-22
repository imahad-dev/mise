"""The Google review link: only Google review and Maps pages (reviews spec)."""

import pytest
from tests.helpers import as_member
from tests.test_payment_details import _venue

GOOD = [
    "https://g.page/r/CabcDEF123/review",
    "https://maps.app.goo.gl/AbC123",
    "https://search.google.com/local/writereview?placeid=ChIJ123",
    "https://www.google.com/maps/place/Angeethi+House/@31.5,74.3,17z",
    "https://google.com/maps?cid=123",
    "https://maps.google.com/?cid=123",
    "https://maps.google.com/maps/place/x",
    "https://www.google.com/maps/place/Wait...+What/@25.2,55.3,17z",
]
BAD = [
    "http://g.page/r/abc/review",
    "javascript:alert(1)",
    "g.page/r/abc/review",
    "https://g.page",
    "https://google.com.example.com/maps",
    "https://example.com/maps",
    "https://google.com@example.com/maps",
    "https://google.com\\@example.com/maps",
    "https://user@google.com/maps",
    "https://google.com:8443/maps",
    "https://google.com:x/maps",
    "https://www.google.com/url?q=https://example.com",
    "https://www.google.com/mapsearch",
    "https://www.google.com/maps/../url?q=https://example.com",
    "https://www.google.com/maps/%2e%2e/url?q=https://example.com",
    "https://www.google.com/maps\\..\\url?q=https://example.com",
    "https://search.google.com/url?q=https://example.com",
    "https://maps.google.com/url?q=https://example.com",
    "https://www.google.com/maps/a b",
    "https://www.google.com/maps/a\\b",
    "https://g.page/" + "x" * 500,
]


@pytest.mark.parametrize("url", GOOD)
async def test_google_links_are_accepted(client, db_session, url):
    r = await _venue(db_session)
    await as_member(client, db_session, r.id, "owner")
    settings_url = f"/api/restaurants/{r.slug}/settings"
    resp = await client.patch(settings_url, json={"google_review_url": f" {url} "})
    assert resp.status_code == 200, resp.text
    assert (await client.get(settings_url)).json()["google_review_url"] == url


@pytest.mark.parametrize("url", BAD)
async def test_other_links_are_refused(client, db_session, url):
    r = await _venue(db_session)
    await as_member(client, db_session, r.id, "owner")
    resp = await client.patch(
        f"/api/restaurants/{r.slug}/settings", json={"google_review_url": url}
    )
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"][0]["loc"][:2] == ["body", "google_review_url"]


async def test_omitting_keeps_and_blank_clears(client, db_session):
    r = await _venue(db_session)
    await as_member(client, db_session, r.id, "owner")
    url = f"/api/restaurants/{r.slug}/settings"
    await client.patch(url, json={"google_review_url": GOOD[0]})
    assert (await client.patch(url, json={})).json()["google_review_url"] == GOOD[0]
    for blank in ("  ", None):
        await client.patch(url, json={"google_review_url": GOOD[0]})
        resp = await client.patch(url, json={"google_review_url": blank})
        assert resp.json()["google_review_url"] is None
