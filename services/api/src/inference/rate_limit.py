"""Redis-backed rate limiting for inference calls.

Two limiters:
- Global RPM: sliding-window counter keyed by minute
- Per-guest session: simple counter with session-lifetime TTL
"""

from __future__ import annotations

import time
from datetime import UTC, datetime
from urllib.parse import urlsplit

from fastapi import HTTPException, status

from src.config import settings
from src.inference.providers import get_preset
from src.redis_client import redis_client


async def check_global_rate_limit() -> None:
    """Enforce global requests-per-minute limit via Redis INCR + EXPIRE.

    Raises 429 if the configured RPM ceiling is exceeded.
    """
    if settings.llm_global_rpm <= 0:
        return  # unlimited

    window_key = f"mise:llm:rpm:{int(time.time()) // 60}"
    count = await redis_client.incr(window_key)
    if count == 1:
        await redis_client.expire(window_key, 120)  # 2-min TTL for clock skew safety

    if count > settings.llm_global_rpm:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Global inference rate limit exceeded. Please retry shortly.",
        )


async def check_guest_chat_limit(session_id: str) -> None:
    """Enforce per-guest-session message cap.

    Raises 429 if the guest has exhausted their chat allowance.
    """
    if settings.guest_chat_limit <= 0:
        return  # unlimited

    counter_key = f"mise:chat:session:{session_id}"
    count = await redis_client.incr(counter_key)
    if count == 1:
        # 4-hour TTL matches session lifetime
        await redis_client.expire(counter_key, 4 * 3600)

    if count > settings.guest_chat_limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Chat message limit reached for this session.",
        )


def _is_uncapped(base_url: str) -> bool:
    """The mock and local servers cost nothing. Decided per address: the vision model may be
    remote while the text model is local."""
    if settings.llm_provider == "mock" or urlsplit(base_url).hostname in ("localhost", "127.0.0.1"):
        return True
    same_server = base_url.rstrip("/") == settings.llm_base_url.rstrip("/")
    return same_server and get_preset(settings.llm_preset).is_local


async def check_daily_request_cap(base_url: str) -> None:
    """Count one request to the server at `base_url` against today's cap.

    Raises 503 (ai_unavailable) if the daily cap is exceeded.
    """
    if _is_uncapped(base_url):
        return

    if settings.llm_daily_request_cap <= 0:
        return

    today_str = datetime.now(UTC).strftime("%Y-%m-%d")
    day_key = f"mise:llm:daily_cap:{today_str}"
    count = await redis_client.incr(day_key)
    if count == 1:
        await redis_client.expire(day_key, 172800)  # 48 hours for rollover safety

    if count > settings.llm_daily_request_cap:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="ai_unavailable",
        )


async def get_daily_cap_remaining() -> int | None:
    """Return remaining daily inference requests or None if unlimited/local."""
    if _is_uncapped(settings.llm_base_url) and _is_uncapped(settings.vlm_base_url):
        return None

    if settings.llm_daily_request_cap <= 0:
        return None

    today_str = datetime.now(UTC).strftime("%Y-%m-%d")
    day_key = f"mise:llm:daily_cap:{today_str}"
    val = await redis_client.get(day_key)
    count = int(val) if val else 0
    return max(0, settings.llm_daily_request_cap - count)
