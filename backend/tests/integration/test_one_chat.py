"""Two members get one chat about a request, whoever of them asks for it."""

import asyncio
from datetime import UTC, datetime

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole
from app.core.exceptions import ForbiddenException
from app.core.security import create_access_token
from app.models.message import Conversation, DMConsentRequest
from app.models.post import Post, PostStatus
from app.models.user import User
from app.services import message_service


async def _user(db: AsyncSession, suffix: str, name: str) -> User:
    user = User(
        name=name,
        phone=f"+91477777{suffix}",
        email=f"one_chat_{suffix}@example.com",
        city="Pune",
        age_range="25-34",
        roles=[UserRole.HELPER.value, UserRole.HELP_SEEKER.value],
    )
    db.add(user)
    await db.commit()
    return user


@pytest.fixture
async def asha(db_session: AsyncSession) -> User:
    """Asked for help."""
    return await _user(db_session, "0001", "Asha Patil")


@pytest.fixture
async def ravi(db_session: AsyncSession) -> User:
    """Wants to help."""
    return await _user(db_session, "0002", "Ravi Kumar")


@pytest.fixture
async def post(db_session: AsyncSession, asha: User) -> Post:
    post = Post(
        author_id=asha.id,
        title="Groceries for a week",
        description="I can't leave the house for a week and need groceries.",
        category="on_ground",
        urgency="normal",
        city="Pune",
        status=PostStatus.ACTIVE.value,
    )
    db_session.add(post)
    await db_session.commit()
    return post


def _auth(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
    return {"Authorization": f"Bearer {token}"}


async def _ask(client: AsyncClient, sender: User, to: User, about: Post | None) -> Response:
    payload = {"to_user_id": str(to.id), "post_id": str(about.id) if about else None}
    return await client.post("/v1/messages/request-consent", json=payload, headers=_auth(sender))


async def _accept(client: AsyncClient, user: User, request_id: object) -> str:
    accepted = await client.post(f"/v1/messages/consent/{request_id}/accept", headers=_auth(user))
    assert accepted.status_code == 200, accepted.text
    return accepted.json()["id"]


@pytest.mark.asyncio
async def test_two_members_get_one_chat_per_post(
    client: AsyncClient, db_session: AsyncSession, asha: User, ravi: User, post: Post
):
    offer = await _ask(client, ravi, asha, post)
    assert offer.status_code == 201, offer.text
    crossing = await _ask(client, asha, ravi, post)
    # Not 409: the iPhone app takes that for "already sent", and would tell them to wait.
    assert crossing.status_code == 403
    assert "already asked" in crossing.json()["error"]["message"]

    chat_id = await _accept(client, asha, offer.json()["id"])
    for sender, to in ((ravi, asha), (asha, ravi)):
        again = await _ask(client, sender, to, post)
        assert again.status_code == 403
        assert "already chat" in again.json()["error"]["message"]

    # About something else they can still ask, and about this too once the chat has ended.
    assert (await _ask(client, asha, ravi, None)).status_code == 201
    await db_session.execute(update(Conversation).where(Conversation.id == chat_id).values(ended_at=datetime.now(UTC)))
    await db_session.commit()
    assert (await _ask(client, asha, ravi, post)).status_code == 201


@pytest.mark.asyncio
async def test_asking_each_other_at_once_leaves_one_request(engine, until_blocked, asha: User, ravi: User, post: Post):
    """The second waits for the first, and is then told to answer it."""
    async with AsyncSession(engine) as first, AsyncSession(engine) as second:
        first_pid, second_pid = [await db.scalar(select(func.pg_backend_pid())) for db in (first, second)]
        await message_service.request_consent(first, ravi, asha.id, post.id)
        waiting = asyncio.create_task(message_service.request_consent(second, asha, ravi.id, post.id))
        await until_blocked(second_pid, first_pid)
        await first.commit()
        with pytest.raises(ForbiddenException, match="already asked"):
            await waiting


@pytest.mark.asyncio
async def test_accepting_both_of_two_crossing_requests_gives_one_chat(
    client: AsyncClient, db_session: AsyncSession, asha: User, ravi: User, post: Post
):
    """Both could ask before, so some of these pairs may still be waiting."""
    offer = DMConsentRequest(from_user_id=ravi.id, to_user_id=asha.id, post_id=post.id)
    crossing = DMConsentRequest(from_user_id=asha.id, to_user_id=ravi.id, post_id=post.id)
    db_session.add_all([offer, crossing])
    await db_session.commit()
    assert await _accept(client, asha, offer.id) == await _accept(client, ravi, crossing.id)


@pytest.mark.asyncio
async def test_the_inbox_knows_who_needs_the_help(client: AsyncClient, asha: User, ravi: User, post: Post):
    """So that it doesn't say that someone wants to help with their own request."""
    assert (await _ask(client, asha, ravi, post)).status_code == 201
    [item] = (await client.get("/v1/messages/requests", headers=_auth(ravi))).json()
    assert (item["post_title"], item["sent_by_author"]) == (post.title, True)
