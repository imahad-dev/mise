"""What the waiter may know: orderable dishes of one venue, money in its currency (spec)."""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

from tests.test_choices_rules import choice, dish, group

from src.models.menu import MenuItem, MenuItemOption, MenuTranslation
from src.models.order import Order, OrderItem
from src.models.restaurant import Restaurant
from src.models.session import GuestSession
from src.services.guest_chat import most_ordered_ids, safety_answer, serves_text, waiter_facts


def _named(name, *groups, price="3.00"):
    item = dish(*groups)
    item.id = uuid.uuid4()
    item.price = Decimal(price)
    item.available = True
    item.featured = False
    item.is_vegetarian = item.is_vegan = item.is_gluten_free = False
    item.dietary_verified = True
    item.serves_min = item.serves_max = None
    item.options = []
    item.translations = [MenuTranslation(language="en", name=name)]
    return item


def _facts(items, currency="GBP", language="en", most=()):
    return waiter_facts(
        items,
        language=language,
        default_language="en",
        currency=currency,
        most_ordered=set(most),
    )


def test_skips_a_dish_whose_required_choices_are_sold_out():
    ok = _named("Tea", group("Spice", "pick", 1, 1, choice("Mild")))
    gone = _named("Soup", group("Spice", "pick", 1, 1, choice("Mild", available=False)))
    assert [f["name"] for f in _facts([ok, gone])] == ["Tea"]


def test_says_which_allergens_the_available_choices_may_add():
    milk = choice("Milk", allergens=["milk", "gluten"])
    gone = choice("Nuts", allergens=["nuts"], available=False)
    tea = _named("Tea", group("Extras", "add", 0, 2, milk, gone, choice("Plain")))
    tea.allergens = ["gluten"]
    f = _facts([tea])[0]
    assert f["allergens"] == ["gluten"]
    assert f["choices_may_add"] == ["milk"]


def test_no_choice_allergens_gives_an_empty_list():
    tea = _named("Tea", group("Extras", "add", 0, 1, choice("Plain")))
    assert _facts([tea])[0]["choices_may_add"] == []


def test_money_is_in_the_venue_currency_never_euro():
    karahi = _named("Karahi", price="2100.00")
    assert _facts([karahi], currency="PKR")[0]["price"] == "Rs 2,100"
    assert _facts([karahi], currency="AED")[0]["price"] == "AED 2,100.00"
    assert "€" not in str(_facts([karahi], currency="PKR"))


def test_size_serves_overrides_the_dish():
    karahi = _named("Karahi")
    karahi.serves_min = 2
    half = MenuItemOption(label="Half", price=Decimal("1100"), translations={"ur": "آدھا"})
    half.serves_min, half.serves_max = None, None
    full = MenuItemOption(label="Full", price=Decimal("2100"), translations={})
    full.serves_min, full.serves_max = 3, 4
    karahi.options = [half, full]
    f = _facts([karahi], currency="PKR", language="ur")[0]
    assert f["sizes"] == [
        {"label": "آدھا", "price": "Rs 1,100", "serves": "2"},
        {"label": "Full", "price": "Rs 2,100", "serves": "3–4"},  # noqa: RUF001
    ]


def test_name_falls_back_to_the_venue_default_language():
    assert _facts([_named("Tea")], language="ar")[0]["name"] == "Tea"


def test_flags():
    a, b = _named("A"), _named("B")
    a.featured = True
    facts = _facts([a, b], most=[b.id])
    assert [(f["signature"], f["most_ordered"]) for f in facts] == [(True, False), (False, True)]


def test_serves_text():
    assert serves_text(None, None) is None
    assert serves_text(2, None) == "2"
    assert serves_text(3, 4) == "3–4"  # noqa: RUF001
    assert serves_text(2, 2) == "2"


def _venue(tag) -> Restaurant:
    return Restaurant(
        name=f"Venue {tag}",
        slug=f"{tag}-{uuid.uuid4().hex[:8]}",
        currency="PKR",
        timezone="Asia/Karachi",
        languages=["en"],
        default_language="en",
    )


def _db_dish(restaurant_id, tag) -> MenuItem:
    return MenuItem(
        restaurant_id=restaurant_id,
        category=tag,
        price=Decimal("100"),
        unit_cost=Decimal("40"),
        ingredients=[],
        allergens=[],
        allergen_verified=True,
        dietary_verified=True,
    )


async def _order(db, restaurant_id, lines, placed_at, status="placed"):
    guest = GuestSession(
        restaurant_id=restaurant_id, language="en", expires_at=placed_at + timedelta(hours=2)
    )
    db.add(guest)
    await db.flush()
    order = Order(
        guest_session_id=guest.id,
        restaurant_id=restaurant_id,
        status=status,
        source="simulated",
        total=Decimal("100"),
        idempotency_key=str(uuid.uuid4()),
        payload_hash="x",
        placed_at=placed_at,
    )
    db.add(order)
    await db.flush()
    for item, qty in lines:
        db.add(
            OrderItem(
                order_id=order.id,
                menu_item_id=item.id,
                quantity=qty,
                unit_price=Decimal("100"),
                unit_cost=Decimal("40"),
                item_name="x",
                kitchen_name="x",
                allergens=[],
                allergen_verified=True,
                allergen_status="no_declared_match",
            )
        )
    await db.flush()


async def test_most_ordered_counts_paid_orders_of_the_last_30_days_here(db_session):
    now = datetime.now(UTC)
    here, there = _venue("here"), _venue("there")
    db_session.add_all([here, there])
    await db_session.flush()
    a, b, c = (_db_dish(here.id, n) for n in "abc")
    far = _db_dish(there.id, "far")
    db_session.add_all([a, b, c, far])
    await db_session.flush()
    # Simulated orders without a bill count as paid (same scope as analytics).
    await _order(db_session, here.id, [(a, 2)], now - timedelta(days=1))
    await _order(db_session, here.id, [(b, 5)], now - timedelta(days=2))
    await _order(db_session, here.id, [(c, 9)], now - timedelta(days=31))  # too old
    await _order(db_session, here.id, [(c, 9)], now - timedelta(days=1), status="pending_approval")
    await _order(db_session, there.id, [(far, 20)], now - timedelta(days=1))  # other venue
    assert await most_ordered_ids(db_session, here.id, now) == [b.id, a.id]


def test_facts_carry_allergen_verified():
    ok = _named("Tea")
    ok.allergen_verified = True
    unknown = _named("Soup")
    unknown.allergen_verified = False
    assert [f["allergen_verified"] for f in _facts([ok, unknown])] == [True, False]


def _card(name, **over):
    base = {
        "id": name,
        "name": name,
        "allergens": [],
        "choices_may_add": [],
        "allergen_verified": True,
    }
    return base | over


def test_unverified_dish_is_never_said_to_list_no_allergens():
    facts = [_card("Soup", allergen_verified=False)]
    for lang, word in (("en", "haven't been confirmed"), ("ur", "تصدیق"), ("ar", "تأكيد")):
        reply, ids = safety_answer("is the soup nut free", facts, [], lang)
        assert word in reply and ids == ["Soup"]
        assert "lists no" not in reply
    named = [_card("Soup", allergens=["milk"], allergen_verified=False)]
    assert "Milk" not in safety_answer("soup?", named, [], "en")[0]


def test_longest_dish_name_wins():
    facts = [_card("Karahi"), _card("Chicken Karahi", allergens=["milk"])]
    reply, ids = safety_answer("is the chicken karahi nut free?", facts, [], "en")
    assert ids == ["Chicken Karahi"] and "Milk" in reply


def test_dish_names_match_whole_words_only():
    facts = [_card("Tea")]
    assert safety_answer("is the steak nut free?", facts, [], "en")[1] == []
    assert safety_answer("is the tea nut free?", facts, [], "en")[1] == ["Tea"]


def test_a_question_mark_dish_never_matches():
    facts = [_card("?")]
    assert safety_answer("is this ? nut free", facts, [], "en")[1] == []


def test_facts_carry_the_spice_word_never_the_number():
    item = _named("Karahi")
    item.spice_level = 2
    assert _facts([item])[0]["spice"] == "medium"
    item.spice_level = None
    assert _facts([item])[0]["spice"] is None


def test_a_spice_choice_replaces_the_fixed_level():
    gone = choice("Extra hot", available=False)
    item = _named(
        "Karahi",
        group("Spice", "pick", 1, 1, choice("Mild"), choice("Medium"), choice("Hot"), gone),
    )
    item.spice_level = 3
    f = _facts([item])[0]
    assert f["spice"] is None
    assert f["spice_choices"] == ["Mild", "Medium", "Hot"]


def test_spice_choices_in_the_guest_language():
    mild = choice("Mild")
    mild.translations = {"ur": "ہلکی"}
    spice = group("Spice", "pick", 1, 1, mild)
    spice.translations = {"ur": "مرچ"}
    f = _facts([_named("Karahi", spice)], language="ur")[0]
    assert f["spice_choices"] == ["ہلکی"]


def test_no_spice_choice_gives_none():
    item = _named("Tea", group("Extras", "add", 0, 1, choice("Plain")))
    item.spice_level = 0
    f = _facts([item])[0]
    assert (f["spice"], f["spice_choices"]) == ("none", None)
