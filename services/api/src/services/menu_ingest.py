"""Menu ingest service — VLM-powered menu photo analysis.

Orchestrates: image → VLM call → parse structured JSON → create MenuItems + Translations.
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from fastapi import HTTPException, status
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from src.inference.metrics import record_metrics
from src.models.audit import AuditLog
from src.models.menu import MenuChoiceGroup, MenuItem, MenuTranslation
from src.schemas.owner import AIMenuIngestResult

if TYPE_CHECKING:
    import uuid

    from sqlalchemy.ext.asyncio import AsyncSession

    from src.inference.client import InferenceClient

logger = logging.getLogger(__name__)

_INGEST_SYSTEM_PROMPT = (
    "You are a restaurant menu analysis assistant. "
    "Analyze the provided menu image and extract structured data for each dish. "
    "Return a JSON object with an 'items' array. Each item must have: "
    "name (string), description (string or null), category (string), "
    "price (number), unit_cost (number, estimate if unknown), "
    "ingredients (string array), allergens (string array from EU-14: "
    "gluten, milk, eggs, fish, crustaceans, molluscs, tree_nuts, peanuts, "
    "soy, celery, mustard, sesame, sulphites, lupin), "
    "is_vegetarian (bool), is_vegan (bool), is_gluten_free (bool)."
)


async def ingest_menu_from_image(
    *,
    inference: InferenceClient,
    db: AsyncSession,
    restaurant_id: uuid.UUID,
    image_url: str,
    language: str,
    user_id: uuid.UUID,
) -> list[MenuItem]:
    """Analyze a menu image via VLM and create menu items, held until the owner checks them.

    Returns the list of created MenuItem objects with translations loaded.
    """
    messages = [
        {"role": "system", "content": _INGEST_SYSTEM_PROMPT},
        {
            "role": "user",
            "content": [
                {"type": "text", "text": f"Analyze this menu photo. Language: {language}"},
                {"type": "image_url", "image_url": {"url": image_url}},
            ],
        },
    ]

    try:
        result, metrics = await inference.vision(messages, schema=AIMenuIngestResult)
        # The client hands back the raw answer when it fails the schema twice: refuse it here.
        parsed_items = AIMenuIngestResult.model_validate(result).items
    except (ValidationError, ValueError) as e:
        logger.warning("Menu photo not read: %s", type(e).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="ai_unavailable"
        ) from e

    created_items: list[MenuItem] = []
    for parsed in parsed_items:
        menu_item = MenuItem(
            restaurant_id=restaurant_id,
            category=parsed.category,
            price=parsed.price,
            unit_cost=parsed.unit_cost,
            ingredients=parsed.ingredients,
            allergens=parsed.allergens,
            is_vegetarian=parsed.is_vegetarian,
            is_vegan=parsed.is_vegan,
            is_gluten_free=parsed.is_gluten_free,
            allergen_verified=False,
            dietary_verified=False,
            held=True,
        )
        db.add(menu_item)
        await db.flush()

        translation = MenuTranslation(
            menu_item_id=menu_item.id,
            language=language,
            name=parsed.name,
            description=parsed.description,
        )
        db.add(translation)
        created_items.append(menu_item)

    # Audit log
    audit = AuditLog(
        restaurant_id=restaurant_id,
        event_type="ai_menu_ingest",
        actor=f"user:{user_id}",
        payload={
            "image_url": image_url,
            "language": language,
            "items_created": len(created_items),
        },
    )
    db.add(audit)
    await db.commit()

    # Record metrics after commit
    await record_metrics(db, metrics)

    # Re-fetch with translations loaded
    item_ids = [item.id for item in created_items]
    stmt = (
        select(MenuItem)
        .options(
            selectinload(MenuItem.translations),
            selectinload(MenuItem.options),
            selectinload(MenuItem.choice_groups).selectinload(MenuChoiceGroup.choices),
        )
        .where(MenuItem.id.in_(item_ids))
        .order_by(MenuItem.sort_order)
    )
    res = await db.execute(stmt)
    return list(res.scalars().all())
