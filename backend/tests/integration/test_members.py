"""The member list: who is on it, what it shows, and what its cache may and may not do."""

import base64
import json
from collections.abc import AsyncGenerator
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import event, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import local_cache
from app.core.constants import UserRole
from app.core.security import create_access_token
from app.models.privacy import UserBlock, UserPrivacySettings
from app.models.user import User, UserSkill
from app.services import member_list_service

URL = "/v1/members"


@pytest.fixture(autouse=True)
def _open_and_empty(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(member_list_service, "LIST_IS_OPEN", True)
    member_list_service.forget()


@pytest.fixture(params=[False, True], ids=["opt-in", "opt-out"])
def either_default(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> bool:
    monkeypatch.setattr(member_list_service, "LISTED_BY_DEFAULT", request.param)
    return request.param


@pytest.fixture
async def queries(engine) -> AsyncGenerator[list[str], None]:
    """Every statement sent to the database."""
    seen: list[str] = []

    def note(_conn, _cursor, statement, *_args) -> None:
        seen.append(statement)

    event.listen(engine.sync_engine, "before_cursor_execute", note)
    yield seen
    event.remove(engine.sync_engine, "before_cursor_execute", note)


async def add(
    db: AsyncSession,
    name: str,
    *,
    listed: bool | None = True,
    skills: tuple[str, ...] = (),
    show_full_city: bool = True,
    **fields,
) -> User:
    key = uuid4().hex
    member = User(
        **{
            "name": name,
            "phone": f"+91{int(key[:10], 16) % 10**10:010d}",
            "email": f"{key}@example.com",
            "city": "Mumbai, Maharashtra",
            "age_range": "25-34",
            "roles": [UserRole.HELPER.value, UserRole.HELP_SEEKER.value],
            "verification_level": 1,
            "email_verified": True,
            **fields,
        }
    )
    db.add(member)
    await db.flush()
    if listed is not None or not show_full_city:
        db.add(UserPrivacySettings(user_id=member.id, show_in_members=listed, show_full_city=show_full_city))
    db.add_all(UserSkill(user_id=member.id, skill=skill) for skill in skills)
    await db.commit()
    return member


def signed_in(member: User) -> dict[str, str]:
    token = create_access_token(
        subject=str(member.id), roles=member.roles, verification_level=member.verification_level
    )
    return {"Authorization": f"Bearer {token}"}


def names(response: Response) -> list[str]:
    assert response.status_code == 200, response.text
    return [item["name"] for item in response.json()["items"]]


# --- Who can look, and who is on it --------------------------------------------------


async def test_visitors_are_refused(client: AsyncClient, db_session: AsyncSession):
    await add(db_session, "Asha")
    assert (await client.get(URL)).status_code == 401
    assert (await client.get(URL, headers={"Authorization": "Bearer nonsense"})).status_code == 401


@pytest.mark.parametrize("gone", [{"is_active": False}, {"deleted_at": datetime(2026, 1, 1, tzinfo=UTC)}])
async def test_a_closed_account_is_refused(client: AsyncClient, db_session: AsyncSession, gone: dict):
    viewer = await add(db_session, "Vikram", **gone)
    assert (await client.get(URL, headers=signed_in(viewer))).status_code == 401


async def test_a_member_who_never_chose_follows_the_default(
    client: AsyncClient, db_session: AsyncSession, either_default: bool
):
    await add(db_session, "Chose yes", listed=True)
    await add(db_session, "Chose no", listed=False)
    await add(db_session, "Never opened settings", listed=None)
    await add(db_session, "Only hid their city", listed=None, show_full_city=False)
    viewer = await add(db_session, "Viewer", listed=False)

    shown = names(await client.get(URL, headers=signed_in(viewer)))

    assert "Chose yes" in shown
    assert "Chose no" not in shown
    assert ("Never opened settings" in shown) is either_default
    assert ("Only hid their city" in shown) is either_default


async def test_while_closed_nobody_sees_the_list_but_the_switch_works(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(member_list_service, "LIST_IS_OPEN", False)
    member = await add(db_session, "Asha", listed=None)
    headers = signed_in(member)

    response = await client.get(URL, headers=headers)
    assert response.status_code == 404
    assert "Asha" not in response.text

    settings = (await client.get("/v1/users/me", headers=headers)).json()["privacy_settings"]
    assert settings["show_in_members"] is True
    await client.patch("/v1/users/me/privacy", headers=headers, json={"show_in_members": False})
    settings = (await client.get("/v1/users/me", headers=headers)).json()["privacy_settings"]
    assert settings["show_in_members"] is False


async def test_leaves_out_accounts_that_are_not_in_good_standing(client: AsyncClient, db_session: AsyncSession):
    now = datetime.now(UTC)
    viewer = await add(db_session, "Viewer")
    await add(db_session, "Banned", is_active=False)
    await add(db_session, "Deleted", deleted_at=now)
    await add(db_session, "Restricted", suspended_until=now + timedelta(hours=3))
    await add(db_session, "Email not confirmed", verification_level=0)
    await add(db_session, "Under 18", age_range="13-17")
    await add(db_session, "Restriction over", suspended_until=now - timedelta(hours=3))

    assert names(await client.get(URL, headers=signed_in(viewer))) == ["Restriction over", "Viewer"]


# --- What it shows --------------------------------------------------------------------


async def test_shows_only_the_agreed_fields(client: AsyncClient, db_session: AsyncSession):
    member = await add(db_session, "Asha Rao", skills=("Hindi", "Driving"), bio="Private-ish", verification_level=2)
    await db_session.execute(
        update(UserPrivacySettings)
        .where(UserPrivacySettings.user_id == member.id)
        .values(show_email=True, show_phone=True)
    )
    await db_session.commit()

    response = await client.get(URL, headers=signed_in(member))

    assert response.json() == {
        "items": [
            {
                "name": "Asha Rao",
                "avatar_url": None,
                "city": "Mumbai, Maharashtra",
                "skills": ["Driving", "Hindi"],
                "verification_level": 2,
                "member_tag": None,
                "is_you": True,
            }
        ],
        "next_cursor": None,
        "you_are_listed": True,
        "cities": ["Mumbai, Maharashtra"],
        "skills": ["Driving", "Hindi"],
    }
    assert response.headers["cache-control"] == "private, no-store"


async def test_a_hidden_city_is_nowhere(client: AsyncClient, db_session: AsyncSession):
    viewer = await add(db_session, "Viewer")
    await add(db_session, "Hidden", city="Shimla, Himachal Pradesh", show_full_city=False)
    headers = signed_in(viewer)

    page = (await client.get(URL, headers=headers)).json()
    assert [(i["name"], i["city"]) for i in page["items"]] == [("Hidden", None), ("Viewer", "Mumbai, Maharashtra")]
    assert page["cities"] == ["Mumbai, Maharashtra"]
    # Guessing the city must not find them either.
    assert names(await client.get(URL, headers=headers, params={"city": "Shimla, Himachal Pradesh"})) == []


async def test_filters(client: AsyncClient, db_session: AsyncSession):
    viewer = await add(db_session, "Viewer")
    await add(db_session, "Delhi driver", city="Delhi, Delhi", skills=("driving",))
    await add(db_session, "Delhi teacher", city="Delhi, Delhi", skills=("Teaching",))
    await add(db_session, "Mumbai driver", skills=("Driving", "Hindi"))
    await add(db_session, "Not listed", listed=False, city="Goa, Goa", skills=("Magic",))
    headers = signed_in(viewer)

    async def shown(**params: str) -> list[str]:
        return names(await client.get(URL, headers=headers, params=params))

    assert await shown(city="Delhi, Delhi") == ["Delhi driver", "Delhi teacher"]
    assert await shown(skill="DRIVING") == ["Delhi driver", "Mumbai driver"]
    assert await shown(city="Delhi, Delhi", skill="Driving") == ["Delhi driver"]
    choices = (await client.get(URL, headers=headers)).json()
    assert choices["cities"] == ["Delhi, Delhi", "Mumbai, Maharashtra"]
    assert [s.lower() for s in choices["skills"]] == ["driving", "hindi", "teaching"]


async def test_pages_cover_everyone_once(client: AsyncClient, db_session: AsyncSession):
    # The same name many times over: only the id tells them apart.
    for n in range(member_list_service.PAGE_SIZE * 2 + 5):
        await add(db_session, "same name" if n % 2 else "Same Name", skills=(f"skill {n}",))
    viewer = await add(db_session, "Aaa viewer", listed=False)

    seen: list[str] = []
    cursor, sizes = None, []
    while True:
        params = {"cursor": cursor} if cursor else {}
        page = (await client.get(URL, headers=signed_in(viewer), params=params)).json()
        assert (page["cities"] is None) is bool(cursor)
        sizes.append(len(page["items"]))
        seen += [item["skills"][0] for item in page["items"]]
        cursor = page["next_cursor"]
        if not cursor:
            break

    assert sizes == [24, 24, 5]
    assert len(seen) == len(set(seen)) == 53


@pytest.mark.parametrize(
    "cursor",
    [
        "%%%",
        "abc",
        "e30",
        *(
            base64.urlsafe_b64encode(json.dumps(v).encode()).decode()
            for v in (["a"], ["a", 5], [1, 2], ["a\x00", "0b7c2f0e-3c1a-4e55-9d5e-6a1f2b3c4d5e"], None)
        ),
    ],
)
async def test_a_broken_cursor_is_a_clear_error(client: AsyncClient, db_session: AsyncSession, cursor: str):
    viewer = await add(db_session, "Viewer")
    response = await client.get(URL, headers=signed_in(viewer), params={"cursor": cursor})
    assert response.status_code == 422


async def test_members_pick_their_own_tag_from_the_list_only(client: AsyncClient, db_session: AsyncSession):
    member = await add(db_session, "Asha")
    headers = signed_in(member)

    async def tag_after(value: str | None) -> tuple[int, str | None]:
        saved = await client.patch("/v1/users/me", headers=headers, json={"member_tag": value})
        return saved.status_code, (await client.get(URL, headers=headers)).json()["items"][0]["member_tag"]

    assert await tag_after("student") == (200, "student")
    for posing in ("admin", "HealAll team", "doctor", "verifier", "Student ✓", ""):
        assert await tag_after(posing) == (422, "student")
    # Saving something else leaves the tag alone; null takes it off.
    await client.patch("/v1/users/me", headers=headers, json={"bio": "Hello"})
    assert (await client.get("/v1/users/me", headers=headers)).json()["member_tag"] == "student"
    assert await tag_after(None) == (200, None)


# --- The cache ------------------------------------------------------------------------


async def test_a_warm_view_reads_nothing_from_the_database(
    client: AsyncClient, db_session: AsyncSession, queries: list[str]
):
    viewer = await add(db_session, "Viewer")
    other = await add(db_session, "Other")
    queries.clear()

    await client.get(URL, headers=signed_in(viewer))
    assert len([q for q in queries if q.startswith(("SELECT", "WITH"))]) == 3
    queries.clear()
    assert names(await client.get(URL, headers=signed_in(viewer))) == ["Other", "Viewer"]
    assert queries == []
    # Another member only has themselves looked up: the pages are shared.
    assert names(await client.get(URL, headers=signed_in(other))) == ["Other", "Viewer"]
    assert len(queries) == 1


async def test_a_block_hides_both_from_each_other_in_the_shared_page(client: AsyncClient, db_session: AsyncSession):
    asha, bala, chitra = [await add(db_session, name) for name in ("Asha", "Bala", "Chitra")]
    for member in (asha, bala, chitra):
        assert names(await client.get(URL, headers=signed_in(member))) == ["Asha", "Bala", "Chitra"]

    assert (await client.post(f"/v1/users/{bala.id}/block", headers=signed_in(asha))).status_code == 201

    assert names(await client.get(URL, headers=signed_in(asha))) == ["Asha", "Chitra"]
    assert names(await client.get(URL, headers=signed_in(bala))) == ["Bala", "Chitra"]
    assert names(await client.get(URL, headers=signed_in(chitra))) == ["Asha", "Bala", "Chitra"]

    assert (await client.delete(f"/v1/users/{bala.id}/block", headers=signed_in(asha))).status_code == 204
    assert names(await client.get(URL, headers=signed_in(bala))) == ["Asha", "Bala", "Chitra"]


async def test_leaving_and_joining_show_at_once_here(client: AsyncClient, db_session: AsyncSession):
    member, viewer = await add(db_session, "Member"), await add(db_session, "Viewer")
    assert names(await client.get(URL, headers=signed_in(viewer))) == ["Member", "Viewer"]

    response = await client.patch("/v1/users/me/privacy", headers=signed_in(member), json={"show_in_members": False})
    assert response.json()["show_in_members"] is False
    assert names(await client.get(URL, headers=signed_in(viewer))) == ["Viewer"]
    assert (await client.get(URL, headers=signed_in(member))).json()["you_are_listed"] is False

    await client.patch("/v1/users/me/privacy", headers=signed_in(member), json={"show_in_members": True})
    assert names(await client.get(URL, headers=signed_in(viewer))) == ["Member", "Viewer"]
    # Saving something else leaves the choice alone.
    await client.patch("/v1/users/me/privacy", headers=signed_in(member), json={"show_full_city": False})
    page = (await client.get(URL, headers=signed_in(viewer))).json()["items"]
    assert [(i["name"], i["city"]) for i in page] == [("Member", None), ("Viewer", "Mumbai, Maharashtra")]
    assert (await client.get("/v1/users/me", headers=signed_in(member))).json()["privacy_settings"][
        "show_in_members"
    ] is True


async def test_deleting_or_banning_shows_at_once_here(client: AsyncClient, db_session: AsyncSession):
    leaving, banned, moderator = [await add(db_session, n) for n in ("Leaving", "Banned", "Moderator")]
    moderator.roles = [UserRole.MODERATOR.value]
    await db_session.commit()
    assert names(await client.get(URL, headers=signed_in(moderator))) == ["Banned", "Leaving", "Moderator"]

    assert (await client.delete("/v1/users/me", headers=signed_in(leaving))).status_code == 204
    assert names(await client.get(URL, headers=signed_in(moderator))) == ["Banned", "Moderator"]

    response = await client.post(
        "/v1/moderation/actions",
        headers=signed_in(moderator),
        json={"target_user_id": str(banned.id), "action": "ban", "reason": "Asked members for money"},
    )
    assert response.status_code in {200, 201}, response.text
    assert names(await client.get(URL, headers=signed_in(moderator))) == ["Moderator"]
    # And they can't look themselves.
    assert (await client.get(URL, headers=signed_in(banned))).status_code == 401


async def test_a_change_made_elsewhere_shows_within_a_minute(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
):
    """As when another instance handled it: nothing clears this one's copy."""
    member, viewer = await add(db_session, "Member"), await add(db_session, "Viewer")
    third = await add(db_session, "Third")
    now = [1_000_000.0]
    monkeypatch.setattr(local_cache.time, "time", lambda: now[0])
    assert names(await client.get(URL, headers=signed_in(viewer))) == ["Member", "Third", "Viewer"]

    await db_session.execute(
        update(UserPrivacySettings).where(UserPrivacySettings.user_id == member.id).values(show_in_members=False)
    )
    db_session.add(UserBlock(blocker_id=third.id, blocked_id=viewer.id))
    await db_session.commit()

    now[0] += member_list_service.CACHE_SECONDS
    assert member_list_service.CACHE_SECONDS <= 60
    assert names(await client.get(URL, headers=signed_in(viewer))) == ["Viewer"]


# --- Slowing down copying -------------------------------------------------------------


async def test_the_limit_follows_the_member_not_the_network(client: AsyncClient, db_session: AsyncSession):
    copier, neighbour = await add(db_session, "Copier"), await add(db_session, "Neighbour")
    for n in range(20):
        response = await client.get(URL, headers={**signed_in(copier), "cf-connecting-ip": f"203.0.113.{n}"})
        assert response.status_code == 200
    network = {"cf-connecting-ip": "203.0.113.200"}
    assert (await client.get(URL, headers={**signed_in(copier), **network})).status_code == 429
    assert (await client.get(URL, headers={**signed_in(neighbour), **network})).status_code == 200
