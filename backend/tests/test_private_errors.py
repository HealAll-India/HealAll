"""What a member wrote, and how to reach them, must not end up in the logs or in Sentry."""

import logging
import smtplib
import sys
import traceback
from collections.abc import Iterator

import httpx
import pytest
import sentry_sdk
from sentry_sdk.envelope import Envelope
from sentry_sdk.transport import Transport
from sentry_sdk.utils import get_error_message
from sqlalchemy import event
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app import main
from app.db import session
from app.db.session import create_engine
from app.models.post import Post
from app.models.user import User
from app.services import notification_service as notify

ADDRESS = "12 Lotus Lane, Kothrud"
EMAIL = "asha@example.com"
PHONE = "+919811100001"
CODE = "482913"


def _member(phone: str) -> User:
    return User(name="Asha", phone=phone, email=EMAIL, city="Pune", age_range="25-34", roles=["helper"])


async def test_database_errors_name_the_problem_but_not_the_values(engine: AsyncEngine) -> None:
    ours = create_engine(engine.url.render_as_string(hide_password=False))
    try:
        async with AsyncSession(ours) as db:
            db.add(_member("+919811100001"))
            await db.commit()

            # PostgreSQL's own message quotes the whole row for the first, and the email for the second.
            no_author = Post(title="Help", description="Please help.", category="other", city="Pune", address=ADDRESS)
            for row, column in [(no_author, "author_id"), (_member("+919811100002"), "email")]:
                db.add(row)
                with pytest.raises(DBAPIError) as failed:
                    await db.flush()
                await db.rollback()
                logged = "".join(traceback.format_exception(failed.value))
                assert column in logged
                error: BaseException | None = failed.value
                while error is not None:
                    logged += get_error_message(error)  # what Sentry sends
                    error = error.__cause__
                assert ADDRESS not in logged
                assert EMAIL not in logged
    finally:
        await ours.dispose()


def test_the_api_uses_that_engine() -> None:
    assert session.engine.sync_engine.hide_parameters
    assert event.contains(session.engine.sync_engine, "handle_error", session._drop_detail)


@pytest.fixture
def sent_to_sentry(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[str]]:
    """Everything an app created in this test would send to Sentry."""
    sent: list[str] = []

    class Memory(Transport):
        def capture_envelope(self, envelope: Envelope) -> None:
            sent.append(envelope.serialize().decode())

    init = sentry_sdk.init
    monkeypatch.setattr(main.settings, "SENTRY_DSN", "https://key@sentry.example.com/1")
    monkeypatch.setattr(
        sentry_sdk, "init", lambda **ours: init(**{**ours, "transport": Memory, "traces_sample_rate": 1.0})
    )
    yield sent
    sentry_sdk.get_client().close()
    sentry_sdk.get_global_scope().set_client(None)


async def test_sentry_gets_the_error_and_the_route_but_nothing_private(
    sent_to_sentry: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    async def refuse(*_: object) -> httpx.Response:
        return httpx.Response(401, text="{}")

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", refuse)
    monkeypatch.setattr(notify.settings, "MSG91_API_KEY", "msg91-key")
    app = main.create_app()

    @app.post("/fails")
    async def fails(body: dict[str, str]) -> None:
        address = body["address"]
        logging.getLogger("app").info("Email sent to %s", EMAIL)
        await notify.MSG91Provider().send_sms(PHONE, CODE)
        raise RuntimeError(f"broke after {len(address)} letters")

    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        answer = await client.post(
            "/fails",
            params={"search": "Lotus"},
            json={"address": ADDRESS},
            headers={"X-Origin-Verify": "origin-secret", "CF-Connecting-IP": "203.0.113.9"},
        )
    assert answer.status_code == 500

    sent = "".join(sent_to_sentry)
    assert "broke after 22 letters" in sent
    assert "http://test/fails" in sent
    assert '"type":"transaction"' in sent
    for private in ("Lotus", EMAIL, PHONE.lstrip("+"), CODE, "msg91-key", "origin-secret", "203.0.113.9"):
        assert private not in sent


@pytest.mark.parametrize(
    "provider", [notify.MSG91Provider, notify.WhatsAppProvider, notify.ResendProvider, notify.SMTPProvider]
)
async def test_a_message_that_could_not_be_sent_is_not_logged_or_called_sent(
    provider: type[notify.NotificationProvider], monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    async def time_out(*_: object) -> httpx.Response:
        raise httpx.ConnectTimeout("")

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", time_out)
    monkeypatch.setattr(notify.settings, "SMTP_HOST", "127.0.0.1")
    monkeypatch.setattr(notify.settings, "SMTP_PORT", 1)  # nothing listens there
    caplog.set_level(logging.INFO)

    monkeypatch.setattr(notify.settings, "MSG91_TEMPLATE_ID_OTP", "template-1")
    if provider is notify.MSG91Provider:
        # MSG91 only sends one-time codes.
        sent = await provider().send_otp(PHONE, CODE, f"Your code is {CODE}")
    elif provider is notify.WhatsAppProvider:
        sent = await provider().send_sms(PHONE, CODE)
    else:
        sent = await provider().send_email(EMAIL, "Your code", CODE)

    assert sent is False
    assert provider.__name__ in caplog.text
    for private in (PHONE, EMAIL, CODE):
        assert private not in caplog.text


@pytest.mark.parametrize("provider", [notify.MSG91Provider, notify.WhatsAppProvider, notify.ResendProvider])
async def test_a_sent_message_is_logged_without_its_recipient(
    provider: type[notify.NotificationProvider], monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    async def accept(*_: object) -> httpx.Response:
        return httpx.Response(200, text="{}")

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", accept)
    caplog.set_level(logging.INFO)

    monkeypatch.setattr(notify.settings, "MSG91_TEMPLATE_ID_OTP", "template-1")
    if provider is notify.ResendProvider:
        sent = await provider().send_email(EMAIL, "Your code", CODE)
    elif provider is notify.MSG91Provider:
        sent = await provider().send_otp(PHONE, CODE, f"Your code is {CODE}")
    else:
        sent = await provider().send_sms(PHONE, CODE)

    assert sent is True
    assert "sent" in caplog.text
    for private in (PHONE.lstrip("+"), EMAIL, CODE):
        assert private not in caplog.text


@pytest.mark.parametrize("refused", [True, False])
async def test_mail_over_smtp_is_logged_without_its_recipient(
    refused: bool, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    def send(_self: notify.SMTPProvider, to: str, _subject: str, _body: str) -> bool:
        if refused:
            raise smtplib.SMTPRecipientsRefused({to: (550, b"No such user")})
        return True

    monkeypatch.setitem(sys.modules, "aiosmtplib", None)  # as in production: not installed
    monkeypatch.setattr(notify.SMTPProvider, "_send_sync", send)
    caplog.set_level(logging.INFO)

    assert await notify.SMTPProvider().send_email(EMAIL, "Your code", CODE) is not refused

    assert ("SMTPRecipientsRefused" if refused else "sent") in caplog.text
    assert EMAIL not in caplog.text


def test_the_access_log_leaves_out_searches(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.INFO)

    # As uvicorn writes it.
    line = '%s - "%s %s HTTP/%s" %d'
    logging.getLogger("uvicorn.access").info(line, "10.0.0.1:5", "GET", "/v1/feed?search=12+Lotus+Lane", "1.1", 200)

    assert caplog.messages == ['10.0.0.1:5 - "GET /v1/feed HTTP/1.1" 200']


def test_web_addresses_we_call_are_not_logged() -> None:
    assert not logging.getLogger("httpx").isEnabledFor(logging.INFO)
