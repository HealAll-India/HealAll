"""The in-memory cache: how long it keeps a value, how many, and what clears it."""

import pytest

from app.core.local_cache import LocalCache


class Source:
    """Counts how often the slow read behind the cache happens."""

    def __init__(self) -> None:
        self.reads = 0

    async def read(self) -> int:
        self.reads += 1
        return self.reads


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    now = [1000.0]
    monkeypatch.setattr("app.core.local_cache.time.time", lambda: now[0])
    return now


async def test_keeps_a_value_until_its_time_is_up(clock: list[float]):
    cache, source = LocalCache(60, 10), Source()
    assert await cache.get_or_load("a", source.read) == 1
    clock[0] += 59
    assert await cache.get_or_load("a", source.read) == 1
    clock[0] += 1
    assert await cache.get_or_load("a", source.read) == 2


async def test_a_clock_set_back_does_not_keep_a_value_for_longer(clock: list[float]):
    cache, source = LocalCache(60, 10), Source()
    await cache.get_or_load("a", source.read)
    clock[0] -= 3600
    assert await cache.get_or_load("a", source.read) == 2


async def test_drops_the_least_recently_used_when_full(clock: list[float]):
    cache, source = LocalCache(60, 2), Source()
    await cache.get_or_load("a", source.read)
    await cache.get_or_load("b", source.read)
    await cache.get_or_load("a", source.read)
    await cache.get_or_load("c", source.read)
    assert source.reads == 3
    await cache.get_or_load("a", source.read)
    assert source.reads == 3
    await cache.get_or_load("b", source.read)
    assert source.reads == 4


async def test_a_value_read_while_the_cache_was_cleared_is_not_kept(clock: list[float]):
    cache, source = LocalCache(60, 10), Source()

    async def read_then_someone_hides() -> str:
        cache.clear()
        return "from before they hid"

    assert await cache.get_or_load("a", read_then_someone_hides) == "from before they hid"
    assert await cache.get_or_load("a", source.read) == 1


async def test_an_error_is_not_kept(clock: list[float]):
    cache, source = LocalCache(60, 10), Source()

    async def fail() -> None:
        raise RuntimeError("database away")

    with pytest.raises(RuntimeError):
        await cache.get_or_load("a", fail)
    assert await cache.get_or_load("a", source.read) == 1


async def test_public_reads_use_this_servers_memory_while_redis_is_away(monkeypatch):
    from app.core import cache

    class Gone:
        async def get(self, _key):
            raise ConnectionError("no such host")

    monkeypatch.setattr(cache, "_client", Gone())
    monkeypatch.setattr(cache, "_local", {})
    loads = []

    async def load():
        loads.append(1)
        return {"helped": len(loads)}

    assert await cache.get_or_set("public:test", 30, load) == {"helped": 1}
    assert await cache.get_or_set("public:test", 30, load) == {"helped": 1}
    assert len(loads) == 1
