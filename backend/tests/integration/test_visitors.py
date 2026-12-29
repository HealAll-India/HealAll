"""The visitor count: totals only, once a day per browser, for HealAll's own website."""

from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime

import pytest
import redis.asyncio as redis
from httpx import AsyncClient, Response
from sqlalchemy import inspect, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import Request

from app.core.config import get_settings
from app.core.limiter import client_network
from app.models.usage import DailyVisitors
from app.services import usage_service
from app.services.usage_service import india_day

SITE = {"Origin": get_settings().allowed_origins[0]}

Visit = Callable[..., Awaitable[Response]]


@pytest.fixture(autouse=True)
async def _fresh_stats():
    """The stats are cached for 30 seconds; start each test without them."""
    client = redis.from_url(get_settings().REDIS_URL)
    try:
        await client.delete("public:stats:v2")
    except redis.RedisError:
        pass  # No Redis: nothing is cached either.
    finally:
        await client.aclose()


@pytest.fixture
def today(monkeypatch: pytest.MonkeyPatch) -> Callable[[date], None]:
    def set_day(day: date) -> None:
        monkeypatch.setattr(usage_service, "india_day", lambda: day)

    return set_day


@pytest.fixture
def visit(client: AsyncClient) -> Visit:
    """A visit from its own network, so the rate limit doesn't join them up."""
    networks = iter(range(1, 250))

    async def send(first: bool, ip: str | None = None, headers: dict[str, str] | None = None) -> Response:
        return await client.post(
            f"/v1/public/visits?first={str(first).lower()}",
            headers={"cf-connecting-ip": ip or f"203.0.113.{next(networks)}", **(SITE if headers is None else headers)},
        )

    return send


async def _rows(db: AsyncSession) -> dict[date, tuple[int, int]]:
    rows = await db.scalars(select(DailyVisitors).execution_options(populate_existing=True))
    return {row.day: (row.visitors, row.new_visitors) for row in rows}


def test_the_day_turns_at_midnight_in_india():
    assert india_day(datetime(2026, 12, 29, 18, 29, tzinfo=UTC)) == date(2026, 12, 29)
    assert india_day(datetime(2026, 12, 29, 18, 30, tzinfo=UTC)) == date(2026, 12, 30)


async def test_stats_before_anyone_is_counted(client: AsyncClient, db_session: AsyncSession):
    stats = (await client.get("/v1/public/stats")).json()
    assert (stats["visitors_today"], stats["visitors_all_time"], stats["visitors_since"]) == (0, 0, None)


async def test_counts_today_and_all_time(client: AsyncClient, db_session: AsyncSession, visit: Visit, today):
    today(date(2026, 12, 29))
    for first in (True, True, False):
        assert (await visit(first)).status_code == 204
    today(date(2026, 12, 30))
    for first in (False, True):
        assert (await visit(first)).status_code == 204

    assert await _rows(db_session) == {date(2026, 12, 29): (3, 2), date(2026, 12, 30): (2, 1)}
    stats = (await client.get("/v1/public/stats")).json()
    assert stats["visitors_day"] == "2026-12-30"
    assert stats["visitors_today"] == 2
    assert stats["visitors_all_time"] == 3
    assert stats["visitors_since"] == "2026-12-29"


async def test_a_day_with_no_visits_yet_shows_zero(client: AsyncClient, db_session: AsyncSession, visit: Visit, today):
    today(date(2026, 12, 29))
    await visit(True)
    today(date(2026, 12, 30))
    stats = (await client.get("/v1/public/stats")).json()
    assert (stats["visitors_today"], stats["visitors_all_time"]) == (0, 1)


@pytest.mark.parametrize("headers", [{}, {"Origin": "https://example.com"}, {"Origin": "null"}])
async def test_only_the_website_can_count(db_session: AsyncSession, visit: Visit, headers: dict[str, str]):
    assert (await visit(True, headers=headers)).status_code == 403
    assert await _rows(db_session) == {}


async def test_one_connection_cannot_push_the_count_up(db_session: AsyncSession, visit: Visit):
    answers = [(await visit(True, ip="198.51.100.7")).status_code for _ in range(8)]
    assert answers == [204] * 5 + [429] * 3
    # Neighbouring IPv6 addresses belong to one connection.
    answers = [(await visit(True, ip=f"2001:db8:1:2::{n:x}")).status_code for n in range(1, 8)]
    assert answers == [204] * 5 + [429] * 2
    assert list((await _rows(db_session)).values()) == [(10, 10)]


@pytest.mark.parametrize(
    ("ip", "network"),
    [
        ("198.51.100.7", "198.51.100.7"),
        ("2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"),
        ("::ffff:198.51.100.7", "::ffff:198.51.100.7"),
        ("not an address", "not an address"),
    ],
)
def test_network_of_an_address(ip: str, network: str):
    request = Request({"type": "http", "headers": [(b"cf-connecting-ip", ip.encode())]})
    assert client_network(request) == network


def test_the_table_has_no_room_for_who_visited():
    assert {column.name for column in inspect(DailyVisitors).columns} == {"day", "visitors", "new_visitors"}
