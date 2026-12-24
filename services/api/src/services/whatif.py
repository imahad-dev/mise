"""Deterministic what-if calculator. Pure arithmetic; formulas documented in docs/analytics.md.

Baseline is weekly: units per item from recent sales, at the current menu price and cost.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from collections.abc import Callable

DEFAULT_PRICE_ELASTICITY = -0.8  # % change in units per 1% change in price
DEFAULT_PROMO_ELASTICITY = -2.0  # promotions draw more response than list-price changes


@dataclass(frozen=True)
class ItemBaseline:
    item_id: str
    name: str
    weekly_units: float
    price: float
    unit_cost: float


def _totals(items: list[ItemBaseline], units: dict[str, float], price: dict[str, float]):
    revenue = sum(units[i.item_id] * price[i.item_id] for i in items)
    margin = sum(units[i.item_id] * (price[i.item_id] - i.unit_cost) for i in items)
    return revenue, margin


def _r(x: float) -> float:
    return round(x, 2)


def run_whatif(
    scenario: str,
    items: list[ItemBaseline],
    params: dict,
    price_text: Callable[[float], str] = str,
) -> dict:
    """Return weekly baseline vs scenario revenue and contribution margin, plus assumptions.

    The assumptions are shown to the owner and sent to the model, so they are in plain words.

    Scenarios:
    - price_change: item_id, change_pct (e.g. 5 = +5%), elasticity (default -0.8)
    - promotion: item_id, discount_pct (e.g. 20), elasticity (default -2.0)
    - demand_surge: multiplier (e.g. 1.3), applied to every item's units
    """
    by_id = {i.item_id: i for i in items}
    units = {i.item_id: i.weekly_units for i in items}
    price = {i.item_id: i.price for i in items}
    base_rev, base_margin = _totals(items, units, price)
    new_units, new_price = dict(units), dict(price)
    assumptions: list[str] = [
        "A normal week is your average week in that time, at today's menu prices and costs.",
    ]

    if scenario in ("price_change", "promotion"):
        item = by_id.get(str(params.get("item_id")))
        if item is None:
            raise ValueError("This dish has no recent sales to work from. Choose another one.")
        if scenario == "price_change":
            pct = float(params.get("change_pct", 5.0))
            elasticity = float(params.get("elasticity", DEFAULT_PRICE_ELASTICITY))
        else:
            pct = -float(params.get("discount_pct", 20.0))
            elasticity = float(params.get("elasticity", DEFAULT_PROMO_ELASTICITY))
        if not -90.0 <= pct <= 100.0:
            raise ValueError("price change must be between -90% and +100%")
        new_price[item.item_id] = item.price * (1 + pct / 100)
        new_units[item.item_id] = item.weekly_units * max(0.0, 1 + elasticity * pct / 100)
        way, sold = ("up", "fewer") if pct >= 0 else ("down", "more")
        assumptions += [
            f"The price of {item.name} goes {way} by {_r(abs(pct)):g}% to "
            f"{price_text(_r(new_price[item.item_id]))}.",
            f"For each 1% the price goes {way}, {abs(elasticity):g}% {sold} are sold."
            if elasticity
            else "Guests buy as many as before at the new price.",
            "Sales of your other dishes stay the same.",
        ]
    elif scenario == "demand_surge":
        m = float(params.get("multiplier", 1.3))
        if not 0.0 < m <= 5.0:
            raise ValueError("multiplier must be in (0, 5]")
        new_units = {k: v * m for k, v in units.items()}
        assumptions += [
            f"Every dish sells {m:g} times what it sells in a normal week.",
            "The kitchen keeps up, prices stay the same, and no extra staff cost is counted.",
        ]
    else:
        raise ValueError(f"unknown scenario '{scenario}'")

    rev, margin = _totals(items, new_units, new_price)
    return {
        "scenario": scenario,
        "params": params,
        "baseline": {"revenue": _r(base_rev), "margin": _r(base_margin)},
        "result": {"revenue": _r(rev), "margin": _r(margin)},
        "delta": {"revenue": _r(rev - base_rev), "margin": _r(margin - base_margin)},
        "assumptions": assumptions,
    }
