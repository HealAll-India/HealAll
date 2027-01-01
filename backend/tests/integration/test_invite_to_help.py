"""Anyone may have an account, but helping on a case needs an invite code."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole, VerificationLevel
from app.models.case import Case
from app.models.invite import InviteCode
from app.models.user import User
from tests.integration.test_address_access import _auth, _live_case, _user


@pytest.fixture
async def people(db_session: AsyncSession) -> tuple[Case, User, User]:
    """An open case, its author, and a member who joined without a code."""
    author = await _user(db_session, "0201", UserRole.HELP_SEEKER.value)
    case = await _live_case(db_session, author, await _user(db_session, "0202", UserRole.CASE_VERIFIER.value))
    newcomer = await _user(db_session, "0203")
    newcomer.joined_without_invite = True
    author.verification_level = newcomer.verification_level = VerificationLevel.PHONE_EMAIL_VERIFIED.value
    await db_session.commit()
    return case, author, newcomer


async def _code(db: AsyncSession, uses: int = 1, days: int = 1) -> str:
    code = f"HEAL-{uuid4().hex[:8].upper()}"
    db.add(
        InviteCode(code=code, created_by=uuid4(), max_uses=uses, expires_at=datetime.now(UTC) + timedelta(days=days))
    )
    await db.commit()
    return code


async def _needs_invite(client: AsyncClient, case: Case, user: User) -> tuple[bool, bool]:
    """What the post and the profile each tell the member."""
    post = await client.get(f"/v1/posts/{case.post_id}", headers=_auth(user))
    me = await client.get("/v1/users/me", headers=_auth(user))
    return post.json()["case"]["needs_invite"], me.json()["needs_invite"]


async def test_helping_waits_for_a_code(client: AsyncClient, db_session: AsyncSession, people):
    case, author, newcomer = people
    url = f"/v1/cases/{case.id}/helpers"
    assert await _needs_invite(client, case, newcomer) == (True, True)
    refused = await client.post(url, headers=_auth(newcomer))
    assert refused.status_code == 403
    assert "invite code" in refused.json()["error"]["message"]
    assert (await client.get(url, headers=_auth(author))).json() == []

    added = await client.post(
        "/v1/users/me/invite", json={"invite_code": f" {(await _code(db_session)).lower()} "}, headers=_auth(newcomer)
    )
    assert added.status_code == 204, added.text
    assert await _needs_invite(client, case, newcomer) == (False, False)
    assert (await client.post(url, headers=_auth(newcomer))).status_code == 201


async def test_everything_else_is_open_without_a_code(client: AsyncClient, people):
    case, author, newcomer = people
    feed = await client.get("/v1/feed?city=Pune", headers=_auth(newcomer))
    assert [item["id"] for item in feed.json()["items"]] == [str(case.post_id)]
    comment = await client.post(
        f"/v1/posts/{case.post_id}/comments", json={"body": "The clinic is open today"}, headers=_auth(newcomer)
    )
    assert comment.status_code == 201, comment.text


async def test_a_code_that_cannot_be_used_changes_nothing(client: AsyncClient, db_session: AsyncSession, people):
    case, _author, newcomer = people
    for code in ("HEAL-NOTREAL", await _code(db_session, days=-1), await _code(db_session, uses=0)):
        resp = await client.post("/v1/users/me/invite", json={"invite_code": code}, headers=_auth(newcomer))
        assert resp.status_code in (404, 410), resp.text
    assert await _needs_invite(client, case, newcomer) == (True, True)


async def test_members_with_an_invite_keep_their_codes(client: AsyncClient, db_session: AsyncSession, people):
    case, author, _newcomer = people
    code = await _code(db_session)
    resp = await client.post("/v1/users/me/invite", json={"invite_code": code}, headers=_auth(author))
    assert resp.status_code == 409
    invited = await _user(db_session, "0204")
    await db_session.commit()
    assert (await client.post(f"/v1/cases/{case.id}/helpers", headers=_auth(invited))).status_code == 201


async def test_a_coordinator_needs_an_invite_too(client: AsyncClient, db_session: AsyncSession, people):
    case, _author, newcomer = people
    admin = await _user(db_session, "0205", UserRole.ADMIN.value)
    await db_session.commit()
    url, body = f"/v1/cases/{case.id}", {"owner_id": str(newcomer.id)}
    assert (await client.patch(url, json=body, headers=_auth(admin))).status_code == 403
    newcomer.joined_without_invite = False
    await db_session.commit()
    assert (await client.patch(url, json=body, headers=_auth(admin))).status_code == 200
