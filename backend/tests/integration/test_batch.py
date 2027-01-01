"""Several reads in one call answer exactly as they do one by one."""

from urllib.parse import quote

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.db.session import get_db
from app.main import app


@pytest.fixture(autouse=True)
def a_session_each(client, engine):
    """As live: reads side by side can't share the one session the other tests use."""
    new_session = async_sessionmaker(engine, expire_on_commit=False)

    async def override_get_db():
        async with new_session() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db


def batch(*reads: str) -> str:
    return "/v1/batch?" + "&".join(f"read={quote(read, safe='/')}" for read in reads)


async def test_each_read_answers_as_it_does_alone(client, helper_headers):
    reads = ["/v1/users/me", "/v1/feed?page=1&per_page=5", "/v1/messages/requests", "/v1/announcements/unread"]
    alone = [await client.get(read, headers=helper_headers) for read in reads]

    response = await client.get(batch(*reads), headers=helper_headers)

    assert response.status_code == 200
    assert response.headers["cache-control"] == "private, no-store"
    assert response.json() == [{"status": one.status_code, "body": one.json()} for one in alone]


async def test_one_refusal_leaves_the_others_alone(client, helper_headers):
    response = await client.get(batch("/v1/admin/stats", "/v1/users/me", "/v1/nothing-here"), headers=helper_headers)
    assert [answer["status"] for answer in response.json()] == [403, 200, 404]


async def test_without_a_token_members_reads_are_refused(client):
    response = await client.get(batch("/v1/users/me"))
    assert response.json()[0]["status"] == 401


async def test_sign_in_and_other_addresses_cannot_be_bundled(client):
    reads = ["/v1/auth/google/nonce", "/v1/%61uth/google/nonce", "/v1/batch?read=/v1/feed", "/health", "/docs"]
    response = await client.get(batch(*reads))
    assert response.json() == [None] * len(reads)


async def test_too_many_reads_are_refused(client):
    assert (await client.get(batch(*["/v1/public/stats"] * 13))).status_code == 422
