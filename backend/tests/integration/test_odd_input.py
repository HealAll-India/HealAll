"""Values no app of ours sends get a clear answer, never a server error."""

from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole
from app.core.security import create_access_token
from app.models.case import Case, CaseStatus
from app.models.post import Post, PostStatus
from app.models.user import User
from app.services import user_service

POST = {
    "title": "Groceries for a week",
    "description": "I can't leave the house for a week and need groceries.",
    "category": "on_ground",
    "city": "Pune",
    "address": "12 Lotus Lane",
    "pincode": "411001",
}


def _user(number: int, *extra_roles: UserRole) -> User:
    return User(
        name=f"Member {number}",
        phone=f"+9147777000{number:02}",
        email=f"odd_{number}@example.com",
        city="Pune",
        age_range="25-34",
        roles=[UserRole.HELPER.value, UserRole.HELP_SEEKER.value, *(role.value for role in extra_roles)],
    )


@pytest.fixture
async def asha(db_session: AsyncSession) -> User:
    user = _user(1, UserRole.ADMIN)
    db_session.add(user)
    await db_session.commit()
    return user


@pytest.fixture
def auth(asha: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(str(asha.id), asha.roles, asha.verification_level)}"}


async def _add_post(db: AsyncSession, author: User, **changes: str) -> Post:
    post = Post(**{**POST, "author_id": author.id, "status": PostStatus.ACTIVE.value, **changes})
    db.add(post)
    await db.commit()
    return post


@pytest.mark.parametrize(
    ("method", "url", "body"),
    [
        ("GET", "/v1/feed?search=a%00b", None),
        ("GET", f"/v1/feed?page={2**63}", None),
        ("PATCH", "/v1/users/me", {"bio": "a\x00b"}),
        ("POST", "/v1/posts", {**POST, "title": "Groceries\x00for a week"}),
    ],
)
async def test_what_the_database_cannot_hold_is_refused(
    client: AsyncClient,
    auth: dict[str, str],
    caplog: pytest.LogCaptureFixture,
    method: str,
    url: str,
    body: dict | None,
):
    answer = await client.request(method, url, json=body, headers=auth)
    assert answer.status_code == 422
    assert answer.json()["error"]["code"] == "VALIDATION_ERROR"
    # Said in the log, in case the value was ours. Without the value: it can be something private.
    [line] = [r.getMessage() for r in caplog.records if "database refused" in r.getMessage()]
    assert url.partition("?")[0].removeprefix("/v1") in line
    assert "\x00" not in line and "?" not in line


@pytest.mark.parametrize(
    ("url", "fields"),
    [
        ("/v1/users/me", ["name", "city", "age_range"]),
        ("/v1/users/me/privacy", ["show_email", "show_phone", "show_full_city"]),
        ("/v1/posts/{draft}", ["title", "description", "category", "urgency"]),
    ],
)
async def test_what_everyone_has_cannot_be_cleared(
    client: AsyncClient, db_session: AsyncSession, asha: User, auth: dict[str, str], url: str, fields: list[str]
):
    draft = await _add_post(db_session, asha, status=PostStatus.DRAFT.value)
    answer = await client.patch(url.format(draft=draft.id), json=dict.fromkeys(fields), headers=auth)
    assert answer.status_code == 422
    assert [detail["field"] for detail in answer.json()["error"]["details"]] == [f"body.{field}" for field in fields]


async def test_blocking_needs_someone_to_block(
    client: AsyncClient, db_session: AsyncSession, asha: User, auth: dict[str, str]
):
    gone = _user(2)
    gone.deleted_at = datetime.now(UTC)
    db_session.add(gone)
    await db_session.commit()
    for user_id in (uuid4(), gone.id):
        assert (await client.post(f"/v1/users/{user_id}/block", headers=auth)).status_code == 404
    assert await user_service.get_blocked_users(db_session, asha.id) == []


@pytest.mark.parametrize("query", ["limit=-1", "limit=0", "limit=101", "offset=-1"])
async def test_the_invite_list_has_sane_pages(client: AsyncClient, auth: dict[str, str], query: str):
    assert (await client.get(f"/v1/invites?{query}", headers=auth)).status_code == 422
    assert (await client.get("/v1/invites?limit=100&offset=0", headers=auth)).status_code == 200


@pytest.mark.parametrize(
    ("words", "found"), [("100%", ["100% cotton masks"]), ("a_b", ["Size a_b gloves"]), ("MASKS", 2)]
)
async def test_search_takes_every_sign_as_it_is(
    client: AsyncClient, db_session: AsyncSession, asha: User, auth: dict[str, str], words: str, found: list[str] | int
):
    for title in ("100% cotton masks", "100 paper masks", "Size a_b gloves", "Size aXb gloves"):
        await _add_post(db_session, asha, title=title)
    answer = (await client.get("/v1/feed", params={"search": words}, headers=auth)).json()
    titles = [item["title"] for item in answer["items"]]
    assert titles == found if isinstance(found, list) else len(titles) == found


@pytest.mark.parametrize("name", ["city", "category", "urgency", "search"])
async def test_feed_filters_have_a_longest(client: AsyncClient, auth: dict[str, str], name: str):
    assert (await client.get("/v1/feed", params={name: "x" * 101}, headers=auth)).status_code == 422


@pytest.mark.parametrize("prefs", [{"x" * 51: True}, {f"choice_{n}": True for n in range(21)}])
async def test_contact_choices_cannot_be_used_as_storage(client: AsyncClient, auth: dict[str, str], prefs: dict):
    assert (await client.post("/v1/posts", json={**POST, "contact_prefs": prefs}, headers=auth)).status_code == 422


async def test_contact_choices_our_site_sends_are_kept(
    client: AsyncClient, db_session: AsyncSession, auth: dict[str, str]
):
    prefs = {"comments": True, "dm_with_consent": True}
    answer = await client.post("/v1/posts", json={**POST, "contact_prefs": prefs}, headers=auth)
    assert answer.status_code == 201
    post = await db_session.get(Post, UUID(answer.json()["id"]))
    assert post and post.contact_prefs == prefs


@pytest.mark.parametrize(("hours", "status"), [(1000, 201), (1001, 422)])
async def test_hours_on_a_note_have_a_most(
    client: AsyncClient, db_session: AsyncSession, asha: User, auth: dict[str, str], hours: float, status: int
):
    post = await _add_post(db_session, asha)
    case = Case(post_id=post.id, owner_id=asha.id, status=CaseStatus.ACTIVE.value)
    db_session.add(case)
    await db_session.commit()
    note = {"body": "Delivered the groceries", "hours_contributed": hours}
    assert (await client.post(f"/v1/cases/{case.id}/notes", json=note, headers=auth)).status_code == status


async def test_a_member_can_list_so_many_skills(client: AsyncClient, auth: dict[str, str]):
    for number in range(user_service.MAX_SKILLS):
        answer = await client.post("/v1/users/me/skills", json={"skill": f"Skill {number}"}, headers=auth)
        assert answer.status_code == 201
    answer = await client.post("/v1/users/me/skills", json={"skill": "One more"}, headers=auth)
    assert answer.status_code == 422
    assert str(user_service.MAX_SKILLS) in answer.json()["error"]["message"]
