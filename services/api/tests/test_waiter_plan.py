"""The group planner: code picks dishes and quantities; the model only phrases them."""

from src.services.waiter_plan import plan_for_group


def dish(i, serves="1", category="Grill", spice="mild", signature=False, most=False):
    return {
        "id": str(i),
        "name": f"D{i}",
        "price": "£1",
        "serves": serves,
        "sizes": [],
        "category": category,
        "spice": spice,
        "signature": signature,
        "most_ordered": most,
    }


def test_covers_the_party_with_quantities():
    plan = plan_for_group([dish(1, signature=True), dish(2), dish(3)], 5)
    assert [(f["id"], q) for f, q in plan] == [("1", 2), ("2", 2), ("3", 1)]


def test_uses_the_upper_serving_bound_and_stops_when_covered():
    plan = plan_for_group([dish(1, serves="3–4"), dish(2, serves="2")], 4)  # noqa: RUF001
    assert [(f["id"], q) for f, q in plan] == [("1", 1)]


def test_signature_then_most_ordered_first():
    plan = plan_for_group([dish(1), dish(2, most=True), dish(3, signature=True)], 2)
    assert [f["id"] for f, _ in plan] == ["3", "2"]


def test_skips_drinks_desserts_breads_and_unknown_serves():
    facts = [
        dish(1, category="Drinks"),
        dish(2, category="Desserts"),
        dish(3, serves=None),
        dish(4, category="Breads"),
        dish(5),
    ]
    assert [f["id"] for f, _ in plan_for_group(facts, 1)] == ["5"]


def test_mild_only_drops_medium_hot_and_unknown():
    facts = [dish(1, spice="hot"), dish(2, spice=None), dish(3, spice="none")]
    assert [f["id"] for f, _ in plan_for_group(facts, 1, mild_only=True)] == ["3"]


def test_nothing_to_plan_is_empty():
    assert plan_for_group([dish(1, category="Drinks")], 3) == []
