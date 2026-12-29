"""Sign-in codes are deleted after use, as the privacy policy says."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundException, RateLimitException
from app.models.user import OTPAttempt
from app.services import auth_service

EMAIL = "codes@example.com"


async def _stored(db: AsyncSession) -> list[tuple[str, str]]:
    rows = await db.execute(select(OTPAttempt.phone_or_email, OTPAttempt.otp_hash).order_by(OTPAttempt.created_at))
    return [tuple(row) for row in rows]


async def _age(db: AsyncSession, address: str, minutes: int) -> None:
    created = datetime.now(UTC) - timedelta(minutes=minutes)
    await db.execute(update(OTPAttempt).where(OTPAttempt.phone_or_email == address).values(created_at=created))
    await db.commit()


async def test_a_used_code_is_deleted_and_cannot_be_used_again(db_session: AsyncSession):
    code, _ = await auth_service.create_otp(db_session, EMAIL, "login")
    await db_session.commit()

    used = await auth_service.verify_otp_code(db_session, EMAIL, code)
    await db_session.commit()

    assert used.is_verified
    assert await _stored(db_session) == [(EMAIL, "")]
    with pytest.raises(NotFoundException):
        await auth_service.verify_otp_code(db_session, EMAIL, code)


async def test_using_a_code_also_deletes_older_unused_ones(db_session: AsyncSession):
    older, _ = await auth_service.create_otp(db_session, EMAIL, "login")
    await db_session.commit()
    await _age(db_session, EMAIL, 5)
    newer, _ = await auth_service.create_otp(db_session, EMAIL, "login")
    await db_session.commit()

    await auth_service.verify_otp_code(db_session, EMAIL, newer)
    await db_session.commit()

    assert await _stored(db_session) == [(EMAIL, ""), (EMAIL, "")]
    with pytest.raises(NotFoundException):
        await auth_service.verify_otp_code(db_session, EMAIL, older)


async def test_using_codes_does_not_reset_the_hourly_limit(db_session: AsyncSession):
    for _ in range(5):
        code, _ = await auth_service.create_otp(db_session, EMAIL, "login")
        await db_session.commit()
        await auth_service.verify_otp_code(db_session, EMAIL, code)
        await db_session.commit()

    with pytest.raises(RateLimitException):
        await auth_service.create_otp(db_session, EMAIL, "login")


async def test_records_go_after_an_hour_when_anyone_asks_for_a_code(db_session: AsyncSession):
    await auth_service.create_otp(db_session, EMAIL, "login")
    await auth_service.create_otp(db_session, "recent@example.com", "login")
    await db_session.commit()
    await _age(db_session, EMAIL, 61)
    await _age(db_session, "recent@example.com", 59)

    await auth_service.create_otp(db_session, "+919000000001", "login")
    await db_session.commit()

    assert [address for address, _ in await _stored(db_session)] == ["recent@example.com", "+919000000001"]
