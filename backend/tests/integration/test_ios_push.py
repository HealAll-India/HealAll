"""iPhone notifications: device registration, delivery and pruning (Apple stubbed)."""

import json

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import get_settings
from app.core.security import create_access_token
from app.models.push import IOSDevice
from app.models.user import User
from app.services import apns_service, push_service

TOKEN = "ab" * 32
KEY = ec.generate_private_key(ec.SECP256R1())
PEM = KEY.private_bytes(
    serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
).decode()


@pytest.fixture
def apns_on(monkeypatch) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "APNS_KEY_ID", "KEY1234567")
    monkeypatch.setattr(settings, "APNS_TEAM_ID", "TEAM123456")
    # The way it sits in an env file: one line with \n written out.
    monkeypatch.setattr(settings, "APNS_PRIVATE_KEY", PEM.replace("\n", "\\n"))
    monkeypatch.setattr(apns_service, "_signing_token", None)


@pytest.fixture
def apple(monkeypatch):
    """Apple's answers by token (200 unless set), and the requests it got."""
    answers: dict[str, tuple[int, str]] = {}
    requests: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        status, reason = answers.get(request.url.path.rsplit("/", 1)[1], (200, ""))
        return httpx.Response(status, json={"reason": reason} if reason else None)

    monkeypatch.setattr(apns_service, "_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(answer)))
    return answers, requests


@pytest.fixture
def own_session(monkeypatch, engine) -> None:
    monkeypatch.setattr(push_service, "async_session_maker", async_sessionmaker(engine, expire_on_commit=False))


async def _user(db: AsyncSession, suffix: str) -> User:
    user = User(
        name="Priya Sharma",
        phone=f"+91444445{suffix}",
        email=f"ios_{suffix}@example.com",
        city="Delhi",
        age_range="25-34",
        roles=["helper", "help_seeker"],
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


def _auth(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
    return {"Authorization": f"Bearer {token}"}


def _device(token: str = TOKEN) -> dict[str, str]:
    return {"token": token, "environment": "production"}


async def _owners(db: AsyncSession) -> dict[str, str]:
    rows = await db.execute(select(IOSDevice.token, IOSDevice.user_id))
    return {token: str(user_id) for token, user_id in rows.all()}


@pytest.mark.asyncio
async def test_a_phone_belongs_to_whoever_turned_it_on_last(client: AsyncClient, db_session: AsyncSession, apns_on):
    first, second = await _user(db_session, "0001"), await _user(db_session, "0002")
    for user in (first, second):
        response = await client.post("/v1/push/ios-devices", json=_device(), headers=_auth(user))
        assert response.status_code == 204, response.text
    assert await _owners(db_session) == {TOKEN: str(second.id)}

    # The first member signing out elsewhere doesn't silence the second.
    await client.request("DELETE", "/v1/push/ios-devices", json=_device(), headers=_auth(first))
    assert await _owners(db_session) == {TOKEN: str(second.id)}
    await client.request("DELETE", "/v1/push/ios-devices", json=_device(), headers=_auth(second))
    assert await _owners(db_session) == {}


@pytest.mark.asyncio
async def test_registering_is_refused_while_off_or_malformed(
    client: AsyncClient, db_session: AsyncSession, monkeypatch
):
    user = await _user(db_session, "0001")
    monkeypatch.setattr(get_settings(), "APNS_KEY_ID", None)
    assert (await client.post("/v1/push/ios-devices", json=_device(), headers=_auth(user))).status_code == 404
    assert (await client.post("/v1/push/ios-devices", json=_device())).status_code == 401
    for bad in (_device("../../3/device"), _device("ab"), {**_device(), "environment": "http://evil.example"}):
        assert (await client.post("/v1/push/ios-devices", json=bad, headers=_auth(user))).status_code == 422


@pytest.mark.asyncio
async def test_notify_user_reaches_iphones_with_web_push_off(
    db_session: AsyncSession, apns_on, apple, own_session, monkeypatch
):
    monkeypatch.setattr(get_settings(), "VAPID_PRIVATE_KEY", None)
    answers, requests = apple
    user = await _user(db_session, "0001")
    good, gone, bad, busy = ("aa" * 32, "bb" * 32, "cc" * 32, "dd" * 32)
    answers.update({gone: (410, "Unregistered"), bad: (400, "BadDeviceToken"), busy: (503, "ServiceUnavailable")})
    for token in (good, gone, bad, busy):
        db_session.add(IOSDevice(user_id=user.id, token=token, environment="production"))
    await db_session.commit()

    assert push_service.push_enabled()
    await push_service.notify_user(user.id, "New message", "Arjun sent you a message", "/messages/1", "conversation-1")

    assert len(requests) == 4
    request = next(r for r in requests if r.url.path.endswith(good))
    assert request.url.host == "api.push.apple.com"
    assert request.headers["apns-topic"] == "com.healallindia.app"
    assert request.headers["apns-push-type"] == "alert"
    sent = json.loads(request.content)
    assert sent["url"] == "/messages/1"
    assert sent["aps"]["alert"] == {"title": "New message", "body": "Arjun sent you a message"}
    signed = request.headers["authorization"].removeprefix("bearer ")
    assert jwt.get_unverified_header(signed)["kid"] == "KEY1234567"
    assert jwt.decode(signed, KEY.public_key(), algorithms=["ES256"])["iss"] == "TEAM123456"

    left = await db_session.execute(select(IOSDevice.token, IOSDevice.last_success_at))
    assert {token: when is not None for token, when in left.all()} == {good: True, busy: False}


@pytest.mark.asyncio
async def test_a_broken_key_never_fails_the_caller(db_session: AsyncSession, apns_on, apple, own_session, monkeypatch):
    monkeypatch.setattr(get_settings(), "APNS_PRIVATE_KEY", "not a key")
    user = await _user(db_session, "0001")
    db_session.add(IOSDevice(user_id=user.id, token=TOKEN, environment="sandbox"))
    await db_session.commit()
    await push_service.notify_user(user.id, "t", "b", "/", "tag")
    assert apple[1] == []
    assert TOKEN in await _owners(db_session)


def test_signing_token_is_reused(apns_on):
    assert apns_service._provider_token() is apns_service._provider_token()
