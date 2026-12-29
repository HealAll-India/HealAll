"""Identifiers are read the way people type them; sign-in codes go by email only."""

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import OTPAttempt, User
from app.schemas.auth import normalize_phone_or_email


@pytest.mark.parametrize(
    ("typed", "stored"),
    [
        ("9876543210", "+919876543210"),
        ("98765 43210", "+919876543210"),
        ("098765-43210", "+919876543210"),
        ("91 98765 43210", "+919876543210"),
        ("0091 98765 43210", "+919876543210"),
        ("+91 98765-43210", "+919876543210"),
        (" +919876543210 ", "+919876543210"),
        ("(+91) 98765 43210", "+919876543210"),
        ("Priya@Example.COM", "Priya@example.com"),
    ],
)
def test_normalize_phone_or_email(typed: str, stored: str):
    assert normalize_phone_or_email(typed) == stored


@pytest.mark.parametrize("typed", ["12345", "not a number", "priya@", "98765 4321"])
def test_rejects_what_cannot_be_a_phone_or_email(typed: str):
    with pytest.raises(ValueError):
        normalize_phone_or_email(typed)


@pytest.mark.asyncio
async def test_a_phone_number_gets_no_code_and_a_clear_answer(client: AsyncClient, db_session: AsyncSession):
    member = User(
        name="Priya Sharma",
        phone="+919876543210",
        email="priya@example.com",
        city="Delhi",
        age_range="25-34",
        roles=["helper"],
        phone_verified=True,
        email_verified=True,
        verification_level=1,
    )
    db_session.add(member)
    await db_session.commit()

    for path, body in (
        ("/v1/auth/resend-otp", {"phone_or_email": "98765 43210"}),
        ("/v1/auth/token", {"phone_or_email": "+919876543210", "otp_code": "123456"}),
        ("/v1/auth/verify-otp", {"phone_or_email": "09876543210", "otp_code": "123456"}),
    ):
        response = await client.post(path, json=body)
        assert response.status_code == 422, response.text
        assert "email only" in response.text

    attempts = await db_session.scalar(select(func.count(OTPAttempt.id)))
    assert attempts == 0
