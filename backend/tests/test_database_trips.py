"""The database is in another region: a request must not make exchanges with it that it can do without."""

import time

import pytest
from httpx import AsyncClient
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.core.constants import UserRole
from app.core.security import create_access_token
from app.db import session as db_session_module
from app.db.session import create_engine
from app.models.announcement import Announcement
from app.models.case import Case, CaseHelper
from app.models.post import Post
from app.models.report import Report
from app.models.user import User, UserSkill
from tests.conftest import TEST_DATABASE_URL, ensure_test_database_exists


@pytest.fixture
async def pooled():
    await ensure_test_database_exists(TEST_DATABASE_URL)
    engine = create_engine(TEST_DATABASE_URL)
    yield engine
    await engine.dispose()


async def _backend(engine) -> int:
    async with engine.connect() as connection:
        return await connection.scalar(text("SELECT pg_backend_pid()"))


async def _kill(pid: int, engine) -> None:
    other = create_engine(TEST_DATABASE_URL)
    async with other.connect() as connection:
        await connection.execute(text("SELECT pg_terminate_backend(:pid)"), {"pid": pid})
    await other.dispose()


async def test_an_idle_connection_that_was_closed_is_replaced(pooled, monkeypatch):
    first = await _backend(pooled)
    await _kill(first, pooled)
    later = time.time() + 60
    monkeypatch.setattr(db_session_module.time, "time", lambda: later)

    assert await _backend(pooled) != first


async def test_a_connection_used_a_moment_ago_is_not_checked(pooled, monkeypatch):
    checks = []
    monkeypatch.setattr(db_session_module, "DisconnectionError", AssertionError)
    first = await _backend(pooled)

    @event.listens_for(pooled.sync_engine, "checkout")
    def _note(connection, record, _proxy):
        checks.append(time.time() - record.info["used_at"])

    assert await _backend(pooled) == first
    assert checks[0] < 20


async def test_a_get_runs_without_a_transaction_and_other_methods_with_one(monkeypatch):
    from starlette.requests import Request

    await ensure_test_database_exists(TEST_DATABASE_URL)
    engine = create_engine(TEST_DATABASE_URL)
    monkeypatch.setattr(db_session_module, "engine", engine)
    monkeypatch.setattr(db_session_module, "read_engine", engine.execution_options(isolation_level="AUTOCOMMIT"))

    async def same_transaction(method: str) -> bool:
        """Two statements share one transaction id only inside a transaction."""
        sessions = db_session_module.get_db(Request({"type": "http", "method": method}))
        session = await anext(sessions)
        ids = [await session.scalar(text("SELECT txid_current()")) for _ in range(2)]
        with pytest.raises(StopAsyncIteration):
            await anext(sessions)
        return ids[0] == ids[1]

    # In this order: the pool hands the GET's connection to the POST, which must get its transaction back.
    assert await same_transaction("GET") is False
    assert await same_transaction("POST") is True
    await engine.dispose()


async def test_what_we_tell_sqlalchemy_is_what_the_database_answers(pooled):
    asked = create_async_engine(TEST_DATABASE_URL)
    statements = []
    event.listen(pooled.sync_engine, "before_cursor_execute", lambda *args: statements.append(args[2]))
    for engine in (asked, pooled):
        async with engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
    await asked.dispose()

    ours, theirs = pooled.dialect, asked.dialect
    assert ours.server_version_info[:2] == theirs.server_version_info[:2]
    assert ours.default_schema_name == theirs.default_schema_name
    assert ours.default_isolation_level == theirs.default_isolation_level
    assert ours._backslash_escapes == theirs._backslash_escapes
    assert statements == ["SELECT 1"]


class _Member:
    """Somebody signed in, and how many trips a page takes them."""

    def __init__(self, client: AsyncClient, user: User, trips: list[str]):
        self.client, self.user, self.trips = client, user, trips
        token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
        self.headers = {"Authorization": f"Bearer {token}"}

    async def read(self, path: str) -> tuple[dict | list, int]:
        self.trips.clear()
        response = await self.client.get(path, headers=self.headers)
        assert response.status_code == 200, response.text
        return response.json(), len(self.trips)


@pytest.fixture
async def member(client: AsyncClient, db_session: AsyncSession, engine):
    """Adds a member with these roles. Finding out who is asking is a page's first trip."""
    trips: list[str] = []
    event.listen(engine.sync_engine, "before_cursor_execute", lambda *args: trips.append(args[2]))
    added = 0

    async def add(*roles: str, **fields) -> _Member:
        nonlocal added
        added += 1
        user = User(
            name=f"Member {added}",
            phone=f"+9147777{added:05}",
            email=f"trips_{added}@example.com",
            city="Pune",
            age_range="25-34",
            roles=[UserRole.HELPER.value, *roles],
            **fields,
        )
        db_session.add(user)
        await db_session.commit()
        return _Member(client, user, trips)

    return add


def _request(author: _Member, **fields) -> Post:
    words = {"title": "Groceries for a week", "description": "I can't leave the house for a week."}
    return Post(author_id=author.user.id, category="on_ground", urgency="normal", city="Pune", **words, **fields)


async def test_a_page_of_the_feed_is_one_trip(db_session: AsyncSession, member):
    reader, *authors = [await member() for _ in range(4)]
    db_session.add_all([_request(author, status="active") for author in authors])
    await db_session.commit()

    page, trips = await reader.read("/v1/feed?per_page=2")
    assert (len(page["items"]), page["total"], page["has_next"]) == (2, 3, True)
    assert trips == 2

    page, trips = await reader.read("/v1/feed?city=Nowhere")
    assert (page["items"], page["total"], page["has_next"]) == ([], 0, False)
    assert trips == 2

    # Nothing on the page to bring the total along, so it is asked for.
    page, _ = await reader.read("/v1/feed?per_page=2&page=9")
    assert (page["items"], page["total"], page["has_next"]) == ([], 3, False)


async def test_counting_unread_announcements_is_one_trip(db_session: AsyncSession, member):
    reader = await member()
    db_session.add_all([Announcement(title="Hello", body="News"), Announcement(title="More", body="News")])
    await db_session.commit()

    assert await reader.read("/v1/announcements/unread") == ({"unread": 2}, 2)


async def test_the_helpers_list_takes_as_many_trips_for_five_as_for_one(db_session: AsyncSession, member):
    author = await member()
    post = _request(author, status="active")
    db_session.add(post)
    await db_session.flush()
    case = Case(post_id=post.id)
    db_session.add(case)
    await db_session.flush()

    for helpers in (1, 5):
        while len((await author.read(f"/v1/cases/{case.id}/helpers"))[0]) < helpers:
            db_session.add(CaseHelper(case_id=case.id, user_id=(await member()).user.id, status="active"))
            await db_session.commit()
        listed, trips = await author.read(f"/v1/cases/{case.id}/helpers")
        assert (len(listed), trips) == (helpers, 4)


async def test_a_profile_comes_with_its_skills(db_session: AsyncSession, member):
    asha, ravi = await member(), await member()
    db_session.add_all([UserSkill(user_id=asha.user.id, skill=skill) for skill in ("Cooking", "Driving")])
    await db_session.commit()
    await asha.read("/v1/users/me")  # the first visit also saves the default privacy settings

    db_session.expunge_all()
    mine, trips = await asha.read("/v1/users/me")
    assert (sorted(mine["skills"]), trips) == (["Cooking", "Driving"], 3)

    db_session.expunge_all()
    theirs, trips = await ravi.read(f"/v1/users/{asha.user.id}")
    assert (sorted(theirs["skills"]), trips) == (["Cooking", "Driving"], 4)


async def test_the_admin_totals_are_one_trip(db_session: AsyncSession, member):
    admin = await member(UserRole.ADMIN.value, verification_level=2)
    await member(verification_level=1, is_active=False)
    author = await member()
    gone = await member(verification_level=1)
    gone.user.soft_delete()
    posts = [_request(author, status=status) for status in ("active", "active", "submitted", "resolved", "draft")]
    removed = _request(author, status="active")
    removed.soft_delete()
    db_session.add_all([*posts, removed])
    await db_session.flush()
    db_session.add_all(
        [
            Case(post_id=posts[0].id),
            Case(post_id=posts[1].id, status="reopened"),
            Case(post_id=posts[3].id, status="closed"),
        ]
    )
    for post, status in zip(posts, ("pending", "reviewing", "resolved"), strict=False):
        db_session.add(
            Report(reporter_id=author.user.id, target_type="post", target_id=post.id, reason="spam", status=status)
        )
    await db_session.commit()

    assert await admin.read("/v1/admin/stats") == (
        {
            "total_users": 3,
            "verified_users": 2,
            "suspended_users": 1,
            "active_posts": 2,
            "open_cases": 2,
            "pending_verifications": 1,
            "pending_reports": 2,
        },
        2,
    )
