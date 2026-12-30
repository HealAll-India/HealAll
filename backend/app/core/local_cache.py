"""A small cache in the server's own memory, for data every member may share.

Unlike ``core/cache.py`` it needs no Redis: each API instance keeps its own
copy, so a value cleared on one instance can live on another until its time is
up. Only use it where being ``ttl_seconds`` late is fine.
"""

from __future__ import annotations

import time
from collections import OrderedDict
from collections.abc import Awaitable, Callable, Hashable
from typing import Any


class LocalCache:
    """Keeps up to ``max_entries`` values for ``ttl_seconds``, dropping the least recently used."""

    def __init__(self, ttl_seconds: float, max_entries: int) -> None:
        self._ttl = ttl_seconds
        self._max = max_entries
        self._entries: OrderedDict[Hashable, tuple[float, Any]] = OrderedDict()
        self._cleared = 0

    @staticmethod
    def _now() -> float:
        # The wall clock on purpose: Lambda freezes an idle instance, and a
        # monotonic clock may not count the time it spent frozen.
        return time.time()

    async def get_or_load(self, key: Hashable, load: Callable[[], Awaitable[Any]]) -> Any:
        """The kept value, or a fresh one from ``load``. An error in ``load`` is not kept."""
        entry = self._entries.get(key)
        if entry is not None:
            kept_at, value = entry
            if 0 <= self._now() - kept_at < self._ttl:
                self._entries.move_to_end(key)
                return value
            del self._entries[key]

        cleared = self._cleared
        started = self._now()
        value = await load()
        # Cleared while loading: what was read may be older than the change
        # that cleared it, so answer with it once but don't keep it.
        if cleared == self._cleared:
            self._entries[key] = (started, value)
            self._entries.move_to_end(key)
            while len(self._entries) > self._max:
                self._entries.popitem(last=False)
        return value

    def clear(self) -> None:
        self._entries.clear()
        self._cleared += 1
