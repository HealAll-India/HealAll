"""Announcements: who can read and manage them, the order, and what counts as unread."""

from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import UserRole
from app.core.exceptions import ForbiddenException
from app.core.security import create_access_token
from app.models.announcement import Announcement, AnnouncementRead
from app.models.user import User
from app.services import announcement_service, push_service

URL = "/v1/announcements"
NOW = datetime.now(UTC)
_counter = iter(range(1000, 9999))


async def _user(db: AsyncSession, *roles: UserRole, joined: datetime = NOW - timedelta(days=30)) -> User:
    n = next(_counter)
    user = User(
        name=f"Member {n}",
        phone=f"+91955555{n}",
        email=f"news{n}@example.com",
        city="Pune",
        age_range="25-34",
        roles=[r.value for r in roles or (UserRole.HELPER,)],
        created_at=joined,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


def _auth(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
    return {"Authorization": f"Bearer {token}"}


async def _news(db: AsyncSession, title: str, days_ago: float, pinned: bool = False) -> Announcement:
    item = Announcement(title=title, body="Made-up news.", pinned=pinned, created_at=NOW - timedelta(days=days_ago))
    db.add(item)
    await db.commit()
    await db.refresh(item)
    return item


@pytest.fixture
async def member(db_session: AsyncSession) -> User:
    return await _user(db_session)


@pytest.fixture
async def admin(db_session: AsyncSession) -> User:
    return await _user(db_session, UserRole.ADMIN)


async def _unread(client: AsyncClient, user: User) -> int:
    response = await client.get(f"{URL}/unread", headers=_auth(user))
    assert response.status_code == 200
    return response.json()["unread"]


# --- Reading ---


async def test_switched_off_visitors_are_refused(client: AsyncClient, db_session: AsyncSession, monkeypatch):
    monkeypatch.setattr(get_settings(), "ANNOUNCEMENTS_PUBLIC", False)
    await _news(db_session, "Members only", 1)
    for method, path in [("GET", URL), ("GET", f"{URL}/unread"), ("POST", f"{URL}/seen"), ("POST", URL)]:
        response = await client.request(method, path, json={} if method == "POST" else None)
        assert response.status_code == 401, (method, path)


async def test_visitors_can_read_but_nothing_more(client: AsyncClient, db_session: AsyncSession):
    await _news(db_session, "For everyone", 1)
    response = await client.get(URL)
    assert response.status_code == 200
    assert [i["title"] for i in response.json()["items"]] == ["For everyone"]
    assert response.json()["items"][0]["is_new"] is False
    assert (await client.get(f"{URL}/unread")).status_code == 401
    assert (await client.post(f"{URL}/seen", json={})).status_code == 401
    assert (await client.post(URL, json={"title": "Nope", "body": "Nope"})).status_code == 401
    assert (await client.get(URL, headers={"Authorization": "Bearer nonsense"})).status_code == 401


async def test_pinned_first_then_newest_in_pages(client: AsyncClient, db_session: AsyncSession, member: User):
    await _news(db_session, "Old", 9)
    await _news(db_session, "Pinned", 20, pinned=True)
    newest = await _news(db_session, "New", 1)
    first = (await client.get(URL, params={"per_page": 2}, headers=_auth(member))).json()
    second = (await client.get(URL, params={"per_page": 2, "page": 2}, headers=_auth(member))).json()
    assert [i["title"] for i in first["items"]] == ["Pinned", "New"]
    assert [i["title"] for i in second["items"]] == ["Old"]
    assert (first["total"], first["has_next"], second["has_next"]) == (3, True, False)
    assert datetime.fromisoformat(first["latest_at"]) == newest.created_at


async def test_readers_never_learn_who_wrote_it(client: AsyncClient, admin: User, member: User):
    await client.post(URL, json={"title": "Hello all", "body": "Hi"}, headers=_auth(admin))
    text = (await client.get(URL, headers=_auth(member))).text
    assert str(admin.id) not in text and admin.name not in text and "created_by" not in text


# --- Unread ---


async def test_opening_the_page_clears_the_badge(client: AsyncClient, db_session: AsyncSession, member: User):
    assert await _unread(client, member) == 0
    await _news(db_session, "One", 3)
    await _news(db_session, "Two", 2)
    assert await _unread(client, member) == 2
    page = (await client.get(URL, headers=_auth(member))).json()
    assert [i["is_new"] for i in page["items"]] == [True, True]

    await _news(db_session, "Posted while reading", 1)
    seen = await client.post(f"{URL}/seen", json={"through": page["latest_at"]}, headers=_auth(member))
    assert seen.status_code == 204
    assert await _unread(client, member) == 1

    # An older tab can't bring the badge back, and no body means everything.
    await client.post(f"{URL}/seen", json={}, headers=_auth(member))
    await client.post(f"{URL}/seen", json={"through": page["latest_at"]}, headers=_auth(member))
    assert await _unread(client, member) == 0


async def test_a_date_in_the_future_doesnt_hide_later_news(client, db_session: AsyncSession, member: User):
    await _news(db_session, "One", 3)
    ahead = (NOW + timedelta(days=365)).isoformat()
    await client.post(f"{URL}/seen", json={"through": ahead}, headers=_auth(member))
    await _news(db_session, "Two", 1)
    assert await _unread(client, member) == 1


async def test_news_from_before_joining_is_not_unread(client: AsyncClient, db_session: AsyncSession):
    await _news(db_session, "Before", 5)
    newcomer = await _user(db_session, joined=NOW - timedelta(days=2))
    await _news(db_session, "After", 1)
    assert await _unread(client, newcomer) == 1


async def test_seen_with_no_announcements_saves_nothing(client: AsyncClient, db_session: AsyncSession, member: User):
    assert (await client.post(f"{URL}/seen", json={}, headers=_auth(member))).status_code == 204
    assert (await db_session.execute(select(AnnouncementRead))).first() is None


# --- Managing ---


@pytest.mark.parametrize("role", [UserRole.HELPER, UserRole.CASE_VERIFIER, UserRole.MODERATOR])
async def test_only_admins_can_manage(client: AsyncClient, db_session: AsyncSession, role: UserRole):
    user = await _user(db_session, role)
    item = await _news(db_session, "Untouched", 1)
    for method, path, body in [
        ("POST", URL, {"title": "Nope", "body": "Nope"}),
        ("PATCH", f"{URL}/{item.id}", {"title": "Nope"}),
        ("DELETE", f"{URL}/{item.id}", None),
    ]:
        response = await client.request(method, path, json=body, headers=_auth(user))
        assert response.status_code == 403, method
    with pytest.raises(ForbiddenException):
        await announcement_service.create_announcement(db_session, user, "Nope", "Nope", False)
    with pytest.raises(ForbiddenException):
        await announcement_service.update_announcement(db_session, user, item.id, title="Nope")
    with pytest.raises(ForbiddenException):
        await announcement_service.delete_announcement(db_session, user, item.id)


@pytest.mark.parametrize("role", [UserRole.ADMIN, UserRole.HEAD_ADMIN])
async def test_admin_posts_edits_pins_and_deletes(client, db_session: AsyncSession, member: User, role: UserRole):
    headers = _auth(await _user(db_session, role))
    created = await client.post(URL, json={"title": "  Hello  ", "body": "First line\n\nSecond"}, headers=headers)
    assert created.status_code == 201
    item = created.json()
    assert (item["title"], item["body"], item["pinned"], item["edited_at"]) == (
        "Hello",
        "First line\n\nSecond",
        False,
        None,
    )
    await client.post(f"{URL}/seen", json={}, headers=_auth(member))

    pinned = await client.patch(f"{URL}/{item['id']}", json={"pinned": True}, headers=headers)
    assert pinned.json()["pinned"] is True and pinned.json()["edited_at"] is None
    edited = await client.patch(f"{URL}/{item['id']}", json={"title": "Hello again"}, headers=headers)
    assert edited.json()["title"] == "Hello again" and edited.json()["body"] == item["body"]
    assert edited.json()["edited_at"] is not None
    assert await _unread(client, member) == 0, "an edit must not become unread again"

    assert (await client.delete(f"{URL}/{item['id']}", headers=headers)).status_code == 204
    assert (await client.get(URL, headers=_auth(member))).json()["total"] == 0
    assert (await client.patch(f"{URL}/{item['id']}", json={"pinned": False}, headers=headers)).status_code == 404
    kept = await db_session.scalar(select(Announcement).execution_options(populate_existing=True))
    assert kept is not None and kept.deleted_at is not None


@pytest.mark.parametrize(
    "body",
    [
        {"title": "ab", "body": "Hi"},
        {"title": "   ", "body": "Hi"},
        {"title": "x" * 121, "body": "Hi"},
        {"title": "Hello", "body": "   "},
        {"title": "Hello", "body": "x" * 5001},
        {"title": "Hello"},
    ],
)
async def test_bad_announcements_are_refused(client: AsyncClient, admin: User, body: dict):
    assert (await client.post(URL, json=body, headers=_auth(admin))).status_code == 422


async def test_an_empty_edit_is_refused(client: AsyncClient, db_session: AsyncSession, admin: User):
    item = await _news(db_session, "Hello", 1)
    assert (await client.patch(f"{URL}/{item.id}", json={}, headers=_auth(admin))).status_code == 422


# --- Phone alerts ---


async def test_posting_alerts_members_once_and_editing_does_not(client: AsyncClient, admin: User, monkeypatch):
    alerts: list[dict] = []

    async def record(**notice):
        alerts.append(notice)

    monkeypatch.setattr(push_service, "notify_everyone", record)
    item = (await client.post(URL, json={"title": "Hello all", "body": "Body text"}, headers=_auth(admin))).json()
    expected = {
        "title": "News from HealAll",
        "body": "Hello all",
        "url": "/announcements",
        "tag": f"announcement-{item['id']}",
    }
    assert alerts == [expected]

    for change in ({"title": "Hello again"}, {"body": "New text"}, {"pinned": True}):
        assert (await client.patch(f"{URL}/{item['id']}", json=change, headers=_auth(admin))).status_code == 200
    await client.delete(f"{URL}/{item['id']}", headers=_auth(admin))
    refused = await client.post(URL, json={"title": "x", "body": "Too short a title"}, headers=_auth(admin))
    assert refused.status_code == 422
    assert alerts == [expected]
