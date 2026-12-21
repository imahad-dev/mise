"""The waiter's memory of a visit: the last few exchanges, kept in Redis for 2 hours.

Allergy and Wi-Fi exchanges are stored without their words (only the dish ids, to resolve "it"),
and the caller never sends them to the model.
"""

from __future__ import annotations

import json
import logging

from src.redis_client import redis_client

logger = logging.getLogger(__name__)

KEEP = 3
TTL_SECONDS = 2 * 60 * 60


def _key(session_id: str) -> str:
    return f"waiter:hist:{session_id}"


async def load_history(session_id: str) -> list[dict]:
    try:
        raw = await redis_client.lrange(_key(session_id), -KEEP, -1)
        return [json.loads(r) for r in raw]
    except Exception:  # memory is a nicety: the guest still gets an answer
        logger.info("waiter memory unavailable")
        return []


async def remember(session_id: str, exchange: dict) -> None:
    key = _key(session_id)
    try:
        await redis_client.rpush(key, json.dumps(exchange, ensure_ascii=False))
        await redis_client.ltrim(key, -KEEP, -1)
        await redis_client.expire(key, TTL_SECONDS)
    except Exception:
        logger.info("waiter memory not saved")
