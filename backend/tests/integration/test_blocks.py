"""After a block, neither member sees the other's requests, wherever they look."""

from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole
from app.core.security import create_access_token
from app.models.case import Case, CaseHelper, CaseHelperStatus
from app.models.post import Post, PostStatus, PostVerificationVote
from app.models.privacy import UserBlock
from app.models.user import User
from app.models.verification import Verification, VerificationDecision

NOT_FOUND = (404, "Post not found")


async def _member(db: AsyncSession, name: str, *roles: UserRole) -> User:
    digits = f"{uuid4().int % 10**8:08d}"
    user = User(
        name=name,
        phone=f"+9197{digits}",
        email=f"{digits}@example.com",
        city="Pune",
        age_range="25-34",
        verification_level=1,
        roles=[UserRole.HELPER.value, *(role.value for role in roles)],
    )
    db.add(user)
    await db.flush()
    return user


async def _request(db: AsyncSession, author: User, status: PostStatus) -> Post:
    post = Post(
        author_id=author.id,
        title="Groceries for a week",
        description="I can't leave the house for a week and need groceries.",
        category="on_ground",
        urgency="normal",
        city="Pune",
        society="Lotus Court",
        status=status.value,
    )
    db.add(post)
    await db.flush()
    return post


async def _block(db: AsyncSession, one: User, other: User, *, by_the_author: bool) -> None:
    """``one`` is the author."""
    blocker, blocked = (one, other) if by_the_author else (other, one)
    db.add(UserBlock(blocker_id=blocker.id, blocked_id=blocked.id))
    await db.commit()


def _auth(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
    return {"Authorization": f"Bearer {token}"}


async def _open(client: AsyncClient, post: Post, user: User) -> list[int]:
    """What opening the request by its link, and reading its comments, answer."""
    paths = (f"/v1/posts/{post.id}", f"/v1/posts/{post.id}/comments")
    answers = [await client.get(path, headers=_auth(user)) for path in paths]
    for answer in answers:
        if answer.status_code != 200:
            assert (answer.status_code, answer.json()["error"]["message"]) == NOT_FOUND
            assert post.title not in answer.text
    return [answer.status_code for answer in answers]


@pytest.mark.parametrize("by_the_author", [True, False])
@pytest.mark.parametrize("status", [PostStatus.ACTIVE, PostStatus.RESOLVED])
async def test_a_link_doesnt_open_a_request_across_a_block(
    client: AsyncClient, db_session: AsyncSession, by_the_author: bool, status: PostStatus
):
    asha, ravi, meera = [await _member(db_session, name) for name in ("Asha", "Ravi", "Meera")]
    post = await _request(db_session, asha, status)
    await db_session.commit()
    assert await _open(client, post, ravi) == [200, 200]

    await _block(db_session, asha, ravi, by_the_author=by_the_author)
    assert await _open(client, post, ravi) == [404, 404]
    assert await _open(client, post, asha) == [200, 200]
    assert await _open(client, post, meera) == [200, 200]


@pytest.mark.parametrize("role", [UserRole.MODERATOR, UserRole.ADMIN, UserRole.HEAD_ADMIN])
async def test_whoever_handles_reports_still_opens_it(client: AsyncClient, db_session: AsyncSession, role: UserRole):
    """Blocking the team can't keep a reported request from them."""
    asha, staff = await _member(db_session, "Asha"), await _member(db_session, "Staff", role)
    post = await _request(db_session, asha, PostStatus.ACTIVE)
    await _block(db_session, asha, staff, by_the_author=True)
    assert await _open(client, post, staff) == [200, 200]


async def test_a_verifier_opens_what_they_checked_and_nothing_else(client: AsyncClient, db_session: AsyncSession):
    """They keep access to the case after a block, so its request has to open too."""
    asha, verifier = await _member(db_session, "Asha"), await _member(db_session, "Vikram", UserRole.CASE_VERIFIER)
    checked, other = [await _request(db_session, asha, PostStatus.ACTIVE) for _ in range(2)]
    db_session.add(
        Verification(
            post_id=checked.id,
            verifier_id=verifier.id,
            decision=VerificationDecision.VERIFIED.value,
            remarks="Called them.",
        )
    )
    await _block(db_session, asha, verifier, by_the_author=True)
    assert await _open(client, checked, verifier) == [200, 200]
    assert await _open(client, other, verifier) == [404, 404]


async def test_blocking_a_helper_closes_the_request_to_them(client: AsyncClient, db_session: AsyncSession):
    asha, ravi = await _member(db_session, "Asha"), await _member(db_session, "Ravi")
    post = await _request(db_session, asha, PostStatus.ACTIVE)
    case = Case(post_id=post.id, status="active")
    db_session.add(case)
    await db_session.flush()
    db_session.add(CaseHelper(case_id=case.id, user_id=ravi.id, status=CaseHelperStatus.ACTIVE.value))
    await db_session.commit()
    assert await _open(client, post, ravi) == [200, 200]

    assert (await client.post(f"/v1/users/{ravi.id}/block", headers=_auth(asha))).status_code == 201
    assert await _open(client, post, ravi) == [404, 404]


@pytest.mark.parametrize("by_the_author", [True, False])
async def test_members_dont_check_requests_across_a_block(
    client: AsyncClient, db_session: AsyncSession, by_the_author: bool
):
    asha, ravi, meera = [await _member(db_session, name) for name in ("Asha", "Ravi", "Meera")]
    hidden, seen = [await _request(db_session, author, PostStatus.SUBMITTED) for author in (asha, meera)]
    await _block(db_session, asha, ravi, by_the_author=by_the_author)

    queue = (await client.get("/v1/community-verification/queue", headers=_auth(ravi))).json()
    assert ([UUID(item["post_id"]) for item in queue["items"]], queue["total"]) == ([seen.id], 1)

    vote = await client.post(
        f"/v1/community-verification/{hidden.id}/vote", json={"decision": "approve"}, headers=_auth(ravi)
    )
    assert vote.status_code == 403, vote.text
    assert (await db_session.scalars(select(PostVerificationVote))).all() == []

    queue = (await client.get("/v1/community-verification/queue", headers=_auth(meera))).json()
    assert [UUID(item["post_id"]) for item in queue["items"]] == [hidden.id]


async def test_the_team_queue_leaves_out_what_a_block_keeps_them_from_deciding(
    client: AsyncClient, db_session: AsyncSession
):
    asha = await _member(db_session, "Asha")
    verifier = await _member(db_session, "Vikram", UserRole.CASE_VERIFIER)
    admin = await _member(db_session, "Anita", UserRole.ADMIN)
    post = await _request(db_session, asha, PostStatus.SUBMITTED)
    for staff in (verifier, admin):
        await _block(db_session, asha, staff, by_the_author=True)

    for staff, listed in ((verifier, []), (admin, [post.id])):
        queue = (await client.get("/v1/verification/queue", headers=_auth(staff))).json()
        assert ([UUID(item["post_id"]) for item in queue["items"]], queue["total"]) == (listed, len(listed))
