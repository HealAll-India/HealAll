"""Integration tests for the reports API endpoints."""

from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole
from app.core.security import create_access_token
from app.models.comment import Comment
from app.models.message import Conversation, DMConsentRequest, DMConsentStatus, Message
from app.models.post import Post, PostCategory, PostStatus, PostUrgency
from app.models.report import Report, ReportReason, ReportStatus, ReportTargetType
from app.models.user import User

TEAM = (UserRole.MODERATOR, UserRole.ADMIN, UserRole.HEAD_ADMIN)

# ---------------------------------------------------------------------------
# Shared fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
async def regular_user(db_session: AsyncSession) -> User:
    """Create a regular user with helper + help_seeker roles."""
    user = User(
        name="Regular User",
        phone="+911111111101",
        email="regular@example.com",
        city="Mumbai",
        age_range="18-24",
        roles=[UserRole.HELPER.value, UserRole.HELP_SEEKER.value],
    )
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.fixture
async def admin_user(db_session: AsyncSession) -> User:
    """Create an admin user by directly setting the admin role in the DB."""
    user = User(
        name="Admin User",
        phone="+911111111102",
        email="admin@example.com",
        city="Delhi",
        age_range="25-34",
        roles=[UserRole.ADMIN.value],
    )
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.fixture
async def target_user(db_session: AsyncSession) -> User:
    """Create a second regular user to be the target of reports."""
    user = User(
        name="Target User",
        phone="+911111111103",
        email="target@example.com",
        city="Pune",
        age_range="25-34",
        roles=[UserRole.HELP_SEEKER.value],
    )
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.fixture
async def submitted_post(db_session: AsyncSession, target_user: User) -> Post:
    """Create a submitted post authored by target_user."""
    post = Post(
        author_id=target_user.id,
        title="Help needed with rent",
        description="I need urgent financial assistance for rent.",
        category=PostCategory.URGENT.value,
        urgency=PostUrgency.HIGH.value,
        city="Pune",
        status=PostStatus.SUBMITTED.value,
    )
    db_session.add(post)
    await db_session.commit()
    await db_session.refresh(post)
    return post


@pytest.fixture
async def active_post(db_session: AsyncSession, target_user: User) -> Post:
    """Create a live post authored by target_user."""
    post = Post(
        author_id=target_user.id,
        title="Need a wheelchair for a week",
        description="My mother is recovering from surgery and needs a wheelchair.",
        category=PostCategory.URGENT.value,
        urgency=PostUrgency.HIGH.value,
        city="Pune",
        status=PostStatus.ACTIVE.value,
    )
    db_session.add(post)
    await db_session.commit()
    await db_session.refresh(post)
    return post


def _auth_headers(user: User) -> dict[str, str]:
    """Build a Bearer token header for the given user."""
    token = create_access_token(
        subject=str(user.id),
        roles=user.roles,
        verification_level=user.verification_level,
    )
    return {"Authorization": f"Bearer {token}"}


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_report_post(
    client: AsyncClient,
    regular_user: User,
    active_post: Post,
):
    """Authenticated user can create a report against a post."""
    payload = {
        "target_type": ReportTargetType.POST.value,
        "target_id": str(active_post.id),
        "reason": ReportReason.SPAM.value,
        "description": "This post looks like spam.",
    }

    response = await client.post(
        "/v1/reports",
        json=payload,
        headers=_auth_headers(regular_user),
    )

    assert response.status_code == 201, response.text
    data = response.json()
    assert data["target_type"] == ReportTargetType.POST.value
    assert data["target_id"] == str(active_post.id)
    assert data["reason"] == ReportReason.SPAM.value
    assert data["status"] == ReportStatus.PENDING.value
    assert data["reporter_id"] == str(regular_user.id)


@pytest.mark.asyncio
async def test_report_hidden_post_not_found(
    client: AsyncClient,
    db_session: AsyncSession,
    regular_user: User,
    target_user: User,
    submitted_post: Post,
):
    """A post that isn't live can't be reported, even by its author: moderators couldn't open it."""
    for reporter in (regular_user, target_user):
        response = await client.post(
            "/v1/reports",
            json={
                "target_type": ReportTargetType.POST.value,
                "target_id": str(submitted_post.id),
                "reason": ReportReason.SPAM.value,
            },
            headers=_auth_headers(reporter),
        )
        assert response.status_code == 404, response.text

    count = await db_session.execute(select(func.count(Report.id)).where(Report.target_id == submitted_post.id))
    assert count.scalar_one() == 0


@pytest.mark.asyncio
async def test_report_user(
    client: AsyncClient,
    regular_user: User,
    target_user: User,
):
    """Authenticated user can create a report against another user."""
    payload = {
        "target_type": ReportTargetType.USER.value,
        "target_id": str(target_user.id),
        "reason": ReportReason.HARASSMENT.value,
        "description": "This user is harassing me.",
    }

    response = await client.post(
        "/v1/reports",
        json=payload,
        headers=_auth_headers(regular_user),
    )

    assert response.status_code == 201, response.text
    data = response.json()
    assert data["target_type"] == ReportTargetType.USER.value
    assert data["target_id"] == str(target_user.id)
    assert data["reason"] == ReportReason.HARASSMENT.value
    assert data["status"] == ReportStatus.PENDING.value


@pytest.mark.asyncio
async def test_report_duplicate(
    client: AsyncClient,
    regular_user: User,
    target_user: User,
):
    """Reporter cannot file a second report against the same target."""
    payload = {
        "target_type": ReportTargetType.USER.value,
        "target_id": str(target_user.id),
        "reason": ReportReason.FRAUD.value,
    }
    headers = _auth_headers(regular_user)

    first = await client.post("/v1/reports", json=payload, headers=headers)
    assert first.status_code == 201, first.text

    second = await client.post("/v1/reports", json=payload, headers=headers)
    assert second.status_code == 409, second.text


@pytest.mark.asyncio
async def test_list_reports_admin(
    client: AsyncClient,
    db_session: AsyncSession,
    admin_user: User,
    regular_user: User,
    target_user: User,
):
    """Admin can list all reports (filtered to pending by default)."""
    # Seed one report directly so there is something to list.
    report = Report(
        reporter_id=regular_user.id,
        target_type=ReportTargetType.USER.value,
        target_id=target_user.id,
        reason=ReportReason.SPAM.value,
        status=ReportStatus.PENDING.value,
    )
    db_session.add(report)
    await db_session.commit()

    response = await client.get(
        "/v1/reports",
        headers=_auth_headers(admin_user),
    )

    assert response.status_code == 200, response.text
    data = response.json()
    assert "items" in data
    assert "total" in data
    assert "page" in data
    assert data["total"] >= 1
    assert all(item["status"] == ReportStatus.PENDING.value for item in data["items"])


@pytest.mark.asyncio
async def test_list_reports_user_forbidden(
    client: AsyncClient,
    regular_user: User,
):
    """Regular user (no moderator role) receives 403 when listing reports."""
    response = await client.get(
        "/v1/reports",
        headers=_auth_headers(regular_user),
    )

    assert response.status_code == 403, response.text


@pytest.mark.asyncio
async def test_report_unauthenticated(
    client: AsyncClient,
    target_user: User,
):
    """Unauthenticated request to create a report returns 401."""
    payload = {
        "target_type": ReportTargetType.USER.value,
        "target_id": str(target_user.id),
        "reason": ReportReason.SPAM.value,
    }

    response = await client.post("/v1/reports", json=payload)

    assert response.status_code == 401, response.text


@pytest.mark.asyncio
async def test_report_nonexistent_target(
    client: AsyncClient,
    regular_user: User,
):
    """Reporting a target that does not exist returns 404."""
    payload = {
        "target_type": ReportTargetType.USER.value,
        "target_id": str(uuid4()),
        "reason": ReportReason.SPAM.value,
    }

    response = await client.post(
        "/v1/reports",
        json=payload,
        headers=_auth_headers(regular_user),
    )

    assert response.status_code == 404, response.text


# ---------------------------------------------------------------------------
# Who may report what, and who reads the report
# ---------------------------------------------------------------------------


async def _member(db: AsyncSession, number: int, *roles: UserRole) -> User:
    user = User(
        name=f"Member {number}",
        phone=f"+9111111112{number:02d}",
        email=f"report_member_{number}@example.com",
        city="Pune",
        age_range="25-34",
        roles=[role.value for role in roles] or [UserRole.HELPER.value],
    )
    db.add(user)
    await db.flush()
    return user


async def _written_by(db: AsyncSession, member: User, other: User) -> dict[ReportTargetType, UUID]:
    """One of each thing that can be reported, all by ``member``. The chat is with ``other``."""
    post = Post(
        author_id=member.id,
        title="Need a wheelchair for a week",
        description="My mother is recovering from surgery and needs a wheelchair.",
        category=PostCategory.URGENT.value,
        urgency=PostUrgency.HIGH.value,
        city="Pune",
        status=PostStatus.ACTIVE.value,
    )
    consent = DMConsentRequest(from_user_id=member.id, to_user_id=other.id, status=DMConsentStatus.ACCEPTED.value)
    db.add_all([post, consent])
    await db.flush()
    chat = Conversation(consent_id=consent.id, user_a=member.id, user_b=other.id)
    comment = Comment(post_id=post.id, author_id=member.id, body="Something rude")
    db.add_all([chat, comment])
    await db.flush()
    message = Message(conversation_id=chat.id, sender_id=member.id, body="Something ruder")
    db.add(message)
    await db.flush()
    return {
        ReportTargetType.USER: member.id,
        ReportTargetType.POST: post.id,
        ReportTargetType.COMMENT: comment.id,
        ReportTargetType.MESSAGE: message.id,
    }


@pytest.mark.parametrize("kind", list(ReportTargetType))
async def test_moderators_dont_read_reports_about_themselves_or_the_team(
    client: AsyncClient, db_session: AsyncSession, regular_user: User, target_user: User, kind: ReportTargetType
):
    """They can't act on those, and the reporter was told the reported member won't know who it was."""
    moderator = await _member(db_session, 1, UserRole.MODERATOR)
    team = [await _member(db_session, n, role) for n, role in enumerate(TEAM, start=2)]
    reports = {}
    for member in (moderator, *team, target_user):
        reports[member.id] = Report(
            reporter_id=regular_user.id,
            target_type=kind.value,
            target_id=(await _written_by(db_session, member, regular_user))[kind],
            reason=ReportReason.HARASSMENT.value,
            description="They keep writing to me.",
        )
    db_session.add_all(reports.values())
    await db_session.commit()

    listed = (await client.get("/v1/reports", headers=_auth_headers(moderator))).json()
    assert [item["id"] for item in listed["items"]] == [str(reports[target_user.id].id)]
    assert (listed["total"], listed["has_next"]) == (1, False)

    # Admins get every report, so none can go unseen.
    for admin in team[1:]:
        everything = (await client.get("/v1/reports", headers=_auth_headers(admin))).json()
        assert {item["id"] for item in everything["items"]} == {str(report.id) for report in reports.values()}


async def test_moderators_still_get_reports_about_something_gone(
    client: AsyncClient, db_session: AsyncSession, regular_user: User
):
    moderator = await _member(db_session, 1, UserRole.MODERATOR)
    gone = [
        Report(reporter_id=regular_user.id, target_type=kind.value, target_id=uuid4(), reason=ReportReason.SPAM.value)
        for kind in ReportTargetType
    ]
    db_session.add_all(gone)
    await db_session.commit()

    listed = (await client.get("/v1/reports", headers=_auth_headers(moderator))).json()
    assert {item["id"] for item in listed["items"]} == {str(report.id) for report in gone}


async def test_only_someone_in_the_chat_can_report_a_message(
    client: AsyncClient, db_session: AsyncSession, regular_user: User, target_user: User
):
    outsider = await _member(db_session, 1)
    message_id = (await _written_by(db_session, target_user, regular_user))[ReportTargetType.MESSAGE]
    await db_session.commit()
    payload = {"target_type": "message", "target_id": str(message_id), "reason": ReportReason.HARASSMENT.value}

    refused = await client.post("/v1/reports", json=payload, headers=_auth_headers(outsider))
    missing = await client.post(
        "/v1/reports", json=payload | {"target_id": str(uuid4())}, headers=_auth_headers(outsider)
    )
    # The same answer either way, so it doesn't say whether the message exists.
    assert (refused.status_code, refused.json()["error"]["message"]) == (404, missing.json()["error"]["message"])

    accepted = await client.post("/v1/reports", json=payload, headers=_auth_headers(regular_user))
    assert accepted.status_code == 201, accepted.text


@pytest.mark.parametrize("kind", list(ReportTargetType))
async def test_nobody_reports_themselves_or_what_they_wrote(
    client: AsyncClient, db_session: AsyncSession, regular_user: User, target_user: User, kind: ReportTargetType
):
    target_id = (await _written_by(db_session, target_user, regular_user))[kind]
    await db_session.commit()
    response = await client.post(
        "/v1/reports",
        json={"target_type": kind.value, "target_id": str(target_id), "reason": ReportReason.SPAM.value},
        headers=_auth_headers(target_user),
    )
    assert response.status_code == 422, response.text
    assert await db_session.scalar(select(func.count(Report.id))) == 0
