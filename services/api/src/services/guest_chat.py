"""Guest chat service — LLM-powered menu assistant.

Builds context from the restaurant menu (never the guest's allergen profile), calls LLM,
validates structured response, records metrics.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import TYPE_CHECKING

from sqlalchemy import select, text
from sqlalchemy.orm import selectinload

from src.inference.metrics import record_metrics
from src.inference.rate_limit import check_guest_chat_limit
from src.models.menu import MenuChoiceGroup, MenuItem
from src.schemas.guest import AIChatResult
from src.services.analytics import _SCOPE  # the paid-order scope analytics uses
from src.services.brief import fmt_money
from src.services.choices import can_be_ordered

if TYPE_CHECKING:
    import uuid

    from sqlalchemy.ext.asyncio import AsyncSession

    from src.inference.client import InferenceClient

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


async def handle_guest_chat(
    *,
    inference: InferenceClient,
    db: AsyncSession,
    restaurant_id: uuid.UUID,
    session_id: uuid.UUID,
    message: str,
) -> dict:
    """Process a guest chat message and return AI response.

    Privacy: the guest's allergen and dietary profile is never sent to the model. Allergen
    safety is shown by the deterministic allergen filter, not by the chat.

    Returns dict with 'reply' and 'suggested_items'.
    """
    # Enforce per-session rate limit
    await check_guest_chat_limit(str(session_id))

    # Fetch menu for context
    stmt = (
        select(MenuItem)
        .options(
            selectinload(MenuItem.translations),
            selectinload(MenuItem.choice_groups).selectinload(MenuChoiceGroup.choices),
        )
        .where(
            MenuItem.restaurant_id == restaurant_id,
            MenuItem.deleted_at.is_(None),
        )
        .order_by(MenuItem.sort_order)
    )
    res = await db.execute(stmt)
    items = list(res.scalars().all())

    # phase 1b: the assistant answers in English; only its labels are translated
    menu_context = _build_menu_context(items, "en")

    system_prompt = (
        f"You are a friendly restaurant menu assistant. "
        "Respond in English. "
        "Never claim a dish is safe for an allergy; tell the guest to use the menu's "
        "allergen filter and to confirm with staff.\n\n"
        f"Current menu:\n{menu_context}\n\n"
        f"Return a JSON object with 'reply' (string) and "
        f"'suggested_items' (array of objects with 'name' and 'reason')."
    )

    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": message},
    ]

    result, metrics = await inference.chat(
        messages,
        schema=AIChatResult,
        response_format={"type": "json_object"},
    )

    # Record metrics
    await record_metrics(db, metrics)

    # Normalize result
    if isinstance(result, dict):
        return {
            "reply": result.get("reply", ""),
            "suggested_items": result.get("suggested_items", []),
        }
    return result.model_dump()
