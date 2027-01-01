"""Signing in: no answer tells who has an account, and a code or a Google token works only as meant."""

import time
from datetime import UTC, datetime, timedelta
from itertools import count
from uuid import uuid4

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1 import auth as auth_routes
from app.core import security
from app.core.constants import OTP_MAX_ATTEMPTS
from app.models.invite import InviteCode
from app.models.usage import DailyCodeEmails
from app.models.user import OTPAttempt, User
from app.schemas.auth import GoogleSignupRequest
from app.services import auth_service, google_auth_service, notification_service

MEMBER, STRANGER = "member@example.com", "stranger@example.com"
_visitors = count(1)


@pytest.fixture(autouse=True)
def sent(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """The addresses a code was emailed to."""
    addresses: list[str] = []

    async def send(email: str, _code: str, _purpose: str = "") -> None:
        addresses.append(email)

    monkeypatch.setattr(notification_service, "send_otp_email", send)
    return addresses


@pytest.fixture
async def member(db_session: AsyncSession) -> User:
    """Signed up, but never typed the code that was emailed."""
    user = User(
        name="Asha Patil",
        phone="+919811100021",
        email=MEMBER,
        city="Pune",
        age_range="25-34",
        roles=["helper"],
        phone_verified=True,
    )
    db_session.add(user)
    await db_session.commit()
    return user


async def _post(client: AsyncClient, path: str, **body: str) -> Response:
    """Each from another visitor, so that only the limits per address count."""
    headers = {"cf-connecting-ip": f"198.51.100.{next(_visitors) % 250}"}
    return await client.post(f"/v1/auth/{path}", json=body, headers=headers)


@pytest.mark.parametrize("path", ["token", "verify-otp"])
async def test_every_answer_is_the_same_with_or_without_an_account(
    client: AsyncClient, member: User, sent: list[str], monkeypatch: pytest.MonkeyPatch, path: str
):
    monkeypatch.setattr(auth_service, "generate_otp", lambda: "111111")

    async def answers(address: str) -> list[tuple[int, str]]:
        given = [await _post(client, "resend-otp", phone_or_email=address)]
        for _ in range(OTP_MAX_ATTEMPTS + 1):
            given.append(await _post(client, path, phone_or_email=address, otp_code="999999"))
        for typed in (address, address.upper(), address.title(), address, address.upper()):
            # The fifth is one code too many this hour, however it is typed.
            given.append(await _post(client, "resend-otp", phone_or_email=typed))
        return [(answer.status_code, answer.text) for answer in given]

    of_a_member = await answers(MEMBER)
    assert [status for status, _ in of_a_member] == [200, *[422] * (OTP_MAX_ATTEMPTS + 1), *[200] * 4, 429]
    assert await answers(STRANGER) == of_a_member
    assert set(sent) == {MEMBER}


async def test_a_code_nobody_gets_is_not_counted_as_an_email(client: AsyncClient, db_session: AsyncSession):
    assert (await _post(client, "resend-otp", phone_or_email=STRANGER)).status_code == 200
    assert (await db_session.execute(select(DailyCodeEmails.sent))).scalars().all() == []


async def test_the_wait_is_the_same_with_or_without_an_account(
    client: AsyncClient, member: User, monkeypatch: pytest.MonkeyPatch
):
    """On Lambda the email goes out before the answer."""
    monkeypatch.setenv("AWS_LAMBDA_FUNCTION_NAME", "api")
    monkeypatch.setattr(auth_routes, "CODE_ANSWER_SECONDS", 0.5)
    for address in (MEMBER, STRANGER):
        started = time.monotonic()
        assert (await _post(client, "resend-otp", phone_or_email=address)).status_code == 200
        assert time.monotonic() - started >= 0.5


async def test_trying_to_sign_in_first_does_not_stop_someone_from_joining(
    client: AsyncClient, db_session: AsyncSession, sent: list[str]
):
    expires = datetime.now(UTC) + timedelta(days=1)
    db_session.add(InviteCode(code="HEAL-JOINNOW", created_by=uuid4(), max_uses=1, expires_at=expires))
    await db_session.commit()
    for _ in range(5):
        assert (await _post(client, "resend-otp", phone_or_email=STRANGER)).status_code == 200

    form = {
        "name": "New Person",
        "phone": "+919811100022",
        "email": STRANGER,
        "city": "Pune",
        "age_range": "25-34",
        "invite_code": "HEAL-JOINNOW",
        "roles": ["help_seeker"],
    }
    joined = await client.post("/v1/auth/signup", json=form)
    assert joined.status_code == 201, joined.text
    assert sent == [STRANGER]


async def _add(db: AsyncSession, name: str, email: str, number: int) -> User:
    """Somebody who joined when addresses were still saved as typed."""
    user = User(
        name=name,
        phone=f"+9198111{number:05}",
        email=email,
        city="Pune",
        age_range="25-34",
        roles=["helper"],
        phone_verified=True,
    )
    db.add(user)
    await db.commit()
    return user


@pytest.mark.parametrize("path", ["token", "verify-otp"])
async def test_an_address_can_be_typed_with_other_capitals(
    client: AsyncClient, db_session: AsyncSession, sent: list[str], monkeypatch: pytest.MonkeyPatch, path: str
):
    monkeypatch.setattr(auth_service, "generate_otp", lambda: "111111")
    priya = await _add(db_session, "Priya", "Priya@example.com", 31)

    assert (await _post(client, "resend-otp", phone_or_email="priya@example.com")).status_code == 200
    assert sent == ["Priya@example.com"]  # where the account's mail has always gone
    answer = await _post(client, path, phone_or_email="PRIYA@example.com", otp_code="111111")
    assert answer.status_code == 200, answer.text
    assert answer.json()["user"]["id"] == str(priya.id)


async def test_a_code_opens_only_the_account_it_was_sent_to(
    client: AsyncClient, db_session: AsyncSession, sent: list[str], monkeypatch: pytest.MonkeyPatch
):
    """Two older accounts can differ in nothing but capitals: then the one typed is meant."""
    monkeypatch.setattr(auth_service, "generate_otp", lambda: "111111")
    first, second = "Ravi@example.com", "ravi@example.com"
    accounts = {email: await _add(db_session, "Ravi", email, n) for n, email in enumerate((first, second), 41)}

    assert (await _post(client, "resend-otp", phone_or_email=first)).status_code == 200
    assert sent == [first]
    assert (await _post(client, "token", phone_or_email=second, otp_code="111111")).status_code == 404
    answer = await _post(client, "token", phone_or_email=first, otp_code="111111")
    assert answer.json()["user"]["id"] == str(accounts[first].id)


async def test_joining_twice_with_other_capitals_makes_one_account(
    client: AsyncClient, db_session: AsyncSession, sent: list[str], monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(auth_service, "generate_otp", lambda: "111111")
    expires = datetime.now(UTC) + timedelta(days=1)
    db_session.add(InviteCode(code="HEAL-JOINNOW", created_by=uuid4(), max_uses=2, expires_at=expires))
    await db_session.commit()
    form = {
        "name": "Meera",
        "city": "Pune",
        "age_range": "25-34",
        "invite_code": "HEAL-JOINNOW",
        "roles": ["help_seeker"],
    }
    for email, phone in (("Meera@Example.com", "+919811100051"), ("meera@example.com", "+919811100052")):
        joined = await client.post("/v1/auth/signup", json={**form, "email": email, "phone": phone})
        assert joined.status_code == 201, joined.text

    assert (await db_session.scalars(select(User.email))).all() == ["meera@example.com"]
    assert sent == ["meera@example.com"] * 2
    answer = await _post(client, "verify-otp", phone_or_email="Meera@Example.com", otp_code="111111")
    assert answer.status_code == 200, answer.text


async def test_google_finds_an_account_whatever_the_capitals(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
):
    priya = await _add(db_session, "Priya", "Priya@example.com", 61)
    payload = {"sub": "google-3", "email": "priya@Example.com", "name": "Priya", "email_verified": True}

    async def verified(*_: object, **__: object) -> dict:
        return payload

    monkeypatch.setattr(google_auth_service, "verify_google_token", verified)
    answer = await client.post("/v1/auth/google/login", json={"id_token": "a-google-token"})
    assert answer.status_code == 200, answer.text
    assert answer.json()["user"]["id"] == str(priya.id)


async def test_an_account_made_with_google_is_saved_without_capitals(db_session: AsyncSession):
    form = GoogleSignupRequest(
        id_token="a-google-token", phone="+919811100071", city="Pune", age_range="25-34", roles=["helper"]
    )
    payload = {"sub": "google-4", "email": "Kiran@Example.com", "name": "Kiran"}
    assert (await google_auth_service.create_google_user(db_session, form, payload)).email == "kiran@example.com"


async def test_a_stolen_hash_says_nothing_without_our_key(db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch):
    """Six digits are only a million tries, however slow the hash."""

    async def stored(address: str) -> str:
        await auth_service.create_otp(db_session, address, "login", code="123456")
        query = select(OTPAttempt.otp_hash).where(OTPAttempt.phone_or_email == address)
        return (await db_session.execute(query)).scalar_one()

    first, second = await stored("one@example.com"), await stored("two@example.com")
    assert first != second  # one's own code doesn't show who else has the same
    assert security.verify_otp("one@example.com", "123456", first)
    assert not security.verify_otp("one@example.com", "123457", first)
    assert not security.verify_otp("two@example.com", "123456", first)
    monkeypatch.setattr(security.settings, "APP_SECRET_KEY", "another-key")
    assert not security.verify_otp("one@example.com", "123456", first)


@pytest.mark.parametrize("made_for", ["nonce", None])
@pytest.mark.parametrize("sent_with", ["nonce", "another", None])
async def test_a_google_token_works_only_with_the_nonce_it_was_made_for(
    client: AsyncClient, member: User, monkeypatch: pytest.MonkeyPatch, made_for: str | None, sent_with: str | None
):
    issued = (await client.get("/v1/auth/google/nonce")).json()["nonce"]
    claim = {"nonce": issued} if made_for else {}
    payload = {"sub": "google-1", "email": MEMBER, "name": "Asha", "email_verified": True, **claim}
    monkeypatch.setattr(google_auth_service.settings, "GOOGLE_CLIENT_ID", "our-client")
    monkeypatch.setattr(google_auth_service.google_id_token, "verify_oauth2_token", lambda *_: payload)

    nonce = {"nonce": {"nonce": issued, "another": "never-issued"}[sent_with]} if sent_with else {}
    answer = await client.post("/v1/auth/google/login", json={"id_token": "a-google-token", **nonce})
    assert answer.status_code == (200 if made_for == sent_with else 401), answer.text


@pytest.mark.parametrize("way", ["code", "Google"])
async def test_signing_in_proves_the_email(
    client: AsyncClient, db_session: AsyncSession, member: User, monkeypatch: pytest.MonkeyPatch, way: str
):
    assert not member.email_verified
    if way == "code":
        code, _ = await auth_service.create_otp(db_session, MEMBER, "login")
        await db_session.commit()
        answer = await _post(client, "token", phone_or_email=MEMBER, otp_code=code)
    else:

        async def verified(*_: object, **__: object) -> dict:
            return {"sub": "google-2", "email": MEMBER, "name": "Asha", "email_verified": True}

        monkeypatch.setattr(google_auth_service, "verify_google_token", verified)
        answer = await client.post("/v1/auth/google/login", json={"id_token": "a-google-token"})
    assert answer.status_code == 200, answer.text
    assert answer.json()["user"]["verification_level"] == 1
    await db_session.refresh(member)
    assert member.email_verified
