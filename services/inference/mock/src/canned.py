"""Canned responses for the mock inference server."""

import json
import re

MENU_ANALYSIS = {
    "dish": "Margherita Pizza",
    "category": "primi",
    "allergens": ["gluten", "milk"],
    "is_vegetarian": True,
    "is_vegan": False,
    "is_gluten_free": False,
    "estimated_cost_eur": 3.50,
    "suggested_price_eur": 12.00,
}

TRANSLATION = {
    "language": "ur",
    "name": "پیزا مارگریٹا",
    "description": "ٹماٹر، موزاریلا اور تازہ تلسی کے ساتھ کلاسک پیزا",
}

DAILY_BRIEF = {
    "date": "2026-10-11",
    "summary": "Steady trade expected. Keep prep in line with the forecast and watch the slowest dishes.",
    "actions": [
        {"type": "prep", "item": "Tiramisu", "reason": "High demand predicted"},
        {"type": "promote", "item": "House Wine", "reason": "Low margin, needs push"},
    ],
}

GUEST_CHAT = {
    "reply": "The Margherita Pizza is a great choice! It's vegetarian and made with fresh mozzarella and basil. Would you like to add it to your order?",
    "suggested_items": [
        {"name": "Margherita Pizza", "reason": "Matches your preferences"},
        {"name": "Bruschetta", "reason": "Popular starter"},
    ],
}

MENU_INGEST = {
    "items": [
        {
            "name": "Margherita Pizza",
            "description": "Classic pizza with tomato, mozzarella and fresh basil",
            "category": "primi",
            "price": 12.00,
            "unit_cost": 3.50,
            "ingredients": ["flour", "tomato", "mozzarella", "basil", "olive oil"],
            "allergens": ["gluten", "milk"],
            "is_vegetarian": True,
            "is_vegan": False,
            "is_gluten_free": False,
        }
    ],
}

SIMULATE = {
    "scenario": "weekend_rush",
    "predicted_covers": 85,
    "predicted_revenue_eur": 2550.00,
    "recommendations": [
        {"action": "increase_prep", "item": "Tiramisu", "quantity": 20},
        {"action": "staff_up", "shift": "evening", "extra_staff": 1},
    ],
}


_WAITER_SAYS = {
    "en": ("Our {name} is the kitchen's signature.", "The {name} serves {serves}."),
    "ur": ("ہماری خاص ڈش {name} ہے۔", "{name} {serves} افراد کے لیے کافی ہے۔"),
    "ar": ("طبقنا المميز هو {name}.", "{name} يكفي {serves}."),
}
_SERVES_Q = re.compile(r"how many|serves|people|feed|کتنے|افراد|أشخاص|يكفي", re.IGNORECASE)
_SPICE_Q = re.compile(
    r"spic|hot(?!\s+(drinks?|tea|chai|coffee|chocolate|water)\b)|mild|تیکھ|مرچ|حار|خفيف",
    re.IGNORECASE,
)
_SPICE_SAYS = {  # mirrors services/api/src/services/waiter_text.py
    "en": (
        "{name} is {level}.",
        {"none": "not spicy", "mild": "mildly spicy", "medium": "medium spicy", "hot": "hot"},
    ),
    "ur": (
        "{name} {level} ہے۔",
        {
            "none": "تیکھا نہیں",
            "mild": "ہلکا تیکھا",
            "medium": "درمیانہ تیکھا",
            "hot": "کافی تیکھا",
        },
    ),
    "ar": (
        "{name} {level}.",
        {"none": "غير حار", "mild": "حار قليلاً", "medium": "متوسط الحرارة", "hot": "حار"},
    ),
}
_GROUP_SAYS = {
    "en": "For {n} people: {dishes}.",
    "ur": "{n} افراد کے لیے: {dishes}۔",
    "ar": "لـ{n} أشخاص: {dishes}.",
}
_SEP = {"en": ", ", "ur": "، ", "ar": "، "}


def waiter_reply(messages: list) -> dict:
    """Canned waiter answers built from the facts the API sent, so every number is grounded."""
    system = next(m["content"] for m in messages if m.get("role") == "system")
    question = next((m["content"] for m in reversed(messages) if m.get("role") == "user"), "")
    head, _, tail = system.partition("Menu facts (JSON):")
    try:
        facts = json.loads(tail)
        # Only the fixed prompt text names the language, never a dish description.
        lang = "ar" if " in Arabic" in head else "ur" if " in Urdu" in head else "en"
        if "invent a number" in question.lower():  # hook for a reply the API must replace
            return {"reply": "Our dishes feed 99 people.", "dish_ids": [], "topic": "menu"}
        group = re.search(r"Group plan \(JSON\): (.*)\n", head)
        if group:
            plan = json.loads(group.group(1))
            dishes = _SEP[lang].join(f"{d['qty']} × {d['name']}" for d in plan["dishes"])
            return {
                "reply": _GROUP_SAYS[lang].format(n=plan["party"], dishes=dishes),
                "dish_ids": [d["id"] for d in plan["dishes"]],
                "topic": "menu",
            }
        if _SPICE_Q.search(question):
            earlier = " ".join(m["content"] for m in messages if m.get("role") == "assistant")
            named = [f for f in facts if f["name"] in question] or [
                f for f in facts if f["name"] in earlier
            ]
            dish = named[0] if named else next((f for f in facts if f["signature"]), None)
            if dish and dish.get("spice"):
                text, levels = _SPICE_SAYS[lang]
                reply = text.format(name=dish["name"], level=levels[dish["spice"]])
                return {"reply": reply, "dish_ids": [dish["id"]], "topic": "menu"}
        dish = next((f for f in facts if f["signature"]), facts[0] if facts else None)
        if dish is None:
            raise ValueError("no dishes")
        serves = dish["serves"] or next((s["serves"] for s in dish["sizes"] if s["serves"]), None)
        best, size = _WAITER_SAYS[lang]
        if _SERVES_Q.search(question) and serves:
            if lang == "ur" and serves == "1":
                size = size.replace("افراد", "فرد")  # Urdu singular for one person
            reply = size.format(name=dish["name"], serves=serves)
        else:
            reply = best.format(name=dish["name"])
        return {"reply": reply, "dish_ids": [dish["id"]], "topic": "menu"}
    except (ValueError, KeyError, TypeError, StopIteration):  # bad or empty facts: never a 500
        return {"reply": "Please ask a member of staff.", "dish_ids": [], "topic": "other"}


def get_canned_response(model: str, messages: list | None = None) -> dict:
    """Return a canned response based on model name and message content.

    Routes by inspecting the system prompt or last user message for keywords.
    """
    # Check message content for more specific routing
    if messages:
        system = next((m.get("content", "") for m in messages if m.get("role") == "system"), "")
        if isinstance(system, str) and "Menu facts (JSON):" in system:
            return waiter_reply(messages)
        all_text = " ".join(
            m.get("content", "") if isinstance(m.get("content"), str) else "" for m in messages
        ).lower()

        if "chat" in all_text or "recommend" in all_text or "suggest" in all_text:
            return GUEST_CHAT
        if "ingest" in all_text or "menu photo" in all_text or "analyze" in all_text:
            return MENU_INGEST
        if "simulate" in all_text or "forecast" in all_text:
            return SIMULATE
        if "brief" in all_text or "daily" in all_text:
            return DAILY_BRIEF

    # Fallback: route by model name
    if "vlm" in model or "vision" in model:
        return MENU_ANALYSIS
    if "translate" in model:
        return TRANSLATION
    return DAILY_BRIEF
