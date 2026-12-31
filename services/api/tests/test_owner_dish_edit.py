"""Owners add, correct and remove dishes; guests never pay a price they did not see."""

import uuid

import pytest
from sqlalchemy import select
from tests.helpers import as_member
from tests.test_menu_ingest import DISH, ingest  # noqa: F401
from tests.test_owner_serves import _url, venue  # noqa: F401
from tests.test_table_ordering import open_table, post_order, tv  # noqa: F401

from src.auth import GUEST_COOKIE_NAME, sign_value
from src.models.audit import AuditLog
from src.models.menu import MenuItem, MenuTranslation


@pytest.fixture
async def named(db_session, venue):  # noqa: F811
    r, plain, *_ = venue
    db_session.add(MenuTranslation(menu_item_id=plain.id, language="en", name="Kroma"))
    await db_session.flush()
    return r, plain


async def test_owner_corrects_a_misread_dish_and_the_audit_log_has_both(client, db_session, named):
    r, plain = named
    body = {
        "translations": [{"language": "en", "name": " Korma ", "description": "Slow-cooked"}],
        "category": "Curries",
        "price": "950.50",
        "unit_cost": "310",
    }
    resp = await client.patch(_url(r, plain), json=body)
    assert resp.status_code == 200, resp.text
    got = resp.json()
    assert got["translations"] == [
        {"language": "en", "name": "Korma", "description": "Slow-cooked"}
    ]
    assert (got["category"], got["price"], got["unit_cost"]) == ("Curries", "950.50", "310.00")
    assert got["allergen_verified"] is True  # none of this touches the allergen check
    log = await db_session.scalar(
        select(AuditLog.payload).where(
            AuditLog.restaurant_id == r.id, AuditLog.event_type == "owner_dish_edit"
        )
    )
    assert log["before"]["translations"]["en"][0] == "Kroma"
    assert (log["before"]["price"], log["after"]["price"]) == ("900.00", "950.50")


@pytest.mark.parametrize(
    "bad",
    [
        {"translations": [{"language": "en", "name": "  "}]},
        {"translations": [{"language": "ur", "name": "قورمہ"}]},  # the venue is English only
        {"category": " "},
        {"price": "-1"},
        {"price": "1.234"},
        {"price": "100000000"},  # more than the column holds
    ],
)
async def test_unusable_details_are_422(client, named, bad):
    r, plain = named
    assert (await client.patch(_url(r, plain), json=bad)).status_code == 422


async def test_size_prices_keep_serves_and_the_dish_costs_its_cheapest_size(client, venue):  # noqa: F811
    r, _, sized, half, full = venue
    url = _url(r, sized)
    await client.patch(url, json={"sizes": [{"id": str(full.id), "serves_min": 3}]})
    body = {
        "sizes": [
            {"id": str(half.id), "price": "2000", "unit_cost": "700"},
            {"id": str(full.id), "price": "1500", "unit_cost": "500"},
        ]
    }
    got = (await client.patch(url, json=body)).json()
    assert [(s["price"], s["serves_min"]) for s in got["sizes"]] == [
        ("2000.00", None),
        ("1500.00", 3),
    ]
    assert (got["price"], got["unit_cost"]) == ("1500.00", "500.00")


@pytest.mark.parametrize(
    "bad",
    [
        {"allergens": ["milk"], "is_vegetarian": True, "is_vegan": True},
        {"is_vegan": True},  # not vegetarian
        {"allergens": ["fish"], "is_vegetarian": True},
        {"allergens": ["gluten"], "is_gluten_free": True},
    ],
)
async def test_a_diet_the_allergens_contradict_is_explained(client, venue, bad):  # noqa: F811
    r, plain, *_ = venue
    resp = await client.patch(_url(r, plain), json=bad)
    assert resp.status_code == 422
    assert "dish" in resp.json()["detail"]


async def test_changed_allergens_need_checking_again(client, venue):  # noqa: F811
    r, plain, *_ = venue
    got = (await client.patch(_url(r, plain), json={"allergens": ["milk"]})).json()
    assert (got["allergens"], got["allergen_verified"]) == (["milk"], False)


async def test_a_photo_dish_never_keeps_a_diet_its_allergens_contradict(ingest):  # noqa: F811
    claims = {"is_vegetarian": True, "is_vegan": True, "is_gluten_free": True}
    resp = await ingest([{**DISH, **claims, "allergens": ["fish", "gluten"]}, {**DISH, **claims}])
    assert resp.status_code == 201, resp.text
    diets = [(i["is_vegetarian"], i["is_vegan"], i["is_gluten_free"]) for i in resp.json()["items"]]
    assert sorted(diets) == [(False, False, False), (True, False, True)]


async def test_a_guest_never_orders_at_a_price_they_did_not_see(client, db_session, tv):  # noqa: F811
    await open_table(db_session, tv.t1.id)
    shown = str(tv.naan.price * 2)
    await as_member(client, db_session, tv.r.id, "owner")
    url = f"/api/restaurants/{tv.r.slug}/menu-items/{tv.naan.id}"
    assert (await client.patch(url, json={"price": "777"})).status_code == 200

    refused = await post_order(client, tv.s1, tv.naan, 2, expected_total=shown)
    assert refused.status_code == 409
    assert refused.json()["detail"]["error"] == "prices_changed"
    ordered = await post_order(client, tv.s1, tv.naan, 2, expected_total="1554.00")
    assert ordered.status_code == 201, ordered.text
    assert ordered.json()["total"] == "1554.00"


async def test_a_yes_to_one_warning_never_covers_one_the_guest_did_not_see(
    client,
    db_session,
    tv,  # noqa: F811
):
    """The cart has one tick; the owner edits a dish after the guest ticked it."""
    await open_table(db_session, tv.t1.id)
    tv.s1.allergens_to_avoid = ["peanuts", "milk"]
    tv.karahi.allergen_verified = False
    tv.naan.allergen_verified = True
    await db_session.flush()
    await as_member(client, db_session, tv.r.id, "owner")
    naan_url = f"/api/restaurants/{tv.r.slug}/menu-items/{tv.naan.id}"

    async def order(naan_status, *naan_matched):
        seen = [(tv.karahi, "unverified", []), (tv.naan, naan_status, list(naan_matched))]
        items = [
            {
                "menu_item_id": str(dish.id),
                "quantity": 1,
                "allergen_status": status,
                "matched_allergens": matched,
            }
            for dish, status, matched in seen
        ]
        return await post_order(client, tv.s1, tv.naan, items=items, acknowledge_allergen_risk=True)

    async def refused(*seen):
        resp = await order(*seen)
        assert resp.status_code == 409, resp.text
        assert resp.json()["detail"]["error"] == "allergen_ack_required"

    # No match and checked, then peanuts; then a second allergen beside the one already shown.
    assert (await client.patch(naan_url, json={"allergens": ["peanuts"]})).status_code == 200
    await refused("no_declared_match")
    await refused("unverified")
    both = {"allergens": ["peanuts", "milk"]}
    assert (await client.patch(naan_url, json=both)).status_code == 200
    await refused("contains", "peanuts")
    # Nothing declared any more, but nobody has checked that.
    assert (await client.patch(naan_url, json={"allergens": []})).status_code == 200
    await refused("no_declared_match")

    # A warning at least as strong as today's was seen: the yes counts.
    ordered = await order("contains", "peanuts", "milk")
    assert ordered.status_code == 201, ordered.text


NEW = {
    "translations": [{"language": "en", "name": "Seekh Kebab"}],
    "category": "Grill",
    "price": "1200",
    "unit_cost": "450",
    "allergens": ["milk"],
}


async def test_a_new_dish_waits_for_the_check_then_can_be_ordered_and_removed(
    client,
    db_session,
    tv,  # noqa: F811
):
    await as_member(client, db_session, tv.r.id, "owner")
    base = f"/api/restaurants/{tv.r.slug}/menu-items"
    made = await client.post(base, json=NEW)
    assert made.status_code == 201, made.text
    got = made.json()
    assert (got["held"], got["allergen_verified"], got["price"]) == (True, False, "1200.00")
    listed = (await client.get(base)).json()
    assert listed[-1]["id"] == got["id"]  # at the end of the menu

    await open_table(db_session, tv.t1.id)
    dish = await db_session.get(MenuItem, uuid.UUID(got["id"]))
    client.cookies.set(GUEST_COOKIE_NAME, sign_value(str(tv.s1.id)))
    assert "Seekh Kebab" not in (await client.get("/api/guest/menu")).text
    assert (await client.post(f"{base}/{got['id']}/verify")).status_code == 200
    assert "Seekh Kebab" in (await client.get("/api/guest/menu")).text
    ordered = await post_order(client, tv.s1, dish)
    assert ordered.status_code == 201, ordered.text

    assert (await client.delete(f"{base}/{got['id']}")).status_code == 200
    assert "Seekh Kebab" not in (await client.get("/api/guest/menu")).text
    # A phone that still has it in the cart is told which dish to take off.
    refused = await post_order(client, tv.s1, dish)
    assert refused.status_code == 409
    gone = refused.json()["detail"]["unavailable_items"]
    assert [i["menu_item_id"] for i in gone] == [got["id"]]
    order = await client.get(f"/api/orders/{ordered.json()['id']}")
    assert order.json()["items"][0]["item_name"] == "Seekh Kebab"  # the order keeps it


@pytest.mark.parametrize(
    "bad",
    [
        {"translations": []},
        {"translations": [{"language": "ur", "name": "سیخ کباب"}]},  # nothing for the kitchen
        {"translations": [*NEW["translations"], {"language": "ar", "name": "كباب"}]},
        {"price": None},
        {"is_vegetarian": True, "is_vegan": True},  # it contains milk
        {"allergens": ["dairy"]},
    ],
)
async def test_an_unusable_new_dish_adds_nothing(client, db_session, tv, bad):  # noqa: F811
    await as_member(client, db_session, tv.r.id, "owner")
    base = f"/api/restaurants/{tv.r.slug}/menu-items"
    before = len((await client.get(base)).json())
    assert (await client.post(base, json={**NEW, **bad})).status_code == 422
    assert len((await client.get(base)).json()) == before


async def test_staff_cannot_add_or_remove_a_dish(client, db_session, tv):  # noqa: F811
    await as_member(client, db_session, tv.r.id, "staff")
    base = f"/api/restaurants/{tv.r.slug}/menu-items"
    assert (await client.post(base, json=NEW)).status_code == 403
    assert (await client.delete(f"{base}/{tv.naan.id}")).status_code == 403


async def test_owner_adds_the_name_a_photo_left_out(client, db_session, named):
    r, plain = named
    r.languages = ["en", "ur"]
    await db_session.flush()
    body = {"translations": [{"language": "ur", "name": "قورمہ"}]}
    got = (await client.patch(_url(r, plain), json=body)).json()
    assert {t["language"]: t["name"] for t in got["translations"]} == {"en": "Kroma", "ur": "قورمہ"}
    mine = (await client.get("/api/restaurants")).json()["restaurants"]
    assert [v["languages"] for v in mine if v["slug"] == r.slug] == [["en", "ur"]]


SMALL = {"label": "Small", "price": "300", "unit_cost": "90", "serves_min": 1}


async def test_owner_adds_renames_and_removes_sizes(client, db_session, venue):  # noqa: F811
    r, _, sized, half, full = venue
    half.translations = {"ur": "ہاف"}
    await db_session.flush()
    url = _url(r, sized)
    # Full takes the removed size's name, and a new size takes Full's, in one save.
    body = {
        "sizes": [{"id": str(full.id), "label": "Half"}, {**SMALL, "label": "Full"}],
        "remove_sizes": [str(half.id)],
    }
    resp = await client.patch(url, json=body)
    assert resp.status_code == 200, resp.text
    got = resp.json()
    assert [(s["label"], s["price"], s["serves_min"]) for s in got["sizes"]] == [
        ("Half", "1700.00", None),
        ("Full", "300.00", 1),
    ]
    assert got["sizes"][0]["id"] == str(full.id)
    assert (got["price"], got["unit_cost"]) == ("300.00", "90.00")
    log = await db_session.scalar(
        select(AuditLog.payload).where(
            AuditLog.restaurant_id == r.id, AuditLog.event_type == "owner_dish_edit"
        )
    )
    assert log["before"]["sizes"][str(half.id)][0] == "Half"

    # Without sizes the dish has its own price again, set in the same save.
    everything = [s["id"] for s in got["sizes"]]
    got = (await client.patch(url, json={"remove_sizes": everything, "price": "500"})).json()
    assert (got["sizes"], got["price"]) == ([], "500.00")


async def test_a_renamed_size_loses_the_old_translation(client, db_session, venue):  # noqa: F811
    r, _, sized, half, _ = venue
    half.translations = {"ur": "ہاف"}
    await db_session.flush()
    await client.patch(_url(r, sized), json={"sizes": [{"id": str(half.id), "price": "950"}]})
    await db_session.refresh(half)
    assert half.translations == {"ur": "ہاف"}
    await client.patch(_url(r, sized), json={"sizes": [{"id": str(half.id), "label": "Small"}]})
    await db_session.refresh(half)
    assert (half.label, half.translations) == ("Small", {})


@pytest.mark.parametrize(
    "bad",
    [
        {"sizes": [{"label": "Small", "price": "300"}]},  # no cost
        {"sizes": [{**SMALL, "label": " "}]},
        {"sizes": [{**SMALL, "label": "half"}]},  # already has Half
        {"sizes": [SMALL, SMALL]},
        {"sizes": [{**SMALL, "label": "Gluten-free"}]},
        {"sizes": [SMALL], "price": "500"},
    ],
)
async def test_unusable_sizes_change_nothing(client, venue, bad):  # noqa: F811
    r, _, sized, *_ = venue
    assert (await client.patch(_url(r, sized), json=bad)).status_code == 422


async def test_a_dish_that_gets_sizes_stops_serving_as_a_whole(client, venue):  # noqa: F811
    r, plain, *_ = venue
    await client.patch(_url(r, plain), json={"serves_min": 4})
    got = (await client.patch(_url(r, plain), json={"sizes": [SMALL]})).json()
    assert (got["serves_min"], got["sizes"][0]["serves_min"]) == (None, 1)


async def test_a_new_dish_can_come_with_sizes(client, db_session, tv):  # noqa: F811
    await as_member(client, db_session, tv.r.id, "owner")
    base = f"/api/restaurants/{tv.r.slug}/menu-items"
    unpriced = {k: v for k, v in NEW.items() if k not in ("price", "unit_cost")}
    large = {"label": "Large", "price": "500", "unit_cost": "150"}
    made = await client.post(base, json={**unpriced, "sizes": [large, SMALL]})
    assert made.status_code == 201, made.text
    assert [s["label"] for s in made.json()["sizes"]] == ["Large", "Small"]
    assert made.json()["price"] == "300.00"
    assert (await client.post(base, json=unpriced)).status_code == 422
    assert (await client.post(base, json={**NEW, "sizes": [SMALL]})).status_code == 422


async def test_a_guest_whose_size_is_gone_chooses_again(client, db_session, tv):  # noqa: F811
    await open_table(db_session, tv.t1.id)
    await as_member(client, db_session, tv.r.id, "owner")
    url = f"/api/restaurants/{tv.r.slug}/menu-items/{tv.naan.id}"
    big = {**SMALL, "label": "Big"}
    small, large = (await client.patch(url, json={"sizes": [SMALL, big]})).json()["sizes"]

    async def order(option_id):
        line = {"menu_item_id": str(tv.naan.id), "option_id": option_id, "quantity": 1}
        return await post_order(client, tv.s1, tv.naan, items=[line])

    kept = await order(small["id"])
    assert kept.status_code == 201, kept.text
    assert (await client.patch(url, json={"remove_sizes": [small["id"]]})).status_code == 200
    for stale in (small["id"], None):
        refused = await order(stale)
        assert refused.status_code == 422
        changed = {"error": "choices_changed", "menu_item_id": str(tv.naan.id)}
        assert refused.json()["detail"] == changed
    assert (await client.get(f"/api/orders/{kept.json()['id']}")).json()["items"][0][
        "option_label"
    ] == "Small"
    assert (await order(large["id"])).status_code == 201
