"""Restrict and timed suspensions must actually do what moderators expect.

- Restricted: can sign in and read, but can't post, comment, message or offer help.
- Suspended for a time: locked out until the end time, then back automatically.
- Banned: locked out for good, even when the ban came on top of a suspension.
"""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole
from app.core.exceptions import UnauthenticatedException
from app.core.security import create_access_token
from app.models.report import ModerationActionType
from app.models.user import User
from app.services import auth_service

POST = {
    "title": "Need help with groceries",
    "description": "I am unable to go out and need someone to buy groceries for me this week.",
    "category": "on_ground",
    "urgency": "normal",
    "city": "Mumbai",
    "address": "Near Bandra West Market",
    "pincode": "400050",
}


def _headers(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
    return {"Authorization": f"Bearer {token}"}


async def _user(db: AsyncSession, name: str, roles: list[str] | None = None, **state) -> User:
    user = User(
        name=name,
        phone=f"+9199{uuid4().int % 10**8:08d}",
        email=f"{uuid4().hex[:10]}@example.com",
        city="Pune",
        age_range="25-34",
        roles=roles or [UserRole.HELPER.value, UserRole.HELP_SEEKER.value],
        verification_level=1,
        **state,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


def _in(hours: float) -> datetime:
    return datetime.now(UTC) + timedelta(hours=hours)


# ---------------------------------------------------------------- restrict


@pytest.mark.asyncio
async def test_restricted_member_can_read_but_not_post_comment_message_or_offer_help(
    client: AsyncClient, db_session: AsyncSession
):
    other = await _user(db_session, "Other Member")
    member = await _user(db_session, "Restricted Member", suspended_until=_in(24))
    headers = _headers(member)
    some_id = uuid4()

    assert (await client.get("/v1/users/me", headers=headers)).status_code == 200

    blocked = [
        ("POST", "/v1/posts", POST),
        ("PATCH", f"/v1/posts/{some_id}", {"title": "A new title for this"}),
        ("POST", f"/v1/posts/{some_id}/submit", None),
        ("POST", f"/v1/posts/{some_id}/comments", {"content": "Hello there"}),
        ("POST", "/v1/messages/request-consent", {"recipient_id": str(other.id), "message": "Hi"}),
        ("POST", f"/v1/messages/consent/{some_id}/accept", None),
        ("POST", f"/v1/messages/conversations/{some_id}", {"content": "Hi"}),
        ("POST", f"/v1/cases/{some_id}/helpers", {"message": "I can help"}),
        ("POST", f"/v1/cases/{some_id}/notes", {"content": "A note"}),
        ("POST", f"/v1/community-verification/{some_id}/vote", {"decision": "approve"}),
        ("POST", "/v1/uploads/post-attachment", {"content_type": "image/jpeg"}),
    ]
    for method, path, body in blocked:
        response = await client.request(method, path, json=body, headers=headers)
        assert response.status_code == 403, (method, path, response.text)
        assert "restricted until" in response.text, (method, path, response.text)


@pytest.mark.asyncio
async def test_restricted_member_can_still_report_and_block(client: AsyncClient, db_session: AsyncSession):
    other = await _user(db_session, "Other Member")
    member = await _user(db_session, "Restricted Member", suspended_until=_in(24))
    headers = _headers(member)

    report = await client.post(
        "/v1/reports",
        json={"target_type": "user", "target_id": str(other.id), "reason": "spam"},
        headers=headers,
    )
    assert report.status_code == 201, report.text
    block = await client.post(f"/v1/users/{other.id}/block", headers=headers)
    assert block.status_code == 201, block.text


@pytest.mark.asyncio
async def test_restriction_ends_by_itself(client: AsyncClient, db_session: AsyncSession):
    member = await _user(db_session, "Formerly Restricted", suspended_until=_in(-1))
    response = await client.post("/v1/posts", json=POST, headers=_headers(member))
    assert response.status_code == 201, response.text


@pytest.mark.asyncio
async def test_restrict_through_the_api_takes_effect(client: AsyncClient, db_session: AsyncSession):
    admin = await _user(db_session, "Admin", roles=[UserRole.ADMIN.value])
    member = await _user(db_session, "Member")
    action = await client.post(
        "/v1/moderation/actions",
        json={"target_user_id": str(member.id), "action": "restrict", "reason": "Spam posts.", "duration_hours": 24},
        headers=_headers(admin),
    )
    assert action.status_code == 201, action.text
    response = await client.post("/v1/posts", json=POST, headers=_headers(member))
    assert response.status_code == 403, response.text


# ---------------------------------------------------------------- suspend


@pytest.mark.asyncio
async def test_timed_suspension_locks_the_member_out_until_it_ends(client: AsyncClient, db_session: AsyncSession):
    member = await _user(db_session, "Suspended", is_active=False, suspended_until=_in(24))
    assert (await client.get("/v1/users/me", headers=_headers(member))).status_code == 401
    with pytest.raises(UnauthenticatedException):
        await auth_service.create_tokens(db_session, member)


@pytest.mark.asyncio
async def test_timed_suspension_ends_by_itself(client: AsyncClient, db_session: AsyncSession):
    member = await _user(db_session, "Suspension Over", is_active=False, suspended_until=_in(-0.1))

    response = await client.get("/v1/users/me", headers=_headers(member))
    assert response.status_code == 200, response.text
    await db_session.refresh(member)
    assert member.is_active is True
    assert member.suspended_until is None
    # Not restricted afterwards either.
    assert (await client.post("/v1/posts", json=POST, headers=_headers(member))).status_code == 201


@pytest.mark.asyncio
async def test_sign_in_works_once_a_timed_suspension_has_ended(db_session: AsyncSession):
    member = await _user(db_session, "Back Again", is_active=False, suspended_until=_in(-1))
    access, refresh = await auth_service.create_tokens(db_session, member)
    assert access and refresh
    assert member.is_active is True


# ---------------------------------------------------------------- ban


@pytest.mark.asyncio
async def test_ban_never_ends(client: AsyncClient, db_session: AsyncSession):
    member = await _user(db_session, "Banned", is_active=False, suspended_until=None)
    assert (await client.get("/v1/users/me", headers=_headers(member))).status_code == 401
    with pytest.raises(UnauthenticatedException):
        await auth_service.create_tokens(db_session, member)
    await db_session.refresh(member)
    assert member.is_active is False


@pytest.mark.asyncio
async def test_ban_on_top_of_a_suspension_stays_a_ban(client: AsyncClient, db_session: AsyncSession):
    admin = await _user(db_session, "Admin", roles=[UserRole.ADMIN.value])
    member = await _user(db_session, "Member")
    for action in ("suspend", "ban"):
        response = await client.post(
            "/v1/moderation/actions",
            json={"target_user_id": str(member.id), "action": action, "reason": "Abuse.", "duration_hours": 1},
            headers=_headers(admin),
        )
        assert response.status_code == 201, response.text

    await db_session.refresh(member)
    assert member.is_active is False
    assert member.suspended_until is None
    assert (await client.get("/v1/users/me", headers=_headers(member))).status_code == 401


@pytest.mark.asyncio
@pytest.mark.parametrize("action", [ModerationActionType.SUSPEND.value, ModerationActionType.RESTRICT.value])
async def test_a_later_suspend_or_restrict_never_turns_a_ban_into_a_timed_one(
    client: AsyncClient, db_session: AsyncSession, action: str
):
    admin = await _user(db_session, "Admin", roles=[UserRole.ADMIN.value])
    member = await _user(db_session, "Banned", is_active=False, suspended_until=None)
    response = await client.post(
        "/v1/moderation/actions",
        json={"target_user_id": str(member.id), "action": action, "reason": "Again.", "duration_hours": 1},
        headers=_headers(admin),
    )
    assert response.status_code == 409, response.text
    assert "banned" in response.text
    await db_session.refresh(member)
    assert member.is_active is False
    assert member.suspended_until is None
