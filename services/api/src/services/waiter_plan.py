"""Which dishes, and how many of each, cover a group: code decides, the model only phrases."""

from __future__ import annotations

# shortcut: menu categories are free text per venue, so non-mains are spotted by name;
# add a course field to menu_item if venues need precision.
_NOT_A_MAIN = (
    "drink",
    "dessert",
    "side",
    "bread",
    "tandoor",
    "coffee",
    "chai",
    "cold",
    "iced",
    "bakery",
    "juice",
)


def dish_serves(f: dict) -> str | None:
    """The dish's own figure, else its first size's."""
    return f["serves"] or next((s["serves"] for s in f["sizes"] if s["serves"]), None)


def _upper(serves: str | None) -> int | None:
    return int(serves.split("–")[-1]) if serves else None  # noqa: RUF001  ('3-4' with an en dash -> 4)


def plan_for_group(
    facts: list[dict], party: int, *, mild_only: bool = False, limit: int = 3
) -> list[tuple[dict, int]]:
    """Up to `limit` dishes with quantities whose servings add up to at least `party`."""
    pool = [
        f
        for f in facts
        if _upper(dish_serves(f))
        and not any(w in f["category"].casefold() for w in _NOT_A_MAIN)
        and not (mild_only and f.get("spice") not in ("none", "mild"))
    ]
    pool.sort(key=lambda f: (not f["signature"], not f["most_ordered"]))  # stable: menu order
    picks = pool[:limit]
    if not picks:
        return []
    qty = [0] * len(picks)
    covered, i = 0, 0
    while covered < party:  # round-robin, so a group of 5 gets 2+2+1, not 5 of one dish
        qty[i] += 1
        covered += _upper(dish_serves(picks[i]))  # always >= 1: the pool filters on a truthy upper
        i = (i + 1) % len(picks)
    return [(f, q) for f, q in zip(picks, qty, strict=True) if q]
