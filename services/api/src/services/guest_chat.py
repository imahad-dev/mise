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
from sqlalchemy import Text, and_, cast, func, select, text
from sqlalchemy.orm import selectinload

from src.inference.metrics import record_metrics
from src.inference.rate_limit import check_guest_chat_limit
from src.models.audit import AuditLog
from src.models.bill import Bill
from src.models.menu import MenuChoiceGroup, MenuItem
from src.models.order import Order
from src.models.restaurant import Restaurant
from src.models.sitting import TableSitting
from src.schemas.guest import WaiterModelResult
from src.services.analytics import _SCOPE  # the paid-order scope analytics uses
from src.services.bills import session_is_current
from src.services.brief import fmt_money
from src.services.choices import can_be_ordered
from src.services.narrative import numbers_grounded
from src.services.waiter_extras import kitchen_median, ready_text, sold_out_answer, wifi_text
from src.services.waiter_memory import load_history, remember
from src.services.waiter_plan import dish_serves, plan_for_group
from src.services.waiter_text import (
    SPICE_WORDS,
    allergen_list,
    asks_for_list,
    asks_own_order,
    has_allergen_claim,
    has_spelled_number,
    is_allergy_question,
    is_best_question,
    is_ready_question,
    is_spice_group,
    is_spice_question,
    is_wifi_question,
    party_size,
    say,
    separator,
    serves_phrase,
    spice_word,
    wants_mild,
)

if TYPE_CHECKING:
    import uuid

    from sqlalchemy import Select
    from sqlalchemy.ext.asyncio import AsyncSession

    from src.inference.client import InferenceClient
    from src.models.menu import MenuTranslation
    from src.models.session import GuestSession

logger = logging.getLogger(__name__)


def serves_text(lo: int | None, hi: int | None) -> str | None:
    """'2', '3-4' (en dash), or None when unknown."""
    if lo is None:
        return None
    return f"{lo}–{hi}" if hi is not None and hi != lo else str(lo)  # noqa: RUF001


def _translation(item: MenuItem, language: str, default_language: str) -> MenuTranslation | None:
    by_lang = {t.language: t for t in item.translations}
    return (
        by_lang.get(language) or by_lang.get(default_language) or next(iter(by_lang.values()), None)
    )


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
        t = _translation(item, language, default_language)
        own_serves = serves_text(item.serves_min, item.serves_max)
        # When the guest picks the heat, the dish's fixed level says nothing about their plate.
        spice_group = next(
            (g for g in item.choice_groups if is_spice_group(g.label, g.translations, g.kind)),
            None,
        )
        facts.append(
            {
                "id": str(item.id),
                "name": t.name if t else "?",
                "description": t.description if t else None,
                "category": item.category,
                "price": fmt_money(currency, item.price),
                "serves": own_serves,
                "spice": SPICE_WORDS[item.spice_level]
                if item.spice_level is not None and spice_group is None
                else None,
                "spice_choices": [
                    (c.translations or {}).get(language) or c.label
                    for c in spice_group.choices
                    if c.available
                ]
                if spice_group
                else None,
                "sizes": [
                    {
                        "label": (o.translations or {}).get(language) or o.label,
                        "price": fmt_money(currency, o.price),
                        "serves": serves_text(o.serves_min, o.serves_max) or own_serves,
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


async def seated_at(db: AsyncSession, session: GuestSession) -> uuid.UUID | None:
    """The open sitting whose party this guest belongs to, by the rules create_order uses.

    None at a table staff have not opened, for a phone from an earlier visit, and, when the
    table has a code, for one that has not entered it. Counters never have a sitting."""
    # shortcut: an idle sitting not yet lazily closed still counts; get_open_sitting would
    # close it, and the waiter must not change table state.
    sitting = await db.scalar(
        select(TableSitting).where(
            TableSitting.table_id == session.table_id, TableSitting.closed_at.is_(None)
        )
    )
    if sitting is None or session.sitting_id not in (None, sitting.id):
        return None
    if sitting.code_required and session.sitting_id != sitting.id:
        return None
    return sitting.id if await session_is_current(db, session) else None


KITCHEN_WINDOW = timedelta(days=14)
OWN_WINDOW = timedelta(days=1)


def _kitchen_orders(restaurant_id: uuid.UUID, since: datetime) -> Select:
    """(status, when the kitchen got it, bumped_at) of the venue's orders placed since `since`.

    A counter order reaches the kitchen when its bill is settled, a visit's first order when
    staff approve it, any other order when it is placed."""
    order_id = AuditLog.payload["order_id"].astext
    approved = (
        select(order_id.label("order_id"), func.min(AuditLog.created_at).label("at"))
        .where(
            AuditLog.restaurant_id == restaurant_id,
            AuditLog.event_type == "order_approved",
            AuditLog.created_at >= since,  # an approval follows its order
        )
        .group_by(order_id)
        .subquery()
    )
    return (
        select(
            Order.status,
            func.coalesce(Bill.settled_at, approved.c.at, Order.placed_at),
            Order.bumped_at,
        )
        .outerjoin(Bill, and_(Bill.id == Order.bill_id, Bill.pickup_no.is_not(None)))
        .outerjoin(approved, approved.c.order_id == cast(Order.id, Text))
        .where(Order.restaurant_id == restaurant_id, Order.placed_at >= since)
    )


async def kitchen_minutes(db: AsyncSession, restaurant_id: uuid.UUID, now: datetime) -> int | None:
    rows = await db.execute(
        _kitchen_orders(restaurant_id, now - KITCHEN_WINDOW).where(
            Order.status == "bumped",
            Order.source != "simulated",  # the simulator's kitchen time is made up
        )
    )
    seconds = [(bumped - got).total_seconds() for _, got, bumped in rows]
    return kitchen_median([s for s in seconds if s >= 0])


async def own_orders(
    db: AsyncSession, session: GuestSession, now: datetime
) -> list[tuple[str, datetime]]:
    """The whole party's orders for a seated guest: each scan of the QR is a new session, so the
    order may be on another phone. Anyone else sees only what this phone ordered."""
    sitting_id = await seated_at(db, session)
    mine = Order.sitting_id == sitting_id if sitting_id else Order.guest_session_id == session.id
    rows = await db.execute(
        _kitchen_orders(session.restaurant_id, now - OWN_WINDOW).where(
            mine, Order.voided_at.is_(None)
        )
    )
    return [(status, got) for status, got, _ in rows]


LANGUAGE_NAMES = {"en": "English", "ur": "Urdu", "ar": "Arabic"}


@dataclass
class WaiterAnswer:
    reply: str
    dishes: list[dict]  # [{"id", "name", "price", "serves", "signature"}]
    source: str  # "model" | "code"
    safety: bool = False
    private: bool = False  # may hold the Wi-Fi password: kept without words, never sent on


def _system_prompt(venue: str, language: str, facts: list[dict], group: dict | None) -> str:
    # Fixed on the server; the guest's words are only ever user messages.
    plan = (
        "The guest is ordering for a group. Group plan (JSON): "
        f"{json.dumps(group, ensure_ascii=False)}\n"
        "Suggest exactly the plan's dishes and quantities for the group size it gives.\n"
        if group
        else ""
    )
    return (
        f"You are the waiter at {venue}. Answer the guest's question about the menu in "
        f"{LANGUAGE_NAMES.get(language, 'English')}, warmly, in at most 3 short sentences "
        "meant to be spoken aloud. Use only the menu facts below. Earlier turns of this "
        "conversation may come first: 'it' or 'that' means the dish last discussed. Never "
        "invent or compute a price, size, serving size, quantity or any other number: repeat "
        "numbers exactly as written in the facts, in Latin digits. A dish's spice is none, "
        "mild, medium or hot; when spice_choices is set the guest picks one of those, otherwise "
        "null means the venue has not said, so say so and suggest asking staff. Never say a "
        "dish is safe for an allergy. Never mention any other restaurant or the software you "
        "run on. Return JSON: "
        '{"reply": "<text>", "dish_ids": ["<id from the facts>"], '
        '"topic": "menu" | "allergy_safety" | "other"} with at most 3 dish_ids.\n'
        f"{plan}"
        f"Menu facts (JSON):\n{json.dumps(facts, ensure_ascii=False)}"
    )


def _card(f: dict) -> dict:
    return {
        "id": f["id"],
        "name": f["name"],
        "price": f["price"],
        "serves": dish_serves(f),
        "signature": f["signature"],
    }


def _entry(f: dict, language: str) -> str:
    serves = dish_serves(f)
    extra = f", {serves_phrase(language, serves)}" if serves else ""
    return f"{f['name']} ({f['price']}{extra})"


def _by_id(facts: list[dict], ids: list[str]) -> dict | None:
    return next((f for f in facts if ids and f["id"] == ids[0]), None)


def _planned(f: dict) -> dict:
    """What a group quantity counts: the dish, or (no own figure) the first size with one, as
    dish_serves picks it, so the label, price and serving match the quantity."""
    if f["serves"]:
        return {"name": f["name"], "price": f["price"], "serves": f["serves"]}
    size = next(s for s in f["sizes"] if s["serves"])  # the plan only holds dishes with a figure
    name = f"{f['name']} {size['label']}"
    return {"name": name, "price": size["price"], "serves": size["serves"]}


def group_text(plan: list[tuple[dict, int]], party: int, language: str) -> str:
    dishes = separator(language).join(
        f"{q} × {p['name']} ({p['price']}, {serves_phrase(language, p['serves'])})"  # noqa: RUF001
        for p, q in ((_planned(f), q) for f, q in plan)
    )
    return say(language, "group", n=str(party), dishes=dishes)


def spice_answer(
    message: str, facts: list[dict], last_ids: list[str], language: str
) -> tuple[str, list[str]] | None:
    """From data only: a named (or just-discussed) dish's level, or the mild dishes."""
    dish = _named_dish(message, facts)
    if dish is None and wants_mild(message) and (not last_ids or asks_for_list(message)):
        mild = sorted(
            (f for f in facts if f["spice"] in ("none", "mild") or f["spice_choices"]),
            key=lambda f: (not f["signature"], not f["most_ordered"]),
        )[:3]
        if not mild:
            return say(language, "spice_no_mild"), []
        listed = separator(language).join(_entry(f, language) for f in mild)
        return say(language, "spice_mild_list", dishes=listed), [f["id"] for f in mild]
    dish = dish or _by_id(facts, last_ids)
    if dish is None:
        return None
    if dish["spice_choices"]:
        choices = separator(language).join(dish["spice_choices"])
        return say(language, "spice_choice", dish=dish["name"], choices=choices), [dish["id"]]
    if dish["spice"] is None:
        return say(language, "spice_unknown", dish=dish["name"]), [dish["id"]]
    level = spice_word(language, dish["spice"])
    return say(language, "spice_level", dish=dish["name"], level=level), [dish["id"]]


def code_answer(
    message: str,
    facts: list[dict],
    language: str,
    *,
    plan: list[tuple[dict, int]] | None = None,
    party: int | None = None,
    last_ids: list[str] | None = None,
) -> tuple[str, list[str]]:
    """When the model can't be used: the group plan, a spice answer, the best dishes, else
    ask staff."""
    if party is not None:
        if not plan:
            return say(language, "group_none"), []
        return group_text(plan, party, language), [f["id"] for f, _ in plan]
    if is_spice_question(message):
        found = spice_answer(message, facts, last_ids or [], language)
        if found:
            return found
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


def _sold_out_dish(message: str, sold_out: list[dict], facts: list[dict]) -> dict | None:
    """The sold-out dish the guest names, unless they also name an available one."""
    # Over both lists, so an available "Garlic Naan" wins over a sold-out "Naan".
    gone = _named_dish(message, facts + sold_out)
    if gone not in sold_out:
        return None
    # Without its name, so a sold-out "Garlic Naan" does not count as naming "Naan".
    rest = message.casefold().replace(gone["name"].casefold(), " ")
    return gone if _named_dish(rest, facts) is None else None


def safety_answer(
    message: str,
    facts: list[dict],
    model_ids: list[str],
    language: str,
    last_ids: list[str] | None = None,
) -> tuple[str, list[str]]:
    """Fixed text; the dish and its allergens come from data, never from the model."""
    dish = _named_dish(message, facts)
    if dish is None and model_ids:
        dish = next(f for f in facts if f["id"] == model_ids[0])
    if dish is None:
        dish = _by_id(facts, last_ids or [])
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
    history = await load_history(str(session.id))
    result = await _answer(
        inference=inference, db=db, session=session, message=message, history=history
    )
    # Allergy and Wi-Fi exchanges keep only their dish ids: their words stay out of memory.
    blank = result.safety or result.private
    await remember(
        str(session.id),
        {
            "q": "" if blank else message,
            "a": "" if blank else result.reply,
            "ids": [d["id"] for d in result.dishes],
            "safety": result.safety,
            "private": result.private,
        },
    )
    return result


async def _answer(
    *,
    inference: InferenceClient | None,
    db: AsyncSession,
    session: GuestSession,
    message: str,
    history: list[dict],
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
                .where(
                    MenuItem.restaurant_id == restaurant.id,
                    MenuItem.deleted_at.is_(None),
                    MenuItem.held.is_(False),
                )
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
    # Never in the facts: only their names are matched, for "do you have the ...?".
    sold_out = [
        {"id": str(i.id), "name": t.name, "category": i.category}
        for i in items
        if not (i.available and can_be_ordered(i))
        and (t := _translation(i, language, restaurant.default_language))
    ]

    last_ids = next((h["ids"] for h in reversed(history) if h["ids"]), [])
    # "Does the karahi serve 2 people?" is about that dish, not a group.
    party = party_size(message) if _named_dish(message, facts) is None else None
    plan = plan_for_group(facts, party, mild_only=wants_mild(message)) if party else []
    group = (
        {
            "party": party,
            "dishes": [
                {"id": f["id"], "qty": q, **_planned(f)}  # name, price, serves the qty counts
                for f, q in plan
            ],
        }
        if plan
        else None
    )

    def answer(reply: str, ids: list[str], source: str, safety: bool = False) -> WaiterAnswer:
        return WaiterAnswer(reply, [cards[i] for i in ids], source, safety)

    def fallback() -> WaiterAnswer:
        return answer(
            *code_answer(message, facts, language, plan=plan, party=party, last_ids=last_ids),
            "code",
        )

    gone = _sold_out_dish(message, sold_out, facts)
    # Allergy questions never reach the model.
    if is_allergy_question(message):
        # A sold-out dish is not in the facts: with none to pick from, neither the dish discussed
        # before nor one with a shorter name ("Naan" in "Garlic Naan") can answer for it.
        known = facts if gone is None else []
        return answer(*safety_answer(message, known, [], language, last_ids), "code", True)
    # Nor do Wi-Fi, ready-time and sold-out questions: code fills in the values.
    if is_wifi_question(message):
        reply = wifi_text(
            language,
            seated=await seated_at(db, session) is not None,
            name=restaurant.wifi_name,
            password=restaurant.wifi_password,
        )
        return WaiterAnswer(reply, [], "code", private=True)
    # "How long does the karahi take?" is about the dish; "is my karahi ready?" about their order.
    if is_ready_question(message) and (
        asks_own_order(message) or _named_dish(message, facts + sold_out) is None
    ):
        now = datetime.now(UTC)
        orders = await own_orders(db, session, now)
        usual = await kitchen_minutes(db, restaurant.id, now)
        return answer(ready_text(language, orders, usual, now), [], "code")
    if gone is not None:
        return answer(*sold_out_answer(language, gone, facts), "code")
    if party is not None and not plan:  # nothing to plan from: the model would guess quantities
        return fallback()
    # Spice levels are data: the model never states one.
    if party is None and is_spice_question(message):
        found = spice_answer(message, facts, last_ids, language)
        if found:
            return answer(*found, "code")

    out: WaiterModelResult | None = None
    metrics: dict | None = None
    try:
        await check_guest_chat_limit(str(session.id))  # still counted; over it, code answers
        if inference is None:
            raise ValueError("no model client")
        result, metrics = await inference.chat(
            [
                {
                    "role": "system",
                    "content": _system_prompt(restaurant.name, language, facts, group),
                },
                *(
                    m
                    for h in history
                    if not h["safety"] and not h.get("private")  # older entries lack the key
                    for m in (
                        {"role": "user", "content": h["q"]},
                        {"role": "assistant", "content": h["a"]},
                    )
                ),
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
        return fallback()
    ids = list(dict.fromkeys(i for i in out.dish_ids if i in cards))[:3]
    if plan:
        ids = [f["id"] for f, _ in plan]  # code chose the dishes
    if out.topic == "allergy_safety":
        return answer(*safety_answer(message, facts, ids, language, last_ids), "code", True)
    if has_allergen_claim(out.reply):  # only data may say what a dish contains or lacks
        return answer(*safety_answer(message, facts, ids, language, last_ids), "code", True)
    # Dish ids are UUIDs: their digits are not facts the reply may repeat. A group reply may
    # use only the plan's numbers: a menu figure elsewhere is no quantity for this group.
    grounding = (
        [{k: v for k, v in d.items() if k != "id"} for d in group["dishes"]] + [{"party": party}]
        if group
        else [{k: v for k, v in f.items() if k != "id"} for f in facts]
    )
    if has_spelled_number(out.reply) or not numbers_grounded(out.reply, grounding):
        return fallback()
    return answer(out.reply, ids, "model")
