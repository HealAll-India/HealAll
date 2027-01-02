"""When a code can't be emailed, the page says so instead of "code sent"."""

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1 import auth
from app.models.user import User
from app.services import notification_service as notify
from tests.integration.test_address_access import _user

QUOTA = (429, {"name": "daily_quota_exceeded", "message": "You have reached your daily email sending quota."})
BUSY = (429, {"name": "rate_limit_exceeded", "message": "Too many requests."})
BAD_ADDRESS = (422, {"name": "validation_error", "message": "Invalid `to` field."})


@pytest.fixture
def resend(monkeypatch: pytest.MonkeyPatch) -> dict:
    """Resend answering as told, on Lambda, where emails go out before the answer."""
    state: dict = {"answer": (200, {"id": "1"}), "calls": 0}

    class Client:
        def __init__(self, **_kwargs) -> None: ...

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_exc) -> None: ...

        async def post(self, *_args, **_kwargs) -> httpx.Response:
            state["calls"] += 1
            status, body = state["answer"]
            return httpx.Response(status, json=body)

    provider = notify.ResendProvider()
    monkeypatch.setattr(notify, "_provider", provider)
    monkeypatch.setenv("AWS_LAMBDA_FUNCTION_NAME", "api")
    monkeypatch.setattr(auth, "CODE_ANSWER_SECONDS", 0)
    real = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(**kw) if "transport" in kw else Client(**kw))
    return state


@pytest.fixture
async def member(db_session: AsyncSession) -> User:
    user = await _user(db_session, "0301")
    await db_session.commit()
    return user


async def _ask(client: AsyncClient, email: str) -> httpx.Response:
    return await client.post("/v1/auth/resend-otp", json={"phone_or_email": email})


async def test_out_of_emails_says_so_to_everyone_alike(client: AsyncClient, member: User, resend, monkeypatch):
    assert (await _ask(client, member.email)).status_code == 200
    resend["answer"] = QUOTA
    refused = await _ask(client, member.email)
    assert refused.status_code == 503
    assert "Google" in refused.json()["error"]["message"]
    calls = resend["calls"]
    # Someone without an account gets the same answer, and Resend isn't asked again yet.
    stranger = await _ask(client, "nobody@example.com")
    assert (stranger.status_code, stranger.json()["error"]) == (503, refused.json()["error"])
    form = {
        "name": "New Person",
        "phone": "+919200001234",
        "email": "new@example.com",
        "city": "Pune",
        "age_range": "25-34",
        "roles": ["help_seeker"],
        "invite_code": "HEAL-ANYTHING",
    }
    assert (await client.post("/v1/auth/signup", json=form)).status_code == 503
    assert resend["calls"] == calls
    # Five minutes later it is tried again.
    resend["answer"] = (200, {"id": "2"})
    monkeypatch.setattr(notify, "_email_down_until", 1.0)
    assert (await _ask(client, member.email)).status_code == 200


@pytest.mark.parametrize("answer", [BUSY, BAD_ADDRESS])
async def test_one_refused_email_does_not_stop_the_rest(client: AsyncClient, member: User, resend, answer):
    resend["answer"] = answer
    assert (await _ask(client, member.email)).status_code == 503
    assert not notify.email_is_down()


async def test_no_clear_answer_is_not_called_a_failure(client: AsyncClient, member: User, resend):
    resend["answer"] = (500, {})
    assert (await _ask(client, member.email)).status_code == 200
