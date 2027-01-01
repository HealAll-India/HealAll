"""Lightweight async Redis cache wrapper used by best-effort public reads.

A Redis outage must NOT take down the public landing page. Every helper
in here degrades to this instance's own memory, or to a miss, on any
client error, and write failures are swallowed. Keys are namespaced by caller and
should be versioned so a schema change can invalidate by bumping the
version without writing a migration.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Awaitable, Callable
from typing import Any

import redis.asyncio as redis

from app.core.config import get_settings
from app.core.local_cache import LocalCache

logger = logging.getLogger(__name__)

_settings = get_settings()
_client: redis.Redis = redis.from_url(
    _settings.REDIS_URL,
    encoding="utf-8",
    decode_responses=True,
    # Sub-second socket timeouts so a degraded Redis cannot stall a public
    # request — the try/except in get_or_set falls back to the producer
    # immediately on TimeoutError instead of waiting on a hung socket.
    socket_connect_timeout=0.5,
    socket_timeout=0.5,
)

# While Redis is away each API instance keeps its own copies, one cache per
# lifetime. Everything get_or_set holds is public, so any visitor may share it.
_local: dict[int, LocalCache] = {}


def _local_cache(ttl_seconds: int) -> LocalCache:
    return _local.setdefault(ttl_seconds, LocalCache(ttl_seconds, max_entries=200))


async def get_or_set(
    key: str,
    ttl_seconds: int,
    producer: Callable[[], Awaitable[Any]],
) -> Any:
    """Return cached value or compute via ``producer`` and cache it.

    ``producer`` must return JSON-serialisable data (UUIDs and datetimes
    are stringified via ``default=str``). On any Redis error the cache
    is treated as a miss and this instance's own memory is used for the same
    ``ttl_seconds`` — the caller is never surfaced a Redis failure.
    """
    try:
        cached = await _client.get(key)
        if cached is not None:
            return json.loads(cached)
    except Exception as exc:  # noqa: BLE001
        logger.warning("cache: GET %s failed (%s); using this instance's memory", key, exc)
        return await _local_cache(ttl_seconds).get_or_load(key, producer)

    value = await producer()

    try:
        await _client.set(key, json.dumps(value, default=str), ex=ttl_seconds)
    except Exception as exc:  # noqa: BLE001
        logger.warning("cache: SET %s failed (%s); ignoring", key, exc)

    return value


# ---------------------------------------------------------------------------
# Single-use token helpers (used by the Google OAuth nonce flow)
# ---------------------------------------------------------------------------


async def set_single_use(key: str, ttl_seconds: int) -> bool:
    """Store a presence marker for ``key`` with a TTL. Returns True on success.

    Used to register a server-issued one-time token (e.g. a Google OAuth
    nonce). On Redis error returns False so the caller can decide how to
    degrade — it never raises.
    """
    try:
        await _client.set(key, "1", ex=ttl_seconds)
        return True
    except Exception as exc:  # noqa: BLE001
        logger.warning("cache: set_single_use %s failed (%s)", key, exc)
        return False


async def consume_single_use(key: str) -> bool | None:
    """Atomically delete ``key`` and report whether it existed.

    Returns:
        True  — the key existed and was just consumed (valid, unexpired).
        False — the key was absent (never issued, already used, or expired).
        None  — Redis was unreachable; the caller must decide how to degrade.

    Uses GETDEL when available (atomic single-use) and falls back to a
    pipelined GET+DEL on older Redis servers.
    """
    try:
        try:
            existed = await _client.getdel(key)
        except Exception:  # noqa: BLE001 — GETDEL unsupported (<6.2): fall back
            async with _client.pipeline(transaction=True) as pipe:
                pipe.get(key)
                pipe.delete(key)
                existed, _ = await pipe.execute()
        return existed is not None
    except Exception as exc:  # noqa: BLE001
        logger.warning("cache: consume_single_use %s failed (%s)", key, exc)
        return None


# ---------------------------------------------------------------------------
# Fixed-window counter (used by per-moderator AI triage rate limiting)
# ---------------------------------------------------------------------------


async def incr_with_ttl(key: str, ttl_seconds: int) -> int | None:
    """Increment ``key`` and set its TTL on first use. Returns the new count.

    Returns None when Redis is unreachable so the caller can fall back; it
    never raises.
    """
    try:
        async with _client.pipeline(transaction=True) as pipe:
            # SET NX EX first so the window always has a TTL (works on Redis < 7).
            pipe.set(key, 0, ex=ttl_seconds, nx=True)
            pipe.incr(key)
            _, count = await pipe.execute()
        return int(count)
    except Exception as exc:  # noqa: BLE001
        logger.warning("cache: incr_with_ttl %s failed (%s)", key, exc)
        return None
