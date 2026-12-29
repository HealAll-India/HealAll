"""Societies on requests, and asking for someone else."""

from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole
from app.core.security import create_access_token
from app.models.post import Post, PostStatus
from app.models.user import User

CITY = "Pune, Maharashtra"
PAYLOAD = {
    "title": "Someone to pick up medicines",
    "description": "A prescription is ready at the chemist and I can't walk that far this week.",
    "category": "on_ground",
    "city": CITY,
    "address": "Near the clock tower",
    "pincode": "411001",
}


async def _member(db: AsyncSession, name: str, roles: list[str] | None = None) -> tuple[User, dict[str, str]]:
    digits = f"{uuid4().int % 10**8:08d}"
    user = User(
        phone=f"+9198{digits}",
        email=f"{digits}@example.com",
        phone_verified=True,
        email_verified=True,
        name=name,
        city=CITY,
        age_range="25-34",
        verification_level=1,
        roles=roles or [UserRole.HELPER.value],
    )
    db.add(user)
    await db.commit()
    return user, {"Authorization": f"Bearer {create_access_token(str(user.id), user.roles, 1)}"}


async def _create(client: AsyncClient, headers: dict[str, str], **extra) -> dict:
    resp = await client.post("/v1/posts", json=PAYLOAD | extra, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


async def _set_status(db: AsyncSession, post_id: str, status: PostStatus) -> None:
    post = await db.get(Post, UUID(post_id))
    post.status = status.value
    await db.commit()


async def _live(client: AsyncClient, db: AsyncSession, headers: dict[str, str], **extra) -> str:
    post = await _create(client, headers, **extra)
    await _set_status(db, post["id"], PostStatus.ACTIVE)
    return post["id"]


@pytest.mark.asyncio
async def test_both_are_optional(client: AsyncClient, db_session: AsyncSession):
    _, asha = await _member(db_session, "Asha")
    post = await _create(client, asha)
    assert post["society"] is None
    assert post["for_someone_else"] is False
    assert (await _create(client, asha, society="  "))["society"] is None


@pytest.mark.asyncio
async def test_a_flat_number_is_refused(client: AsyncClient, db_session: AsyncSession):
    _, asha = await _member(db_session, "Asha")
    resp = await client.post("/v1/posts", json=PAYLOAD | {"society": "Palm Grove, Flat 1203"}, headers=asha)
    assert resp.status_code == 422
    assert "without a tower" in resp.text


@pytest.mark.asyncio
async def test_filter_finds_every_spelling_in_that_city_only(client: AsyncClient, db_session: AsyncSession):
    _, asha = await _member(db_session, "Asha")
    same = {
        await _live(client, db_session, asha, society="Palm Grove Heights"),
        await _live(client, db_session, asha, society="palm groove hts, sector 9"),
    }
    await _live(client, db_session, asha, society="Lotus Court")
    await _live(client, db_session, asha)
    await _live(client, db_session, asha, society="Palm Grove Heights", city="Nashik, Maharashtra")

    query = {"city": CITY, "society": "Palm Grove Heights"}
    feed = (await client.get("/v1/feed", params=query, headers=asha)).json()
    assert {item["id"] for item in feed["items"]} == same
    assert feed["total"] == 2

    listed = (await client.get("/v1/feed/societies", params={"city": CITY}, headers=asha)).json()["items"]
    assert [(s["name"], s["count"]) for s in listed] == [("Palm Grove Heights", 2), ("Lotus Court", 1)]


@pytest.mark.asyncio
async def test_a_society_needs_a_city(client: AsyncClient, db_session: AsyncSession):
    _, asha = await _member(db_session, "Asha")
    assert (await client.get("/v1/feed", params={"society": "Lotus Court"}, headers=asha)).status_code == 422
    assert (await client.get("/v1/feed/societies", headers=asha)).json() == {"items": []}


@pytest.mark.asyncio
async def test_societies_are_for_members_and_open_requests(client: AsyncClient, db_session: AsyncSession):
    _, asha = await _member(db_session, "Asha")
    ravi_user, ravi = await _member(db_session, "Ravi")
    live = await _live(client, db_session, asha, society="Lotus Court")
    await _create(client, asha, society="Draft Residency")

    assert (await client.get("/v1/feed/societies", params={"city": CITY})).status_code == 401
    listed = (await client.get("/v1/feed/societies", params={"city": CITY}, headers=ravi)).json()["items"]
    assert [s["name"] for s in listed] == ["Lotus Court"]

    # Signed-out visitors never get the society, or that it's for someone else.
    detail = await client.get(f"/v1/public/posts/{live}")
    feed = await client.get("/v1/public/posts", params={"city": CITY})
    for public in (detail, feed):
        assert public.status_code == 200
        assert "Lotus Court" not in public.text
        assert "someone_else" not in public.text

    # A block hides the society with the request.
    await client.post(f"/v1/users/{ravi_user.id}/block", headers=asha)
    hidden = await client.get("/v1/feed/societies", params={"city": CITY}, headers=ravi)
    assert hidden.json()["items"] == []


@pytest.mark.asyncio
async def test_the_author_can_take_the_society_off_a_live_request(client: AsyncClient, db_session: AsyncSession):
    _, asha = await _member(db_session, "Asha")
    _, ravi = await _member(db_session, "Ravi")
    live = await _live(client, db_session, asha, society="Lotus Court")

    refused = await client.delete(f"/v1/posts/{live}/society", headers=ravi)
    assert refused.status_code == 403
    resp = await client.delete(f"/v1/posts/{live}/society", headers=asha)
    assert resp.status_code == 200
    assert resp.json()["society"] is None
    listed = await client.get("/v1/feed/societies", params={"city": CITY}, headers=ravi)
    assert listed.json()["items"] == []


@pytest.mark.asyncio
async def test_asking_for_someone_else_needs_their_ok(client: AsyncClient, db_session: AsyncSession):
    _, asha = await _member(db_session, "Asha")
    resp = await client.post("/v1/posts", json=PAYLOAD | {"on_behalf_of": "family"}, headers=asha)
    assert resp.status_code == 422
    assert "OK with it" in resp.text


@pytest.mark.asyncio
async def test_only_the_author_sees_who_it_is_for(client: AsyncClient, db_session: AsyncSession):
    _, asha = await _member(db_session, "Asha")
    _, ravi = await _member(db_session, "Ravi")
    live = await _live(client, db_session, asha, on_behalf_of="family", on_behalf_consent=True)

    assert (await client.get(f"/v1/posts/{live}", headers=asha)).json()["on_behalf_of"] == "family"
    seen = (await client.get(f"/v1/posts/{live}", headers=ravi)).json()
    assert seen["for_someone_else"] is True
    assert seen["on_behalf_of"] is None
    card = (await client.get("/v1/feed", headers=ravi)).json()["items"][0]
    assert card["for_someone_else"] is True
    assert "on_behalf_of" not in card


@pytest.mark.asyncio
async def test_a_draft_can_change_both(client: AsyncClient, db_session: AsyncSession):
    _, asha = await _member(db_session, "Asha")
    draft = await _create(client, asha, society="Lotus Court", on_behalf_of="friend", on_behalf_consent=True)
    url = f"/v1/posts/{draft['id']}"

    kept = (await client.patch(url, json={"title": "Pick up medicines today"}, headers=asha)).json()
    assert (kept["society"], kept["on_behalf_of"]) == ("Lotus Court", "friend")
    cleared = (await client.patch(url, json={"society": None, "on_behalf_of": None}, headers=asha)).json()
    assert (cleared["society"], cleared["on_behalf_of"]) == (None, None)
    post = await db_session.get(Post, UUID(draft["id"]))
    assert post.society_key is None


@pytest.mark.asyncio
async def test_the_team_not_members_checks_requests_for_a_child(client: AsyncClient, db_session: AsyncSession):
    _, asha = await _member(db_session, "Asha")
    _, ravi = await _member(db_session, "Ravi")
    _, staff = await _member(db_session, "Staff", [UserRole.CASE_VERIFIER.value])
    for_child = await _create(client, asha, on_behalf_of="child", on_behalf_consent=True)
    for_self = await _create(client, asha, society="Lotus Court")
    for post in (for_child, for_self):
        await _set_status(db_session, post["id"], PostStatus.SUBMITTED)

    queue = (await client.get("/v1/community-verification/queue", headers=ravi)).json()
    assert [(i["post_id"], i["society"]) for i in queue["items"]] == [(for_self["id"], "Lotus Court")]
    vote = await client.post(
        f"/v1/community-verification/{for_child['id']}/vote", json={"decision": "approve"}, headers=ravi
    )
    assert vote.status_code == 403

    staff_queue = (await client.get("/v1/verification/queue", headers=staff)).json()["items"]
    assert {i["post_id"]: i["on_behalf_of"] for i in staff_queue} == {for_child["id"]: "child", for_self["id"]: None}
