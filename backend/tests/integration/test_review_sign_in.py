"""The app store reviewers' fixed sign-in code: off by default, one ordinary account, normal limits."""

import pytest
from httpx import AsyncClient
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.constants import OTP_MAX_ATTEMPTS, VerificationLevel
from app.models.user import User

REVIEWER = "review@example.com"
OTHER = "someone@example.com"
CODE = "481516"


@pytest.fixture
def review_on(monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "REVIEW_LOGIN_EMAIL", REVIEWER)
    monkeypatch.setattr(get_settings(), "REVIEW_LOGIN_CODE", CODE)


async def _member(db: AsyncSession, email: str, roles: list[str]) -> None:
    db.add(
        User(
            name="Review Test",
            phone=f"+9198000001{len(email):02d}",
            email=email,
            city="Delhi",
            age_range="25-34",
            roles=roles,
            phone_verified=True,
            email_verified=True,
            verification_level=VerificationLevel.PHONE_EMAIL_VERIFIED,
        )
    )
    await db.commit()


async def _sign_in(client: AsyncClient, email: str, code: str = CODE, ask: bool = True) -> int:
    if ask:
        asked = await client.post("/v1/auth/resend-otp", json={"phone_or_email": email})
        assert asked.status_code == 200
    answer = await client.post("/v1/auth/token", json={"phone_or_email": email, "otp_code": code})
    return answer.status_code


@pytest.mark.asyncio
async def test_reviewer_signs_in_with_the_fixed_code(client: AsyncClient, db_session: AsyncSession, review_on):
    await _member(db_session, REVIEWER, ["helper", "help_seeker"])
    assert await _sign_in(client, REVIEWER) == 200


@pytest.mark.asyncio
async def test_the_code_only_works_once_asked_for(client: AsyncClient, db_session: AsyncSession, review_on):
    await _member(db_session, REVIEWER, ["helper"])
    assert await _sign_in(client, REVIEWER, ask=False) == 404


@pytest.mark.asyncio
async def test_guesses_are_limited(client: AsyncClient, db_session: AsyncSession, review_on):
    await _member(db_session, REVIEWER, ["helper"])
    assert await _sign_in(client, REVIEWER, code="000000") == 422
    for _ in range(OTP_MAX_ATTEMPTS - 1):
        await _sign_in(client, REVIEWER, code="000000", ask=False)
    assert await _sign_in(client, REVIEWER, ask=False) == 422


@pytest.mark.asyncio
async def test_nobody_else_gets_it(client: AsyncClient, db_session: AsyncSession, review_on, monkeypatch):
    monkeypatch.setattr("app.services.auth_service.generate_otp", lambda: "999999")
    await _member(db_session, OTHER, ["helper"])
    assert await _sign_in(client, OTHER) == 422


@pytest.mark.asyncio
@pytest.mark.parametrize("role", ["moderator", "admin", "head_admin", "case_verifier"])
async def test_never_for_staff(client: AsyncClient, db_session: AsyncSession, review_on, monkeypatch, role: str):
    monkeypatch.setattr("app.services.auth_service.generate_otp", lambda: "999999")
    await _member(db_session, REVIEWER, ["helper", role])
    assert await _sign_in(client, REVIEWER) == 422


@pytest.mark.asyncio
async def test_off_by_default(client: AsyncClient, db_session: AsyncSession, monkeypatch):
    monkeypatch.setattr("app.services.auth_service.generate_otp", lambda: "999999")
    await _member(db_session, REVIEWER, ["helper"])
    assert await _sign_in(client, REVIEWER) == 422


def test_code_must_be_six_digits():
    with pytest.raises(ValidationError):
        Settings(REVIEW_LOGIN_CODE="letmein")
