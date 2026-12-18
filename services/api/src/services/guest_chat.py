"""The venue's waiter: answers menu questions from server-built facts; code checks every reply."""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING

import httpx
from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.orm import selectinload

from src.inference.metrics import record_metrics
from src.inference.rate_limit import check_guest_chat_limit
from src.models.menu import MenuChoiceGroup, MenuItem
from src.models.restaurant import Restaurant
from src.schemas.guest import WaiterModelResult
from src.services.analytics import _SCOPE  # the paid-order scope analytics uses
from src.services.brief import fmt_money
from src.services.choices import can_be_ordered
from src.services.narrative import numbers_grounded
from src.services.waiter_text import (
    allergen_list,
    has_allergen_claim,
    has_spelled_number,
    is_allergy_question,
    is_best_question,
    say,
    separator,
    serves_phrase,
)

if TYPE_CHECKING:
    import uuid

    from sqlalchemy.ext.asyncio import AsyncSession

    from src.inference.client import InferenceClient
    from src.models.session import GuestSession

logger = logging.getLogger(__name__)


def serves_text(lo: int | None, hi: int | None) -> str | None:
    """'2', '3-4' (en dash), or None when unknown."""
    if lo is None:
        return None
    return f"{lo}–{hi}" if hi is not None and hi != lo else str(lo)  # noqa: RUF001


def waiter_facts(
    items: list[MenuItem],
    *,
    language: str,
    default_language: str,
    currency: str,
    most_ordered: set[uuid.UUID],
) -> list[dict]:
    """Menu data only — never the guest's profile, session or table."""
    facts: list[dict] = []
    for item in items:
        if not item.available or not can_be_ordered(item):
            continue
        by_lang = {t.language: t for t in item.translations}
        t = (
            by_lang.get(language)
            or by_lang.get(default_language)
            or next(iter(by_lang.values()), None)
        )
        dish_serves = serves_text(item.serves_min, item.serves_max)
        facts.append(
            {
                "id": str(item.id),
                "name": t.name if t else "?",
                "description": t.description if t else None,
                "category": item.category,
                "price": fmt_money(currency, item.price),
                "serves": dish_serves,
                "sizes": [
                    {
                        "label": (o.translations or {}).get(language) or o.label,
                        "price": fmt_money(currency, o.price),
                        "serves": serves_text(o.serves_min, o.serves_max) or dish_serves,
                    }
                    for o in item.options
                ],
                "vegetarian": item.is_vegetarian,
                "vegan": item.is_vegan,
                "gluten_free": item.is_gluten_free,
                "dietary_verified": item.dietary_verified,
                "allergens": list(item.allergens),
                "allergen_verified": item.allergen_verified,
                # What the dish's available choices could add on top of its own allergens.
                "choices_may_add": list(
                    dict.fromkeys(
                        a
                        for g in item.choice_groups
                        for c in g.choices
                        if c.available
                        for a in c.allergens
                        if a not in item.allergens
                    )
                ),
                "signature": item.featured,
                "most_ordered": item.id in most_ordered,
            }
        )
    return facts


async def most_ordered_ids(
    db: AsyncSession, restaurant_id: uuid.UUID, now: datetime, limit: int = 3
) -> list[uuid.UUID]:
    """Top dishes by quantity in paid orders of the last 30 days; counts never leave here."""
    rows = await db.execute(
        text(
            "SELECT oi.menu_item_id FROM orders o JOIN order_item oi ON oi.order_id = o.id "
            f"WHERE {_SCOPE} GROUP BY oi.menu_item_id "
            "ORDER BY sum(oi.quantity) DESC, oi.menu_item_id LIMIT :n"
        ),
        {"rid": restaurant_id, "start": now - timedelta(days=30), "end": now, "n": limit},
    )
    return [r[0] for r in rows.all()]


LANGUAGE_NAMES = {"en": "English", "ur": "Urdu", "ar": "Arabic"}


@dataclass
class WaiterAnswer:
    reply: str
    dishes: list[dict]  # [{"id", "name", "price", "serves", "signature"}]
    source: str  # "model" | "code"


def _system_prompt(venue: str, language: str, facts: list[dict]) -> str:
    # Fixed on the server; the guest's words are only ever the user message.
    return (
        f"You are the waiter at {venue}. Answer the guest's question about the menu in "
        f"{LANGUAGE_NAMES.get(language, 'English')}, warmly, in at most 3 short sentences "
        "meant to be spoken aloud. Use only the menu facts below. Never invent or compute a "
        "price, size, serving size or any other number: repeat numbers exactly as written in "
        "the facts, in Latin digits. Never say a dish is safe for an allergy. Never mention "
        "any other restaurant or the software you run on. Return JSON: "
        '{"reply": "<text>", "dish_ids": ["<id from the facts>"], '
        '"topic": "menu" | "allergy_safety" | "other"} with at most 3 dish_ids.\n'
        f"Menu facts (JSON):\n{json.dumps(facts, ensure_ascii=False)}"
    )


def _dish_serves(f: dict) -> str | None:
    """The dish's own figure, else its first size's."""
    return f["serves"] or next((s["serves"] for s in f["sizes"] if s["serves"]), None)


def _card(f: dict) -> dict:
    return {
        "id": f["id"],
        "name": f["name"],
        "price": f["price"],
        "serves": _dish_serves(f),
        "signature": f["signature"],
    }


def _entry(f: dict, language: str) -> str:
    serves = _dish_serves(f)
    extra = f", {serves_phrase(language, serves)}" if serves else ""
    return f"{f['name']} ({f['price']}{extra})"


def code_answer(message: str, facts: list[dict], language: str) -> tuple[str, list[str]]:
    """When the model can't be used: the best dishes for a 'best' question, else ask staff."""
    signature = [f for f in facts if f["signature"]][:3]
    most = [f for f in facts if f["most_ordered"] and not f["signature"]][:3]
    if not is_best_question(message) or not (signature or most):
        return say(language, "unavailable"), []
    sep = separator(language)
    parts = []
    if signature:
        parts.append(
            say(language, "signature", dishes=sep.join(_entry(f, language) for f in signature))
        )
    if most:
        parts.append(
            say(language, "most_ordered", dishes=sep.join(_entry(f, language) for f in most))
        )
    return " ".join(parts), [f["id"] for f in (signature + most)[:3]]


def _named_dish(message: str, facts: list[dict]) -> dict | None:
    """The dish the guest names: the longest name wins, Latin names match whole words only."""
    lowered = message.casefold()
    found = []
    for f in facts:
        name = f["name"].casefold()
        if name == "?":  # waiter_facts' placeholder for a dish with no translation
            continue
        # Urdu and Arabic words run together with affixes, so a substring is the best we can do.
        pattern = rf"(?<!\w){re.escape(name)}(?!\w)" if name.isascii() else re.escape(name)
        if re.search(pattern, lowered):
            found.append(f)
    return max(found, key=lambda f: len(f["name"]), default=None)


def safety_answer(
    message: str, facts: list[dict], model_ids: list[str], language: str
) -> tuple[str, list[str]]:
    """Fixed text; the dish and its allergens come from data, never from the model."""
    dish = _named_dish(message, facts)
    if dish is None and model_ids:
        dish = next(f for f in facts if f["id"] == model_ids[0])
    if dish is None:
        return say(language, "allergy_plain"), []
    if not dish["allergen_verified"]:  # same rule as compute_allergen_status: never "none"
        return say(language, "allergy_unverified", dish=dish["name"]), [dish["id"]]
    codes = list(dict.fromkeys(dish["allergens"] + dish["choices_may_add"]))
    if not codes:
        return say(language, "allergy_none_listed", dish=dish["name"]), [dish["id"]]
    reply = say(
        language, "allergy_named", dish=dish["name"], allergens=allergen_list(codes, language)
    )
    return reply, [dish["id"]]


async def handle_guest_chat(
    *,
    inference: InferenceClient | None,
    db: AsyncSession,
    session: GuestSession,
    message: str,
) -> WaiterAnswer:
    restaurant = await db.get(Restaurant, session.restaurant_id)
    items = list(
        (
            await db.execute(
                select(MenuItem)
                .options(
                    selectinload(MenuItem.translations),
                    selectinload(MenuItem.options),
                    selectinload(MenuItem.choice_groups).selectinload(MenuChoiceGroup.choices),
                )
                .where(MenuItem.restaurant_id == restaurant.id, MenuItem.deleted_at.is_(None))
                .order_by(MenuItem.sort_order)
            )
        ).scalars()
    )
    language = session.language
    facts = waiter_facts(
        items,
        language=language,
        default_language=restaurant.default_language,
        currency=restaurant.currency,
        most_ordered=set(await most_ordered_ids(db, restaurant.id, datetime.now(UTC))),
    )
    cards = {f["id"]: _card(f) for f in facts}

    def answer(reply: str, ids: list[str], source: str) -> WaiterAnswer:
        return WaiterAnswer(reply, [cards[i] for i in ids], source)

    # Allergy questions never reach the model.
    if is_allergy_question(message):
        return answer(*safety_answer(message, facts, [], language), "code")

    out: WaiterModelResult | None = None
    metrics: dict | None = None
    try:
        await check_guest_chat_limit(str(session.id))  # still counted; over it, code answers
        if inference is None:
            raise ValueError("no model client")
        result, metrics = await inference.chat(
            [
                {"role": "system", "content": _system_prompt(restaurant.name, language, facts)},
                {"role": "user", "content": message},
            ],
            schema=WaiterModelResult,
            response_format={"type": "json_object"},
        )
        out = WaiterModelResult.model_validate(
            result.model_dump() if hasattr(result, "model_dump") else result
        )
    except (HTTPException, httpx.HTTPError, ValueError) as exc:  # limit, cap, network, bad JSON
        logger.info("waiter fallback: %s", type(exc).__name__)
    except Exception:  # a bug, not an expected failure: still answer, but say why
        logger.warning("waiter fallback after unexpected error", exc_info=True)

    # Outside the model try. Metrics are telemetry: the answer is in hand, so never fail the guest.
    if metrics is not None:
        try:
            await record_metrics(db, metrics)
        except Exception:
            logger.warning("waiter metrics not recorded", exc_info=True)
            await db.rollback()

    if out is None:
        return answer(*code_answer(message, facts, language), "code")
    ids = list(dict.fromkeys(i for i in out.dish_ids if i in cards))[:3]
    if out.topic == "allergy_safety":
        return answer(*safety_answer(message, facts, ids, language), "code")
    if has_allergen_claim(out.reply):  # only data may say what a dish contains or lacks
        return answer(*safety_answer(message, facts, ids, language), "code")
    # Dish ids are UUIDs: their digits are not facts the reply may repeat.
    grounding = [{k: v for k, v in f.items() if k != "id"} for f in facts]
    if has_spelled_number(out.reply) or not numbers_grounded(out.reply, grounding):
        return answer(*code_answer(message, facts, language), "code")
    return answer(out.reply, ids, "model")
