"""Integration tests for unauthenticated public endpoints."""

from __future__ import annotations

from uuid import UUID, uuid4

import pytest
import redis.asyncio as redis
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.case import Case, CaseHelper, CaseHelperStatus, CaseStatus
from app.models.comment import Comment
from app.models.post import Post, PostCategory, PostStatus, PostUrgency
from app.models.user import User


@pytest.fixture(autouse=True)
async def _flush_public_cache():
    """Drop stats/feed cache entries between tests so each case observes only
    its own DB fixtures, not stale Redis state from a prior test.

    Uses its own client: the shared one keeps connections from the previous
    test's event loop, so a flush through it fails and the stale feed stays."""
    client = redis.from_url(get_settings().REDIS_URL)
    try:
        keys = await client.keys("public:*")
        if keys:
            await client.delete(*keys)
    except Exception:
        # If Redis isn't reachable in the test env the cache is a no-op
        # anyway (get_or_set falls back to the producer), so silently
        # skip the flush.
        pass
    finally:
        await client.aclose()
    yield


async def _make_user(
    db: AsyncSession,
    *,
    name: str = "Pub Tester",
    verification_level: int = 1,
    is_active: bool = True,
    phone_suffix: str | None = None,
) -> User:
    # Generate a digits-only 8-character suffix so the phone column never
    # contains hex letters — keeps the seed compatible with any future
    # E.164 / numeric-only validation on the User model.
    suffix = phone_suffix or f"{uuid4().int % 10**8:08d}"
    user = User(
        phone=f"+9199{suffix[:8]}",
        email=f"{suffix}@example.com",
        phone_verified=True,
        email_verified=True,
        name=name,
        city="Delhi",
        age_range="25-34",
        verification_level=verification_level,
        is_active=is_active,
        roles=["helper"],
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


async def _make_post(
    db: AsyncSession,
    author: User,
    *,
    status: str = PostStatus.ACTIVE.value,
    city: str = "Delhi",
    title: str = "Need O+ blood urgently for a patient",
    description: str = "A detailed description of the help required for the patient in question.",
    address: str | None = "12 MG Road",
    pincode: str | None = "110001",
    latitude: float | None = 28.6,
    longitude: float | None = 77.2,
    contact_prefs: dict | None = None,
) -> Post:
    post = Post(
        author_id=author.id,
        title=title,
        description=description,
        category=PostCategory.ON_GROUND.value,
        urgency=PostUrgency.HIGH.value,
        city=city,
        address=address,
        pincode=pincode,
        latitude=latitude,
        longitude=longitude,
        status=status,
        contact_prefs=contact_prefs or {"allow_dm": True, "show_phone": False},
    )
    db.add(post)
    await db.commit()
    await db.refresh(post)
    return post


async def _make_case(
    db: AsyncSession,
    post: Post,
    *,
    status: str = CaseStatus.ACTIVE.value,
) -> Case:
    case = Case(post_id=post.id, status=status)
    db.add(case)
    await db.commit()
    await db.refresh(case)
    return case


# ---------------------------------------------------------------------------
# /v1/public/stats
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_landing_stats_returns_counts(client: AsyncClient, db_session: AsyncSession):
    verified_one = await _make_user(db_session, verification_level=1)
    verified_two = await _make_user(db_session, verification_level=2)
    await _make_user(db_session, verification_level=0)  # unverified

    active_post = await _make_post(db_session, verified_one, status=PostStatus.ACTIVE.value, city="Delhi")
    await _make_post(db_session, verified_two, status=PostStatus.ACTIVE.value, city="Mumbai")

    await _make_case(db_session, active_post, status=CaseStatus.ACTIVE.value)
    closed_post = await _make_post(db_session, verified_two, status=PostStatus.RESOLVED.value, city="Pune")
    await _make_case(db_session, closed_post, status=CaseStatus.CLOSED.value)

    resp = await client.get("/v1/public/stats")
    assert resp.status_code == 200, resp.text
    body = resp.json()

    assert body["helped"] == 1
    assert body["verified_members"] == 2
    assert body["active_cases"] == 1
    # Delhi and Mumbai have open requests, Pune one that's done.
    assert body["cities"] == 3
    assert "generated_at" in body


@pytest.mark.asyncio
async def test_public_stats_requires_no_auth(client: AsyncClient, db_session: AsyncSession):
    resp = await client.get("/v1/public/stats")
    assert resp.status_code == 200
    # No Authorization header was set; reach the endpoint successfully.


# ---------------------------------------------------------------------------
# /v1/public/posts: one request by its link, and nothing that says who asked
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_visitors_cannot_list_requests_or_read_comments(client: AsyncClient, db_session: AsyncSession):
    author = await _make_user(db_session)
    post = await _make_post(db_session, author)
    db_session.add(Comment(post_id=post.id, author_id=author.id, body="Call Ramesh at the gate"))
    await db_session.commit()

    for path in ("/v1/public/posts", f"/v1/public/posts/{post.id}/comments", "/v1/feed"):
        resp = await client.get(path)
        assert resp.status_code in (401, 404), path
        assert "Ramesh" not in resp.text


@pytest.mark.asyncio
async def test_a_shared_link_shows_the_request_without_who_asked(client: AsyncClient, db_session: AsyncSession):
    author = await _make_user(db_session, name="Meera Nair", verification_level=2)
    post = await _make_post(
        db_session,
        author,
        address="Sensitive Plot 7, Sector 21",
        pincode="201301",
        latitude=12.3456,
        longitude=78.9012,
        contact_prefs={"allow_dm": True, "show_phone": True},
        description="x" * 400,
    )

    resp = await client.get(f"/v1/public/posts/{post.id}")
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["title"] == post.title
    assert body["description"] == "x" * 400
    assert body["city"] == "Delhi"
    # Every field is listed, so a new one can't slip out to visitors unnoticed.
    assert body["author"] == {"id": str(UUID(int=0)), "name": "HealAll member", "verification_level": 2}
    assert body.keys() == {
        "id",
        "title",
        "description",
        "category",
        "urgency",
        "city",
        "status",
        "helper_count",
        "author",
        "created_at",
    }
    for private in ("Meera", str(author.id), author.email, author.phone, "Sensitive Plot", "201301", "12.3456"):
        assert private not in resp.text


@pytest.mark.asyncio
@pytest.mark.parametrize("status", [s.value for s in PostStatus if s is not PostStatus.ACTIVE])
async def test_only_open_requests_have_a_public_page(client: AsyncClient, db_session: AsyncSession, status: str):
    author = await _make_user(db_session)
    post = await _make_post(db_session, author, status=status)
    assert (await client.get(f"/v1/public/posts/{post.id}")).status_code == 404


@pytest.mark.asyncio
async def test_public_post_counts_active_helpers(client: AsyncClient, db_session: AsyncSession):
    author = await _make_user(db_session)
    helpers = [await _make_user(db_session) for _ in range(3)]
    post = await _make_post(db_session, author)
    case = await _make_case(db_session, post)
    statuses = [CaseHelperStatus.ACTIVE, CaseHelperStatus.ACTIVE, CaseHelperStatus.WITHDRAWN]
    db_session.add_all(
        CaseHelper(case_id=case.id, user_id=user.id, status=status.value)
        for user, status in zip(helpers, statuses, strict=True)
    )
    await db_session.commit()

    assert (await client.get(f"/v1/public/posts/{post.id}")).json()["helper_count"] == 2
