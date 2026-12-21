"""Wi-Fi, ready-time and sold-out answers are built by code (waiter extras spec)."""

from datetime import UTC, datetime, timedelta

from src.services.waiter_extras import kitchen_median, ready_text, sold_out_answer, wifi_text

NOW = datetime(2026, 12, 21, 12, 0, tzinfo=UTC)


def test_wifi_only_for_seated_guests():
    assert wifi_text("en", seated=True, name="Net", password="pw") == "Wi-Fi: Net · password: pw"
    assert wifi_text("en", seated=True, name="Net", password=None) == (
        "Wi-Fi: Net — no password needed."
    )
    assert wifi_text("en", seated=False, name="Net", password="pw") == (
        "Please ask a member of staff for the Wi-Fi."
    )
    assert "hasn't added" in wifi_text("en", seated=True, name=None, password="pw")


def test_kitchen_median_rounds_to_five_and_needs_ten_orders():
    assert kitchen_median([600] * 9) is None
    assert kitchen_median([600] * 10) == 10
    assert kitchen_median([60] * 10) == 5  # never under 5
    assert kitchen_median([780] * 6 + [3000] * 5) == 15  # median 13 min -> 15


def test_ready_cooking_counts_from_the_oldest_open_order():
    orders = [("placed", NOW - timedelta(minutes=6)), ("placed", NOW - timedelta(minutes=2))]
    assert ready_text("en", orders, 15, NOW) == (
        "Your order went to the kitchen 6 min ago; it usually takes about 15 min."
    )
    assert ready_text("en", orders, None, NOW) == "Your order went to the kitchen 6 min ago."
    just_now = [("placed", NOW - timedelta(seconds=10))]
    assert ready_text("en", just_now, None, NOW).startswith("Your order went to the kitchen 1 ")


def test_ready_other_states():
    assert ready_text("en", [("pending_approval", NOW)], 15, NOW) == (
        "Your first order is waiting for staff to approve it."
    )
    assert ready_text("en", [("bumped", NOW)], 15, NOW) == "Your order is ready."
    assert ready_text("en", [], 15, NOW) == "You haven't ordered yet."


def test_ready_waiting_for_payment():
    waiting = ("awaiting_payment", NOW)
    reply = "Your order goes to the kitchen once staff confirm your payment."
    assert ready_text("en", [waiting], 15, NOW) == reply
    assert ready_text("en", [("bumped", NOW), ("pending_approval", NOW), waiting], 15, NOW) == reply
    cooking = ready_text("en", [waiting, ("placed", NOW)], None, NOW)
    assert cooking == "Your order went to the kitchen 1 min ago."


def test_ready_numbers_stay_latin_in_urdu():
    text = ready_text("ur", [("placed", NOW - timedelta(minutes=6))], 15, NOW)
    assert "6" in text and "15" in text


def _f(i, name, category):
    return {"id": i, "name": name, "category": category}


def test_sold_out_suggests_two_from_the_same_section():
    facts = [
        _f("1", "Mutton Karahi", "Karahi"),
        _f("2", "Naan", "Tandoor"),
        _f("3", "White Karahi", "Karahi"),
        _f("4", "Green Karahi", "Karahi"),
    ]
    reply, ids = sold_out_answer("en", _f("9", "Chicken Karahi", "Karahi"), facts)
    assert reply == (
        "Chicken Karahi is sold out today. From the same section: Mutton Karahi, White Karahi."
    )
    assert ids == ["1", "3"]


def test_sold_out_without_alternatives():
    reply, ids = sold_out_answer("en", _f("9", "Kheer", "Desserts"), [_f("2", "Naan", "Tandoor")])
    assert reply == "Kheer is sold out today."
    assert ids == []
