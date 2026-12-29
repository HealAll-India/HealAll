"""Sign-in by WhatsApp. Meta's calls are made here with made-up numbers and a made-up secret."""

import hashlib
import hmac
import json
import logging
import re
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse
from uuid import uuid4

import httpx
import jwt
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.constants import UserRole
from app.core.security import create_access_token
from app.main import app
from app.models.invite import InviteCode
from app.models.user import RefreshToken, User
from app.models.whatsapp import WhatsAppCheck
from app.services import auth_service, notification_service, user_service, whatsapp_service

APP_SECRET = "made-up-app-secret"
OUR_ID = "100000000000001"
PHONE, PHONE_ID = "919000011111", "IN.1111111111"
OTHER, OTHER_ID = "919000022222", "IN.2222222222"
CHROME = "Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/142.0 Mobile Safari/537.36"
BASE = "/v1/auth/whatsapp"


@pytest.fixture(autouse=True)
def switched_on(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = get_settings()
    monkeypatch.setattr(settings, "WHATSAPP_SIGN_IN_ENABLED", True)
    monkeypatch.setattr(settings, "WHATSAPP_SIGN_IN_PUBLIC", True)
    monkeypatch.setattr(settings, "WHATSAPP_NUMBER", "+91 90000 99999")
    monkeypatch.setattr(settings, "WHATSAPP_PHONE_NUMBER_ID", OUR_ID)
    monkeypatch.setattr(settings, "WHATSAPP_APP_SECRET", APP_SECRET)
    monkeypatch.setattr(settings, "WHATSAPP_VERIFY_TOKEN", "made-up-verify-token")
    # The test client talks plain http, which never sends a Secure cookie back.
    monkeypatch.setattr(settings, "APP_DEBUG", True)


@pytest.fixture
def mails(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, str, str]]:
    sent: list[tuple[str, str, str]] = []

    async def keep(to: str, subject: str, body: str) -> bool:
        sent.append((to, subject, body))
        return True

    monkeypatch.setattr(notification_service._provider, "send_email", keep)
    return sent


@pytest.fixture
def browser(client: AsyncClient):
    """A second browser on the same server, with its own cookies."""

    def new() -> AsyncClient:
        return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")

    return new


async def _member(db: AsyncSession, n: int = 1, **extra) -> User:
    values = {
        "name": "Asha Rao",
        "phone": f"+9191000000{n:02d}",
        "email": f"asha{n}@example.com",
        "city": "Pune",
        "age_range": "25-34",
        "roles": [UserRole.HELPER.value],
        "verification_level": 1,
        "phone_verified": True,
        "email_verified": True,
        **extra,
    }
    user = User(**values)
    db.add(user)
    await db.commit()
    return user


async def _linked(db: AsyncSession, n: int = 1, **extra) -> User:
    linked = {"whatsapp_phone": f"+{PHONE}", "whatsapp_user_id": PHONE_ID, "whatsapp_linked_at": datetime.now(UTC)}
    return await _member(db, n, **{**linked, **extra})


def _invite() -> InviteCode:
    tomorrow = datetime.now(UTC) + timedelta(days=1)
    return InviteCode(code="TEST-WHATS", created_by=uuid4(), max_uses=5, expires_at=tomorrow)


def _auth(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
    return {"Authorization": f"Bearer {token}"}


async def _start(client: AsyncClient, headers: dict[str, str] | None = None) -> str:
    answer = await client.post(f"{BASE}/start", headers={"User-Agent": CHROME, **(headers or {})})
    assert answer.status_code == 201, answer.text
    return answer.json()["text"]


def _payload(text: str, sender: str | None = PHONE, user_id: str | None = PHONE_ID, **message) -> dict:
    """The shape in Meta's messages webhook reference."""
    item = {"id": "wamid.X", "timestamp": "1798500000", "type": "text", "text": {"body": text}, **message}
    if sender:
        item["from"] = sender
    if user_id:
        item["from_user_id"] = user_id
    value = {
        "messaging_product": "whatsapp",
        "metadata": {"display_phone_number": "919000099999", "phone_number_id": OUR_ID},
        "contacts": [{"profile": {"name": "Someone"}, "wa_id": sender, "user_id": user_id}],
        "messages": [item],
    }
    return {
        "object": "whatsapp_business_account",
        "entry": [{"id": "1", "changes": [{"field": "messages", "value": value}]}],
    }


async def _deliver(client: AsyncClient, payload: dict, secret: str = APP_SECRET) -> int:
    body = json.dumps(payload).encode()
    signature = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    answer = await client.post("/v1/webhooks/whatsapp", content=body, headers={"X-Hub-Signature-256": signature})
    return answer.status_code


async def _state(client: AsyncClient) -> str:
    return (await client.get(f"{BASE}/state")).json()["state"]


# --- The switch ---------------------------------------------------------------


@pytest.mark.parametrize(
    "missing",
    [
        "WHATSAPP_SIGN_IN_ENABLED",
        "WHATSAPP_NUMBER",
        "WHATSAPP_PHONE_NUMBER_ID",
        "WHATSAPP_APP_SECRET",
        "WHATSAPP_VERIFY_TOKEN",
    ],
)
async def test_off_until_the_switch_and_every_setting_are_there(client, monkeypatch, missing):
    assert (await client.get(f"{BASE}/config")).json() == {"enabled": True, "trial": False}
    monkeypatch.setattr(get_settings(), missing, False if missing.endswith("ENABLED") else None)
    assert (await client.get(f"{BASE}/config")).json() == {"enabled": False, "trial": False}
    assert (await client.post(f"{BASE}/start")).status_code == 404
    assert (await client.post(f"{BASE}/sign-in")).status_code == 404


async def test_a_trial_works_but_is_not_offered_to_everyone(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "WHATSAPP_SIGN_IN_PUBLIC", False)
    assert (await client.get(f"{BASE}/config")).json() == {"enabled": False, "trial": True}
    assert await _deliver(client, _payload(await _start(client))) == 200
    assert await _state(client) == "proven"


def test_switching_it_on_alone_only_starts_a_trial():
    assert Settings.model_fields["WHATSAPP_SIGN_IN_ENABLED"].default is False
    assert Settings.model_fields["WHATSAPP_SIGN_IN_PUBLIC"].default is False


async def test_nothing_happens_to_messages_while_off(client, db_session, monkeypatch):
    text = await _start(client)
    monkeypatch.setattr(get_settings(), "WHATSAPP_SIGN_IN_ENABLED", False)
    assert await _deliver(client, _payload(text)) == 200
    assert (await db_session.scalar(select(WhatsAppCheck))).phone is None


# --- Meta's webhook -------------------------------------------------------------


async def test_metas_address_check_needs_the_verify_token(client, monkeypatch):
    ask = {"hub.mode": "subscribe", "hub.challenge": "12345", "hub.verify_token": "made-up-verify-token"}
    good = await client.get("/v1/webhooks/whatsapp", params=ask)
    assert (good.status_code, good.text) == (200, "12345")
    assert good.headers["content-type"].startswith("text/plain")
    bad = await client.get("/v1/webhooks/whatsapp", params={**ask, "hub.verify_token": "guess"})
    assert bad.status_code == 403
    monkeypatch.setattr(get_settings(), "WHATSAPP_VERIFY_TOKEN", None)
    assert (await client.get("/v1/webhooks/whatsapp", params={**ask, "hub.verify_token": ""})).status_code == 404


async def test_calls_not_signed_by_meta_are_refused(client):
    text = await _start(client)
    assert await _deliver(client, _payload(text), secret="wrong") == 403
    assert (await client.post("/v1/webhooks/whatsapp", json=_payload(text))).status_code == 403
    assert await _state(client) == "waiting"


async def test_without_the_app_secret_no_call_is_accepted(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "WHATSAPP_APP_SECRET", None)
    assert await _deliver(client, _payload("hi"), secret="") == 404


@pytest.mark.parametrize(
    "body", [b"not json", b"[]", b"null", b'{"entry": 5}', b'{"entry":[{"changes":[{"field":"messages","value":[]}]}]}']
)
async def test_odd_but_signed_calls_are_answered(client, body):
    signature = "sha256=" + hmac.new(APP_SECRET.encode(), body, hashlib.sha256).hexdigest()
    answer = await client.post("/v1/webhooks/whatsapp", content=body, headers={"X-Hub-Signature-256": signature})
    assert answer.status_code == 200


async def test_only_text_sent_straight_to_our_number_counts(client):
    text = await _start(client)
    other_number = _payload(text)
    other_number["entry"][0]["changes"][0]["value"]["metadata"]["phone_number_id"] = "999"
    for payload in (other_number, _payload(text, type="image"), _payload(text, group_id="g1"), _payload("hello")):
        assert await _deliver(client, payload) == 200
        assert await _state(client) == "waiting"


# --- Signing in -------------------------------------------------------------------


async def test_the_message_opens_whatsapp_and_warns(client):
    answer = (await client.post(f"{BASE}/start", headers={"User-Agent": CHROME})).json()
    link = urlparse(answer["link"])
    assert (link.scheme, link.netloc, link.path) == ("https", "wa.me", "/919000099999")
    assert parse_qs(link.query)["text"] == [answer["text"]]
    assert "Chrome on Android" in answer["text"]
    assert "If somebody asked you to send it, stop" in answer["text"]


async def test_a_member_signs_in(client, db_session, mails):
    member = await _linked(db_session)
    text = await _start(client)
    assert await _state(client) == "waiting"
    assert await _deliver(client, _payload(text)) == 200
    assert await _state(client) == "proven"

    answer = await client.post(f"{BASE}/sign-in")
    assert answer.json()["result"] == "signed_in"
    session = answer.json()["session"]
    assert session["user"]["id"] == str(member.id)
    me = await client.get("/v1/users/me", headers={"Authorization": f"Bearer {session['access_token']}"})
    assert (me.json()["whatsapp_linked"], me.json()["whatsapp_phone"]) == (True, f"+{PHONE}")
    assert (await client.post("/v1/auth/refresh")).status_code == 200


async def test_a_code_works_once_and_a_replayed_call_does_nothing(client, db_session, mails):
    await _linked(db_session)
    payload = _payload(await _start(client))
    await _deliver(client, payload)
    cookies = dict(client.cookies)
    assert (await client.post(f"{BASE}/sign-in")).json()["result"] == "signed_in"

    await _deliver(client, payload)
    client.cookies.clear()
    client.cookies.update(cookies)
    assert (await client.post(f"{BASE}/sign-in")).status_code == 410
    check = await db_session.scalar(select(WhatsAppCheck))
    assert (check.phone, check.whatsapp_user_id) == (None, None)


async def test_only_the_browser_that_asked_is_signed_in(client, db_session, browser):
    await _linked(db_session)
    async with browser() as other:
        await _start(other)
        await _deliver(client, _payload(await _start(client)))
        assert await _state(other) == "waiting"
        assert (await other.post(f"{BASE}/sign-in")).status_code == 410
    async with browser() as nobody:
        assert await _state(nobody) == "expired"
        assert (await nobody.post(f"{BASE}/sign-in")).status_code == 410


async def test_the_first_sender_keeps_a_code(client, db_session, mails):
    member = await _linked(db_session)
    text = await _start(client)
    await _deliver(client, _payload(text))
    await _deliver(client, _payload(text, OTHER, OTHER_ID))
    assert (await client.post(f"{BASE}/sign-in")).json()["session"]["user"]["id"] == str(member.id)


async def test_codes_run_out(client, db_session):
    await _linked(db_session)
    text = await _start(client)
    past = datetime.now(UTC) - timedelta(seconds=1)
    await db_session.execute(update(WhatsAppCheck).values(expires_at=past))
    await _deliver(client, _payload(text))
    assert await _state(client) == "expired"

    text = await _start(client)
    await _deliver(client, _payload(text))
    await db_session.execute(update(WhatsAppCheck).values(expires_at=past))
    assert (await client.post(f"{BASE}/sign-in")).status_code == 410


async def test_old_checks_are_deleted(client, db_session):
    await _start(client)
    await db_session.execute(update(WhatsAppCheck).values(created_at=datetime.now(UTC) - timedelta(minutes=61)))
    await _start(client)
    assert len((await db_session.scalars(select(WhatsAppCheck))).all()) == 1


async def test_any_sign_in_deletes_old_checks(client, db_session):
    """What the privacy policy promises, even if nobody uses WhatsApp again."""
    await _deliver(client, _payload(await _start(client)))
    await db_session.execute(update(WhatsAppCheck).values(created_at=datetime.now(UTC) - timedelta(minutes=61)))
    await auth_service.create_tokens(db_session, await _member(db_session))
    assert (await db_session.scalars(select(WhatsAppCheck))).all() == []


async def test_no_secret_is_stored(client, db_session):
    text = await _start(client)
    check = await db_session.scalar(select(WhatsAppCheck))
    code = re.search(r"Code: (\S+)", text).group(1)
    stored = json.dumps({c.name: str(getattr(check, c.name)) for c in WhatsAppCheck.__table__.columns})
    assert code not in stored
    assert client.cookies["healall_whatsapp"] not in stored


# --- The relay trick ----------------------------------------------------------------


async def test_a_message_without_our_warning_is_refused(client, db_session):
    await _linked(db_session)
    text = await _start(client)
    code = re.search(r"Code: (\S+)", text).group(1)
    for bait in (f"You won a prize! Code: {code}", text.split("Send this only")[0], text + " Thank you!"):
        await _deliver(client, _payload(bait))
        assert await _state(client) == "changed"
        assert (await client.post(f"{BASE}/sign-in")).status_code == 410
    # Sent as written, with only the line breaks different, it still works.
    await _deliver(client, _payload(text.replace("\n\n", "\n") + "\n"))
    assert await _state(client) == "proven"


async def test_a_forwarded_message_is_refused(client, db_session):
    await _linked(db_session)
    text = await _start(client)
    await _deliver(client, _payload(text, context={"forwarded": True}))
    assert await _state(client) == "forwarded"


async def test_a_new_browser_is_reported_once_and_can_be_undone(client, db_session, mails, browser):
    member = await _linked(db_session)
    await _deliver(client, _payload(await _start(client)))
    await client.post(f"{BASE}/sign-in")
    assert [(to, subject) for to, subject, _ in mails] == [(member.email, "New sign-in to your HealAll account")]
    assert "Chrome on Android" in mails[0][2]
    assert "ignore it" not in mails[0][2]

    # The same browser again: no mail. Another one: a mail.
    await _deliver(client, _payload(await _start(client)))
    assert (await client.post(f"{BASE}/sign-in")).json()["result"] == "signed_in"
    assert len(mails) == 1
    async with browser() as other:
        await _deliver(client, _payload(await _start(other)))
        await other.post(f"{BASE}/sign-in")
    assert len(mails) == 2

    token = re.search(r"whatsapp-not-me#([^\"]+)", mails[1][2]).group(1)
    assert (await client.post(f"{BASE}/not-me", json={"token": token})).status_code == 204
    assert (await client.post("/v1/auth/refresh")).status_code == 401
    await db_session.refresh(member)
    assert (member.whatsapp_phone, member.whatsapp_user_id, member.whatsapp_linked_at) == (None, None, None)
    await _deliver(client, _payload(await _start(client)))
    assert (await client.post(f"{BASE}/sign-in")).json()["result"] == "no_account"


async def test_the_not_me_token_and_an_access_token_cannot_stand_in_for_each_other(client, db_session):
    member = await _linked(db_session)
    not_me = whatsapp_service.not_me_link(member).split("#")[1]
    assert (await client.get("/v1/users/me", headers={"Authorization": f"Bearer {not_me}"})).status_code == 401
    access = _auth(member)["Authorization"].split()[1]
    expired = jwt.encode(
        {"sub": str(member.id), "exp": datetime.now(UTC) - timedelta(days=1)}, whatsapp_service._not_me_key()
    )
    for token in (access, expired, "x" * 40):
        assert (await client.post(f"{BASE}/not-me", json={"token": token})).status_code == 422
    await db_session.refresh(member)
    assert member.whatsapp_linked_at is not None


async def test_team_accounts_cannot_use_it(client, db_session):
    admin = await _linked(db_session, roles=["helper", "admin"])
    await _deliver(client, _payload(await _start(client)))
    assert (await client.post(f"{BASE}/sign-in")).status_code == 403
    assert (await client.post(f"{BASE}/link", headers=_auth(admin))).status_code == 403
    assert (await client.post(f"{BASE}/start", headers=_auth(admin))).status_code == 403


# --- Keeping accounts apart ------------------------------------------------------------


async def test_a_number_typed_at_sign_up_proves_nothing(client, db_session):
    """Both ways round: the owner doesn't get the account, and the account isn't told."""
    typed = await _member(db_session, phone=f"+{PHONE}")
    await _deliver(client, _payload(await _start(client)))
    answer = (await client.post(f"{BASE}/sign-in")).json()
    assert answer == {"result": "no_account", "session": None, "phone": f"+{PHONE}"}
    await db_session.refresh(typed)
    assert typed.whatsapp_phone is None


async def test_a_member_links_after_signing_in_another_way(client, db_session, mails):
    member = await _member(db_session)
    await _deliver(client, _payload(await _start(client)))
    assert (await client.post(f"{BASE}/sign-in")).json()["result"] == "no_account"
    linked = await client.post(f"{BASE}/link", headers=_auth(member))
    assert linked.json() == {"whatsapp_phone": f"+{PHONE}"}
    assert [subject for _, subject, _ in mails] == ["WhatsApp can now sign in to your HealAll account"]
    # That proof is used up.
    assert (await client.post(f"{BASE}/link", headers=_auth(member))).status_code == 410

    await _deliver(client, _payload(await _start(client)))
    assert (await client.post(f"{BASE}/sign-in")).json()["session"]["user"]["id"] == str(member.id)
    assert len(mails) == 1  # it was linked from this browser


async def test_linking_needs_both_a_session_and_the_message(client, db_session, browser):
    member = await _member(db_session)
    assert (await client.post(f"{BASE}/link", headers=_auth(member))).status_code == 410
    await _start(client)
    assert (await client.post(f"{BASE}/link", headers=_auth(member))).status_code == 410
    await _deliver(client, _payload(await _start(client)))
    assert (await client.post(f"{BASE}/link")).status_code == 401
    async with browser() as other:
        assert (await other.post(f"{BASE}/link", headers=_auth(member))).status_code == 410


async def test_a_link_message_names_the_account_and_only_links_that_one(client, db_session):
    member, someone = await _member(db_session, 1), await _member(db_session, 2)
    text = await _start(client, _auth(member))
    assert "a***@example.com" in text
    assert member.email not in text
    await _deliver(client, _payload(text))
    assert (await client.post(f"{BASE}/sign-in")).status_code == 410
    assert (await client.post(f"{BASE}/link", headers=_auth(someone))).status_code == 410
    assert (await client.post(f"{BASE}/link", headers=_auth(member))).status_code == 200


async def test_one_whatsapp_signs_in_to_one_account(client, db_session):
    first, second = await _linked(db_session, 1), await _member(db_session, 2)
    await _deliver(client, _payload(await _start(client, _auth(second))))
    assert (await client.post(f"{BASE}/link", headers=_auth(second))).status_code == 409
    await db_session.refresh(first)
    assert first.whatsapp_phone == f"+{PHONE}"


async def test_a_number_that_changed_hands_does_not_open_the_old_account(client, db_session):
    before, now = await _linked(db_session, 1), await _member(db_session, 2)
    await _deliver(client, _payload(await _start(client), PHONE, "IN.3333333333"))
    assert (await client.post(f"{BASE}/sign-in")).json()["result"] == "no_account"
    assert (await client.post(f"{BASE}/link", headers=_auth(now))).status_code == 200
    await db_session.refresh(before)
    await db_session.refresh(now)
    assert (before.whatsapp_phone, now.whatsapp_phone) == (None, f"+{PHONE}")


async def test_an_email_typed_at_sign_up_does_not_open_that_account(client, db_session, mails, browser):
    """Someone joins with another person's email. That person's own code must not let the first one in."""
    db_session.add(_invite())
    await db_session.commit()
    await _deliver(client, _payload(await _start(client)))
    phone = (await client.post(f"{BASE}/sign-in")).json()["phone"]
    form = {
        "name": "Not Them",
        "phone": phone,
        "email": "them@example.com",
        "city": "Pune",
        "age_range": "25-34",
        "roles": ["helper"],
        "invite_code": "TEST-WHATS",
    }
    assert (await client.post("/v1/auth/signup", json=form)).status_code == 201
    code = re.search(r"\d{6}", mails[-1][1]).group(0)
    async with browser() as them:  # the email's owner, in their own browser
        done = await them.post("/v1/auth/verify-otp", json={"phone_or_email": "them@example.com", "otp_code": code})
        assert done.status_code == 200
    user = await db_session.scalar(select(User).where(User.email == "them@example.com"))
    await db_session.refresh(user)
    assert user.whatsapp_phone is None
    assert (await client.post(f"{BASE}/sign-in")).json()["result"] == "no_account"


@pytest.mark.parametrize(
    "age, invite, status", [("25-34", "TEST-WHATS", 201), ("13-17", "TEST-WHATS", 422), ("25-34", None, 422)]
)
async def test_joining_keeps_the_usual_rules(client, db_session, mails, age, invite, status):
    """Invite, 18+ and the emailed code apply as always; then WhatsApp is linked."""
    db_session.add(_invite())
    await db_session.commit()
    await _deliver(client, _payload(await _start(client)))
    phone = (await client.post(f"{BASE}/sign-in")).json()["phone"]
    form = {"name": "New Person", "phone": phone, "email": "new@example.com", "city": "Pune", "age_range": age}
    answer = await client.post("/v1/auth/signup", json={**form, "roles": ["helper"], "invite_code": invite})
    assert answer.status_code == status
    if status != 201:
        return
    code = re.search(r"\d{6}", mails[-1][1]).group(0)
    done = await client.post("/v1/auth/verify-otp", json={"phone_or_email": "new@example.com", "otp_code": code})
    headers = {"Authorization": f"Bearer {done.json()['access_token']}"}
    assert (await client.post(f"{BASE}/link", headers=headers)).json() == {"whatsapp_phone": f"+{PHONE}"}
    await _deliver(client, _payload(await _start(client)))
    assert (await client.post(f"{BASE}/sign-in")).json()["result"] == "signed_in"


async def test_suspended_members_stay_out(client, db_session):
    await _linked(db_session, is_active=False)
    await _deliver(client, _payload(await _start(client)))
    answer = await client.post(f"{BASE}/sign-in")
    assert (answer.status_code, answer.json()["error"]["message"]) == (401, "This account is suspended.")
    assert (await db_session.scalar(select(RefreshToken))) is None


# --- People who hide their number --------------------------------------------------------


async def test_a_hidden_number_is_explained(client):
    await _deliver(client, _payload(await _start(client), sender=None))
    assert (await client.post(f"{BASE}/sign-in")).json() == {"result": "number_hidden", "session": None, "phone": None}


async def test_a_linked_member_can_hide_their_number_later(client, db_session, mails):
    member = await _linked(db_session)
    await _deliver(client, _payload(await _start(client), sender=None))
    assert (await client.post(f"{BASE}/sign-in")).json()["session"]["user"]["id"] == str(member.id)


async def test_a_message_from_nobody_is_ignored(client):
    await _deliver(client, _payload(await _start(client), sender=None, user_id=None))
    assert await _state(client) == "waiting"


# --- Limits, logs, unlinking, deleting -----------------------------------------------------


async def test_a_number_has_an_hourly_limit(client, db_session, monkeypatch):
    monkeypatch.setattr(whatsapp_service, "MAX_PER_SENDER_PER_HOUR", 2)
    for expected in ("proven", "proven", "too_many"):
        await _deliver(client, _payload(await _start(client)))
        assert await _state(client) == expected
    await _deliver(client, _payload(await _start(client), OTHER, OTHER_ID))
    assert await _state(client) == "proven"


async def test_an_address_has_an_hourly_limit(client):
    codes = [(await client.post(f"{BASE}/start")).status_code for _ in range(21)]
    assert codes == [201] * 20 + [429]


async def test_the_webhook_has_no_address_limit(client):
    answers = [await _deliver(client, _payload("hello")) for _ in range(210)]
    assert set(answers) == {200}


async def test_nothing_private_is_logged(client, db_session, caplog, monkeypatch):
    async def accept(*_: object) -> httpx.Response:
        return httpx.Response(200, text="{}")

    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", accept)
    caplog.set_level(logging.DEBUG)
    monkeypatch.setattr(notification_service, "_provider", notification_service.ResendProvider())
    member = await _linked(db_session)
    text = await _start(client)
    await _deliver(client, _payload(text))
    secret = client.cookies["healall_whatsapp"]
    await client.post(f"{BASE}/sign-in")
    code = re.search(r"Code: (\S+)", text).group(1)
    ours = "\n".join(r.getMessage() for r in caplog.records if not r.name.startswith(("sqlalchemy", "aiosqlite")))
    for private in (PHONE, PHONE_ID, code, secret, member.email, "Let me in"):
        assert private not in ours


async def test_unlinking_and_deleting(client, db_session):
    member = await _linked(db_session)
    await _deliver(client, _payload(await _start(client)))
    waiting = await _start(client)  # someone else's, not sent yet
    await user_service.delete_account(db_session, member.id)
    await db_session.commit()
    left = (await db_session.scalars(select(WhatsAppCheck))).all()
    assert [check.phone for check in left] == [None]
    assert waiting

    member = await _linked(db_session, 2)
    assert (await client.delete(f"{BASE}/link", headers=_auth(member))).status_code == 204
    await _deliver(client, _payload(await _start(client)))
    assert (await client.post(f"{BASE}/sign-in")).json()["result"] == "no_account"


async def test_email_sign_in_still_works_beside_it(client, db_session):
    member = await _linked(db_session)
    code, _ = await auth_service.create_otp(db_session, member.email, "login")
    await db_session.commit()
    answer = await client.post("/v1/auth/token", json={"phone_or_email": member.email, "otp_code": code})
    assert answer.status_code == 200
