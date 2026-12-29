"""Fixtures and data for the case tests. Most other modules here define their own fixtures, some under the same names."""

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole, VerificationLevel
from app.core.security import create_access_token
from app.models.case import Case, CaseStatus
from app.models.post import Post, PostStatus
from app.models.user import User


async def _member(db_session: AsyncSession, name: str, phone: str, email: str) -> dict[str, str]:
    """A verified member's request headers, without going through sign-up."""
    user = User(
        name=name,
        phone=phone,
        email=email,
        city="Mumbai",
        age_range="18-24",
        roles=[UserRole.HELPER.value, UserRole.HELP_SEEKER.value],
        verification_level=VerificationLevel.PHONE_EMAIL_VERIFIED,
        phone_verified=True,
        email_verified=True,
    )
    db_session.add(user)
    await db_session.commit()
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def seeker_headers(db_session: AsyncSession) -> dict[str, str]:
    return await _member(db_session, "Help Seeker", "+919000000001", "seeker@example.com")


@pytest.fixture
async def helper_headers(db_session: AsyncSession) -> dict[str, str]:
    return await _member(db_session, "Helper User", "+919000000002", "helper@example.com")


@pytest.fixture
async def other_user_headers(db_session: AsyncSession) -> dict[str, str]:
    return await _member(db_session, "Other User", "+919000000003", "other@example.com")


async def seed_case(db_session: AsyncSession, author_id) -> tuple[Post, Case]:
    """Create an active post and a linked case owned by author_id."""
    post = Post(
        author_id=author_id,
        title="I need help with mental health support",
        description="Detailed description of the request for help.",
        category="emotional_support",
        urgency="normal",
        city="Mumbai",
        status=PostStatus.ACTIVE.value,
    )
    db_session.add(post)
    await db_session.flush()

    case = Case(
        post_id=post.id,
        status=CaseStatus.ACTIVE.value,
    )
    db_session.add(case)
    await db_session.commit()
    await db_session.refresh(post)
    await db_session.refresh(case)
    return post, case


async def get_seeker_id(db_session: AsyncSession) -> object:
    result = await db_session.execute(select(User).where(User.phone == "+919000000001"))
    return result.scalar_one().id
