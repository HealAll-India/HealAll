"""While ID checks are on, a newly accepted helper sees the exact address only once their ID is verified."""

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import UserRole, VerificationLevel
from app.models.case import Case, CaseHelper, CaseHelperStatus
from app.models.post import Post
from app.models.user import User
from tests.integration.test_address_access import ADDRESS, _auth, _live_case, _sees_address, _user

pytestmark = pytest.mark.asyncio


@pytest.fixture
def checks_on(monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "ID_VERIFICATION_ENABLED", True)


@pytest.fixture
async def people(db_session: AsyncSession) -> tuple[Case, User, User]:
    """An open case, its author and someone who asked to help."""
    author = await _user(db_session, "0101", UserRole.HELP_SEEKER.value)
    case = await _live_case(db_session, author, await _user(db_session, "0102", UserRole.CASE_VERIFIER.value))
    helper = await _user(db_session, "0103")
    author.verification_level = helper.verification_level = VerificationLevel.PHONE_EMAIL_VERIFIED.value
    db_session.add(CaseHelper(case_id=case.id, user_id=helper.id, status=CaseHelperStatus.PENDING.value))
    await db_session.commit()
    return case, author, helper


async def _set_level(db: AsyncSession, user: User, level: VerificationLevel) -> None:
    user.verification_level = level.value
    await db.commit()


async def _accept(client: AsyncClient, case: Case, author: User, helper: User) -> None:
    response = await client.post(f"/v1/cases/{case.id}/helpers/{helper.id}/accept", headers=_auth(author))
    assert response.status_code == 200, response.text


async def _get(client: AsyncClient, path: str, user: User):
    response = await client.get(path, headers=_auth(user))
    assert response.status_code == 200, response.text
    return response.json()


async def test_an_accepted_helper_waits_for_an_id(client, db_session, people, checks_on):
    case, author, helper = people
    await _accept(client, case, author, helper)

    assert not await _sees_address(client, case, helper)
    assert (await _get(client, f"/v1/posts/{case.post_id}", helper))["case"]["needs_id"] is True
    # The case itself is open to them, says why, and holds no address.
    page = await client.get(f"/v1/cases/{case.id}", headers=_auth(helper))
    assert page.json()["viewer_needs_id"] is True
    assert ADDRESS not in page.text
    assert await _get(client, f"/v1/cases/{case.id}/notes", helper) == []

    await _set_level(db_session, helper, VerificationLevel.ID_VERIFIED)
    assert await _sees_address(client, case, helper)
    assert (await _get(client, f"/v1/posts/{case.post_id}", helper))["case"]["needs_id"] is False
    assert (await _get(client, f"/v1/cases/{case.id}", helper))["viewer_needs_id"] is False

    # Removing the check, or a new name, takes the address away again.
    await _set_level(db_session, helper, VerificationLevel.PHONE_EMAIL_VERIFIED)
    assert not await _sees_address(client, case, helper)


async def test_helpers_accepted_before_keep_the_address(client, people, monkeypatch):
    case, author, helper = people
    await _accept(client, case, author, helper)
    monkeypatch.setattr(get_settings(), "ID_VERIFICATION_ENABLED", True)
    assert await _sees_address(client, case, helper)
    assert (await _get(client, f"/v1/cases/{case.id}", helper))["viewer_needs_id"] is False


async def test_coming_back_after_leaving_follows_the_new_rule(client, people, monkeypatch):
    case, author, helper = people
    await _accept(client, case, author, helper)
    monkeypatch.setattr(get_settings(), "ID_VERIFICATION_ENABLED", True)
    left = await client.delete(f"/v1/cases/{case.id}/helpers/{helper.id}", headers=_auth(helper))
    asked = await client.post(f"/v1/cases/{case.id}/helpers", headers=_auth(helper))
    assert (left.status_code, asked.status_code) == (200, 201)
    await _accept(client, case, author, helper)
    assert not await _sees_address(client, case, helper)


async def test_switching_checks_off_lifts_the_rule(client, people, monkeypatch, checks_on):
    case, author, helper = people
    await _accept(client, case, author, helper)
    monkeypatch.setattr(get_settings(), "ID_VERIFICATION_ENABLED", False)
    assert await _sees_address(client, case, helper)
    assert (await _get(client, f"/v1/posts/{case.post_id}", helper))["case"]["needs_id"] is False


async def test_the_author_sees_who_is_verified_before_accepting(client, db_session, people, checks_on):
    case, author, helper = people

    async def row():
        return (await _get(client, f"/v1/cases/{case.id}/helpers", author))[0]

    assert ((await row())["member"]["id_verified"], (await row())["sees_address"]) == (False, False)
    await _accept(client, case, author, helper)
    assert ((await row())["status"], (await row())["sees_address"]) == ("active", False)
    await _set_level(db_session, helper, VerificationLevel.ID_VERIFIED)
    assert ((await row())["member"]["id_verified"], (await row())["sees_address"]) == (True, True)


async def test_asking_and_offering_never_need_an_id(client, db_session, people, checks_on):
    case, author, _helper = people
    # The author isn't verified: their request is on the feed all the same, and they see their own address.
    feed = (await _get(client, "/v1/feed?city=Pune", author))["items"]
    assert [item["author"]["id_verified"] for item in feed] == [False]
    assert await _sees_address(client, case, author)
    assert (await _get(client, f"/v1/posts/{case.post_id}", author))["author"]["id_verified"] is False
    newcomer = await _user(db_session, "0104")
    await db_session.commit()
    offered = await client.post(f"/v1/cases/{case.id}/helpers", headers=_auth(newcomer))
    assert offered.status_code == 201


async def test_nobody_is_called_unverified_while_checks_are_off(client, people):
    case, author, helper = people
    assert (await _get(client, f"/v1/posts/{case.post_id}", helper))["author"]["id_verified"] is None
    assert (await _get(client, f"/v1/cases/{case.id}/helpers", author))[0]["member"]["id_verified"] is None


async def test_staff_and_the_coordinator_are_not_part_of_the_rule(client, db_session, people, checks_on):
    case, _author, _helper = people
    admin = await _user(db_session, "0105", UserRole.ADMIN.value)
    coordinator = await _user(db_session, "0106")
    case.owner_id = coordinator.id
    await db_session.commit()
    post = await db_session.scalar(select(Post).where(Post.id == case.post_id))
    checked_by = await db_session.scalar(select(User).where(User.phone == "+914666660102"))
    assert post and checked_by
    for person in (admin, coordinator, checked_by):
        assert await _sees_address(client, case, person)
