"""The admin analytics page: monthly members and usage, as totals only."""

from datetime import UTC, date, datetime

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole
from app.core.security import create_access_token
from app.models.case import Case, CaseHelper
from app.models.comment import Comment
from app.models.message import DMConsentRequest
from app.models.post import Post, PostStatus
from app.models.usage import DailyCodeEmails, MonthlyActiveMembers
from app.models.user import OTPAttempt, User
from app.services import auth_service, usage_service
from app.services.usage_service import india_month

_counter = iter(range(100, 999))


async def _member(db: AsyncSession, joined: datetime | None = None, roles: list[str] | None = None) -> User:
    n = next(_counter)
    user = User(
        name=f"Member {n}",
        phone=f"+91910000{n:04d}",
        email=f"usage{n}@example.com",
        city="Pune",
        age_range="25-34",
        roles=roles or [UserRole.HELP_SEEKER.value],
        verification_level=1,
        **({"created_at": joined} if joined else {}),
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


def _headers(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(autouse=True)
def december(monkeypatch: pytest.MonkeyPatch) -> None:
    """Pretend it is December 2026 in India."""
    monkeypatch.setattr(usage_service, "india_month", lambda: date(2026, 12, 1))


async def _admin(db: AsyncSession) -> User:
    return await _member(db, datetime(2026, 10, 5, tzinfo=UTC), [UserRole.ADMIN.value])


async def _months(client: AsyncClient, admin: User, query: str = "") -> dict[str, dict]:
    resp = await client.get(f"/v1/admin/analytics{query}", headers=_headers(admin))
    assert resp.status_code == 200, resp.text
    return {row["month"]: row for row in resp.json()["months"]}


def test_the_month_turns_at_midnight_in_india():
    assert india_month(datetime(2026, 11, 30, 18, 29, tzinfo=UTC)) == date(2026, 11, 1)
    assert india_month(datetime(2026, 11, 30, 18, 30, tzinfo=UTC)) == date(2026, 12, 1)


async def test_only_admins_reach_it(client: AsyncClient, db_session: AsyncSession):
    assert (await client.get("/v1/admin/analytics")).status_code == 401
    for role in (UserRole.HELPER, UserRole.CASE_VERIFIER, UserRole.MODERATOR):
        user = await _member(db_session, roles=[role.value])
        assert (await client.get("/v1/admin/analytics", headers=_headers(user))).status_code == 403, role


async def test_members_are_counted_in_the_india_month_they_joined(client: AsyncClient, db_session: AsyncSession):
    admin = await _admin(db_session)
    await _member(db_session, datetime(2026, 11, 30, 18, 0, tzinfo=UTC))  # 11:30 pm on Nov 30 in India
    await _member(db_session, datetime(2026, 11, 30, 19, 0, tzinfo=UTC))  # 12:30 am on Dec 1 in India

    months = await _months(client, admin)
    assert list(months) == ["2026-10-01", "2026-11-01", "2026-12-01"]
    assert [m["new_members"] for m in months.values()] == [1, 1, 1]
    assert [m["total_members"] for m in months.values()] == [1, 2, 3]

    # A shorter window still knows about everyone who joined before it.
    recent = await _months(client, admin, "?months=1")
    assert list(recent) == ["2026-12-01"]
    assert recent["2026-12-01"]["total_members"] == 3


async def test_usage_totals(client: AsyncClient, db_session: AsyncSession):
    admin = await _admin(db_session)
    other = await _member(db_session, datetime(2026, 11, 5, tzinfo=UTC))
    november = datetime(2026, 11, 20, 6, 0, tzinfo=UTC)
    posts = [
        Post(
            author_id=other.id,
            title="Need a lift to the clinic",
            description="Tuesday morning",
            category="on_ground",
            city="Pune",
            status=status.value,
            created_at=november,
        )
        for status in (PostStatus.ACTIVE, PostStatus.RESOLVED, PostStatus.DRAFT)
    ]
    db_session.add_all(posts)
    await db_session.flush()
    case = Case(post_id=posts[0].id, created_at=november)
    db_session.add(case)
    await db_session.flush()
    db_session.add_all(
        [
            Comment(post_id=posts[0].id, author_id=admin.id, body="On it", created_at=november),
            DMConsentRequest(from_user_id=admin.id, to_user_id=other.id, post_id=posts[0].id, created_at=november),
            # Asking to join the case is an offer too.
            CaseHelper(case_id=case.id, user_id=admin.id, offered_at=november),
            # Not an offer: asking to talk from a profile, about no request.
            DMConsentRequest(from_user_id=other.id, to_user_id=admin.id, created_at=november),
        ]
    )
    db_session.add_all([DailyCodeEmails(day=date(2026, 11, 3), sent=2), DailyCodeEmails(day=date(2026, 11, 4), sent=1)])
    await db_session.commit()

    resp = await client.get("/v1/admin/analytics", headers=_headers(admin))
    body = resp.json()
    row = {m["month"]: m for m in body["months"]}["2026-11-01"]
    assert (row["requests"], row["offers"], row["comments"], row["messages"], row["resolved"]) == (2, 2, 1, 0, 0)
    assert (row["code_emails"], row["code_emails_busiest_day"]) == (3, 2)
    assert body["database_bytes"] > 0
    assert body["photo_bytes"] == 0
    # Totals only: nothing that says who.
    assert other.name not in resp.text
    assert other.email not in resp.text
    assert str(other.id) not in resp.text


async def test_active_members_are_counted_once_a_month(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
):
    admin = await _admin(db_session)
    assert (await _months(client, admin))["2026-12-01"]["active_members"] is None

    other = await _member(db_session, datetime(2026, 10, 9, tzinfo=UTC))
    edited = other.updated_at
    _, cookie = await auth_service.create_tokens(db_session, other)
    await auth_service.create_tokens(db_session, admin)
    await db_session.commit()
    for _ in range(2):
        resp = await client.post("/v1/auth/refresh", headers={"cookie": f"healall_refresh={cookie}"})
        assert resp.status_code == 200, resp.text

    months = await _months(client, admin)
    assert months["2026-12-01"]["active_members"] == 2
    # Nothing was counted before, which is not the same as nobody being active.
    assert months["2026-11-01"]["active_members"] is None

    # Next month, renewing the same session counts the member again, and December stays.
    monkeypatch.setattr(usage_service, "india_month", lambda: date(2027, 1, 1))
    await db_session.refresh(other)
    assert other.updated_at == edited
    await client.post("/v1/auth/refresh", headers={"cookie": f"healall_refresh={cookie}"})
    stored = (
        await db_session.execute(
            select(MonthlyActiveMembers.month, MonthlyActiveMembers.members).order_by(MonthlyActiveMembers.month)
        )
    ).all()
    assert [tuple(row) for row in stored] == [(date(2026, 12, 1), 2), (date(2027, 1, 1), 1)]


async def test_two_renewals_at_once_count_a_member_once(engine, db_session: AsyncSession):
    member = await _member(db_session)
    async with AsyncSession(engine) as stale:
        # Loaded before the first count, so its own copy still says "not counted".
        same_member = (await stale.execute(select(User).where(User.id == member.id))).scalar_one()
        assert await usage_service.record_active(db_session, member) is True
        await db_session.commit()
        assert await usage_service.record_active(stale, same_member) is False


async def test_signing_in_works_when_counting_fails(db_session: AsyncSession):
    member = await _member(db_session)
    conn = await db_session.connection()
    await conn.run_sync(lambda sync: MonthlyActiveMembers.__table__.drop(sync))

    access, refresh = await auth_service.create_tokens(db_session, member)
    await db_session.commit()
    assert access
    assert refresh


async def test_code_emails_stay_counted_after_the_codes_are_deleted(db_session: AsyncSession):
    for to in ("a@example.com", "b@example.com", "+919000000001"):
        await auth_service.create_otp(db_session, to, "login")
    await db_session.execute(delete(OTPAttempt))
    await db_session.commit()

    # The text message isn't an email.
    assert (await db_session.execute(select(DailyCodeEmails.sent))).scalars().all() == [2]
