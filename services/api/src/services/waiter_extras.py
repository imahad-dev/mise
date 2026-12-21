"""Wi-Fi, ready-time and sold-out answers: values filled in by code, never by the model."""

from __future__ import annotations

import statistics
from typing import TYPE_CHECKING

from src.services.waiter_text import say, separator

if TYPE_CHECKING:
    from datetime import datetime

MIN_ORDERS = 10  # below this, the venue's history is too thin to quote a usual time


def wifi_text(language: str, *, seated: bool, name: str | None, password: str | None) -> str:
    if not seated:
        return say(language, "wifi_ask_staff")
    if not name:
        return say(language, "wifi_none")
    if not password:
        return say(language, "wifi_open", name=name)
    return say(language, "wifi", name=name, password=password)


def kitchen_median(seconds: list[float]) -> int | None:
    """Seconds from getting an order to done -> the usual minutes, to the nearest 5 (at least 5)."""
    if len(seconds) < MIN_ORDERS:
        return None
    minutes = statistics.median(seconds) / 60
    return max(5, int(5 * round(minutes / 5)))


def ready_text(
    language: str, orders: list[tuple[str, datetime]], usual: int | None, now: datetime
) -> str:
    """`orders`: (status, when the kitchen got it) of the guest's own orders that are not voided.

    The time only counts for `placed` orders: before that the kitchen has not got it yet."""
    cooking = [at for status, at in orders if status == "placed"]
    if cooking:
        n = str(max(1, int((now - min(cooking)).total_seconds() // 60)))
        if usual is None:
            return say(language, "ready_cooking_plain", n=n)
        return say(language, "ready_cooking", n=n, m=str(usual))
    statuses = {status for status, _ in orders}
    if "awaiting_payment" in statuses:
        return say(language, "ready_pay")
    if "pending_approval" in statuses:
        return say(language, "ready_waiting")
    if "bumped" in statuses:
        return say(language, "ready_done")
    return say(language, "ready_none")


def sold_out_answer(language: str, dish: dict, facts: list[dict]) -> tuple[str, list[str]]:
    """`dish` is sold out; up to 2 available dishes of its category, in menu order."""
    alts = [f for f in facts if f["category"] == dish["category"]][:2]
    reply = say(language, "sold_out", dish=dish["name"])
    if alts:
        names = separator(language).join(f["name"] for f in alts)
        reply += " " + say(language, "sold_out_alts", dishes=names)
    return reply, [f["id"] for f in alts]
