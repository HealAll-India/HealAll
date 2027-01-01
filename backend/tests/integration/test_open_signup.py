"""Joining without an invite code: off by default, and safe to leave open."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import UserRole
from app.core.security import create_access_token
from app.models.invite import InviteCode
from app.models.post import Post, PostStatus
from app.models.signup import SignupModeChange
from app.models.user import User
from app.services import bot_check, google_auth_service, notification_service

_counter = iter(range(1000, 9999))


async def _member(db: AsyncSession, roles: list[str] | None = None, **extra) -> User:
    n = next(_counter)
    values = {
        "name": f"Member {n}",
        "phone": f"+91910000{n}",
        "email": f"member{n}@example.com",
        "city": "Pune",
        "age_range": "25-34",
        "roles": roles or [UserRole.HELPER.value],
        "verification_level": 1,
        **extra,
    }
    user = User(**values)
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


def _auth(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=user.verification_level)
    return {"Authorization": f"Bearer {token}"}


def _form(**changes) -> dict:
    n = next(_counter)
    return {
        "name": "New Person",
        "phone": f"+91920000{n}",
        "email": f"new{n}@example.com",
        "city": "Pune",
        "age_range": "25-34",
        "roles": ["help_seeker"],
        **changes,
    }


async def _open(db: AsyncSession) -> None:
    db.add(SignupModeChange(invite_required=False, created_at=datetime.now(UTC)))
    await db.commit()


async def _invite(db: AsyncSession, **extra) -> InviteCode:
    invite = InviteCode(
        code=f"HEAL-{uuid4().hex[:8].upper()}",
        created_by=uuid4(),
        max_uses=1,
        expires_at=datetime.now(UTC) + timedelta(days=1),
        **extra,
    )
    db.add(invite)
    await db.commit()
    return invite


async def _count(db: AsyncSession) -> int:
    return await db.scalar(select(func.count(User.id)))


@pytest.fixture(autouse=True)
def mail(monkeypatch: pytest.MonkeyPatch) -> dict[str, list[str]]:
    sent: dict[str, list[str]] = {"code": [], "help": []}

    async def code(email: str, otp_code: str, purpose: str = "verification") -> None:
        sent["code"].append(email)

    async def help_email(email: str) -> bool:
        sent["help"].append(email)
        return True

    async def welcome(email: str, name: str) -> bool:
        return True

    monkeypatch.setattr(notification_service, "send_otp_email", code)
    monkeypatch.setattr(notification_service, "send_signup_help_email", help_email)
    monkeypatch.setattr(notification_service, "send_welcome_email", welcome)
    return sent


@pytest.mark.parametrize("code", [{}, {"invite_code": ""}, {"invite_code": "  "}, {"invite_code": None}])
async def test_a_code_is_needed_until_sign_up_is_opened(client, db_session, mail, code):
    assert (await client.get("/v1/public/signup")).json() == {"invite_required": True, "bot_check_site_key": None}
    resp = await client.post("/v1/auth/signup", json=_form(**code))
    assert resp.status_code == 422
    assert "invite code" in resp.json()["error"]["message"]
    assert await _count(db_session) == 0
    assert mail == {"code": [], "help": []}


async def test_only_a_head_admin_can_change_it(client: AsyncClient, db_session: AsyncSession):
    member = await _member(db_session)
    admin = await _member(db_session, ["admin"])
    head = await _member(db_session, ["head_admin"])
    opened = {"invite_required": False}

    assert (await client.get("/v1/admin/signup")).status_code == 401
    assert (await client.get("/v1/admin/signup", headers=_auth(member))).status_code == 403
    assert (await client.get("/v1/admin/signup", headers=_auth(admin))).json()["invite_required"] is True
    for user in (member, admin):
        assert (await client.put("/v1/admin/signup", json=opened, headers=_auth(user))).status_code == 403
    assert (await client.get("/v1/public/signup")).json() == {"invite_required": True, "bot_check_site_key": None}

    body = (await client.put("/v1/admin/signup", json=opened, headers=_auth(head))).json()
    assert body["invite_required"] is False
    assert body["changed_by"] == head.name
    assert (await client.get("/v1/public/signup")).json() == {"invite_required": False, "bot_check_site_key": None}


async def test_it_can_be_closed_again_and_every_change_is_kept(client: AsyncClient, db_session: AsyncSession):
    head = await _member(db_session, ["head_admin"])
    for required in (False, False, True):
        await client.put("/v1/admin/signup", json={"invite_required": required}, headers=_auth(head))
    # The repeated "open" changed nothing, so it isn't recorded.
    assert await db_session.scalar(select(func.count(SignupModeChange.id))) == 2
    assert (await client.post("/v1/auth/signup", json=_form())).status_code == 422


async def test_joining_without_a_code_when_open(client: AsyncClient, db_session: AsyncSession, mail):
    await _open(db_session)
    form = _form()
    resp = await client.post("/v1/auth/signup", json=form)
    assert resp.status_code == 201
    user = await db_session.scalar(select(User).where(User.email == form["email"]))
    assert user.joined_without_invite is True
    assert mail["code"] == [form["email"]]


async def test_a_code_still_works_when_open_and_a_bad_one_is_refused(client: AsyncClient, db_session: AsyncSession):
    await _open(db_session)
    invite = await _invite(db_session)
    form = _form(invite_code=invite.code)
    assert (await client.post("/v1/auth/signup", json=form)).status_code == 201
    await db_session.refresh(invite)
    assert invite.use_count == 1
    user = await db_session.scalar(select(User).where(User.email == form["email"]))
    assert user.joined_without_invite is False
    assert (await client.post("/v1/auth/signup", json=_form(invite_code="HEAL-NOPE"))).status_code == 404


async def test_under_18_is_refused_when_open(client: AsyncClient, db_session: AsyncSession):
    await _open(db_session)
    assert (await client.post("/v1/auth/signup", json=_form(age_range="13-17"))).status_code == 422
    assert await _count(db_session) == 0


async def test_answers_never_show_who_has_an_account(client: AsyncClient, db_session: AsyncSession, mail):
    await _open(db_session)
    member = await _member(db_session)
    known_phone = _form(phone=member.phone)
    answers = []
    for form in (_form(), _form(email=member.email), known_phone):
        resp = await client.post("/v1/auth/signup", json=form)
        assert resp.status_code == 201
        answers.append(resp.json())
    assert answers[0] == answers[1] == answers[2]
    assert answers[0]["id"] is None
    # Only the inbox that was typed learns that the sign-up didn't go through.
    assert mail["help"] == [known_phone["email"]]
    assert known_phone["email"] not in mail["code"]

    guess = {"phone_or_email": known_phone["email"], "otp_code": "000000"}
    resp = await client.post("/v1/auth/verify-otp", json=guess)
    assert resp.json()["error"]["message"].startswith("Invalid OTP")


async def test_the_daily_limit_holds_back_only_people_without_a_code(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(get_settings(), "OPEN_SIGNUP_DAILY_LIMIT", 1)
    await _open(db_session)
    await _member(db_session)  # invited members don't use up the limit
    await _member(db_session, joined_without_invite=True, created_at=datetime.now(UTC) - timedelta(hours=25))
    assert (await client.post("/v1/auth/signup", json=_form())).status_code == 201
    full = await client.post("/v1/auth/signup", json=_form())
    assert full.status_code == 429
    assert "try again tomorrow" in full.json()["error"]["message"]
    invite = await _invite(db_session)
    assert (await client.post("/v1/auth/signup", json=_form(invite_code=invite.code))).status_code == 201


async def test_google_sign_up_follows_the_same_rule(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
):
    async def verify(token: str, expected_nonce: str | None = None) -> dict:
        return {"sub": "google-1", "email": "g@example.com", "name": "Google Person"}

    monkeypatch.setattr(google_auth_service, "verify_google_token", verify)
    member = await _member(db_session)
    body = {
        "id_token": "x" * 20,
        "phone": member.phone,
        "city": "Pune",
        "age_range": "25-34",
        "roles": ["helper"],
    }
    # Closed: refused before the phone number is looked at.
    refused = await client.post("/v1/auth/google/signup", json=body)
    assert refused.status_code == 422
    assert "invite code" in refused.json()["error"]["message"]

    await _open(db_session)
    joined = await client.post("/v1/auth/google/signup", json={**body, "phone": "+919300000001"})
    assert joined.status_code == 201
    user = await db_session.scalar(select(User).where(User.email == "g@example.com"))
    assert user.joined_without_invite is True


async def test_uninvited_members_cannot_approve_requests_until_id_verified(
    client: AsyncClient, db_session: AsyncSession
):
    author = await _member(db_session)
    post = Post(
        author_id=author.id,
        title="Medicine needed",
        description="Insulin for my father by Tuesday.",
        category="urgent",
        urgency="high",
        city="Pune",
        status=PostStatus.SUBMITTED.value,
    )
    db_session.add(post)
    await db_session.commit()
    uninvited = await _member(db_session, joined_without_invite=True)
    vote = {"decision": "approve"}
    url = f"/v1/community-verification/{post.id}/vote"
    assert (await client.get("/v1/community-verification/queue", headers=_auth(uninvited))).status_code == 403
    assert (await client.post(url, json=vote, headers=_auth(uninvited))).status_code == 403
    checked = await _member(db_session, joined_without_invite=True, verification_level=2)
    assert (await client.post(url, json=vote, headers=_auth(checked))).status_code == 201
    invited = await _member(db_session)
    assert (await client.post(url, json=vote, headers=_auth(invited))).status_code == 201


@pytest.fixture
def cloudflare(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Bot check on, with Cloudflare saying yes only to "good"."""
    asked: list[str] = []

    async def siteverify(token: str, visitor_ip: str | None) -> dict:
        asked.append(token)
        if token == "offline":
            raise httpx.ConnectError("down")
        return {"success": token == "good"}

    monkeypatch.setattr(get_settings(), "TURNSTILE_SECRET_KEY", "test-secret")
    monkeypatch.setattr(bot_check, "_siteverify", siteverify)
    return asked


async def test_without_a_code_the_bot_check_must_pass(client: AsyncClient, db_session: AsyncSession, cloudflare):
    await _open(db_session)
    mode = (await client.get("/v1/public/signup")).json()
    assert mode == {"invite_required": False, "bot_check_site_key": get_settings().TURNSTILE_SITE_KEY}
    for token in (None, "bad", "offline"):
        resp = await client.post("/v1/auth/signup", json=_form(bot_check_token=token))
        assert resp.status_code == 422
        assert "you're a person" in resp.json()["error"]["message"]
    assert await _count(db_session) == 0
    assert (await client.post("/v1/auth/signup", json=_form(bot_check_token="good"))).status_code == 201


async def test_a_code_skips_the_bot_check(client: AsyncClient, db_session: AsyncSession, cloudflare):
    await _open(db_session)
    invite = await _invite(db_session)
    assert (await client.post("/v1/auth/signup", json=_form(invite_code=invite.code))).status_code == 201
    assert cloudflare == []


async def test_production_cannot_open_without_the_bot_check(
    client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
):
    head = await _member(db_session, ["head_admin"])
    monkeypatch.setattr(get_settings(), "APP_ENV", "production")
    opened = {"invite_required": False}
    refused = await client.put("/v1/admin/signup", json=opened, headers=_auth(head))
    assert refused.status_code == 409
    monkeypatch.setattr(get_settings(), "TURNSTILE_SECRET_KEY", "test-secret")
    assert (await client.put("/v1/admin/signup", json=opened, headers=_auth(head))).status_code == 200


async def test_a_code_typed_in_small_letters_works(client: AsyncClient, db_session: AsyncSession):
    invite = await _invite(db_session)
    form = _form(invite_code=f" {invite.code.lower()} ")
    assert (await client.post("/v1/auth/signup", json=form)).status_code == 201
    await db_session.refresh(invite)
    assert invite.use_count == 1
