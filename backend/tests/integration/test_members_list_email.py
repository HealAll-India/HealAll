"""The email about the member list: who gets it, and that nobody gets it twice. No real email is sent."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole
from app.core.security import create_access_token
from app.models.member_email import MemberEmail
from app.models.privacy import UserPrivacySettings
from app.models.user import User
from app.services import members_list_email_service as service
from app.services import notification_service
from app.services.notification_service import ConsoleProvider, ResendProvider, SendOutcome

URL = "/v1/admin/members-list-email"
_numbers = iter(range(1, 9999))


async def add(db: AsyncSession, name: str = "Asha Rao", **fields) -> User:
    n = next(_numbers)
    member = User(
        **{
            "name": name,
            "phone": f"+91980000{n:04d}",
            "email": f"m{n}@example.com",
            "city": "Pune, Maharashtra",
            "age_range": "25-34",
            "roles": [UserRole.HELPER.value],
            "verification_level": 1,
            "email_verified": True,
            **fields,
        }
    )
    db.add(member)
    await db.commit()
    return member


@pytest.fixture
async def admin(db_session: AsyncSession) -> dict[str, str]:
    """An admin's headers. Their own email isn't confirmed, so they aren't counted."""
    user = await add(db_session, "Admin", roles=[UserRole.ADMIN.value], email_verified=False)
    token = create_access_token(subject=str(user.id), roles=user.roles, verification_level=1)
    return {"Authorization": f"Bearer {token}"}


class ServerDied(Exception):
    pass


class Outbox:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str, str, str]] = []
        self.answer: Callable[[str], SendOutcome] = lambda _to: SendOutcome.SENT

    async def send_email_once(self, to: str, subject: str, body: str, key: str) -> SendOutcome:
        self.sent.append((to, subject, body, key))
        return self.answer(to)

    @property
    def to(self) -> list[str]:
        return [email[0] for email in self.sent]


@pytest.fixture(autouse=True)
def outbox(monkeypatch: pytest.MonkeyPatch) -> Outbox:
    box = Outbox()
    monkeypatch.setattr(notification_service, "send_email_once", box.send_email_once)
    return box


@pytest.fixture(autouse=True)
def _before_it_opens(monkeypatch: pytest.MonkeyPatch) -> None:
    """These tests must still pass after January 6."""
    monkeypatch.setattr(service, "LIST_OPENS", (datetime.now(UTC) + timedelta(days=7)).date())


async def press(client: AsyncClient, headers: dict[str, str]) -> dict:
    response = await client.post(URL, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def look(client: AsyncClient, headers: dict[str, str]) -> dict:
    response = await client.get(URL, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def age(db: AsyncSession, by: timedelta) -> None:
    """Let time pass for every email tried so far."""
    await db.execute(
        update(MemberEmail).values(
            first_tried_at=MemberEmail.first_tried_at - by, last_tried_at=MemberEmail.last_tried_at - by
        )
    )
    await db.commit()


@pytest.mark.parametrize("roles", [["helper"], ["moderator"], ["case_verifier"]])
async def test_only_admins(client: AsyncClient, db_session: AsyncSession, outbox: Outbox, roles: list[str]):
    member = await add(db_session, roles=roles)
    headers = {"Authorization": f"Bearer {create_access_token(str(member.id), roles, 1)}"}
    for call in (client.get, client.post):
        assert (await call(URL, headers=headers)).status_code == 403
        assert (await call(URL)).status_code == 401
    assert outbox.sent == []


async def test_looking_shows_the_words_and_the_count_and_sends_nothing(
    client: AsyncClient, db_session: AsyncSession, admin: dict[str, str], outbox: Outbox
):
    await add(db_session)
    seen = await look(client, admin)
    assert seen["to_send"] == 1
    assert (seen["sent"], seen["unsure"], seen["left_today"], seen["out_of_date"]) == (0, 0, 60, False)
    assert seen["body"].startswith("Hi [first name],\n\nWe're changing HealAll's privacy policy.")
    assert outbox.sent == []

    await press(client, admin)
    _to, subject, body, _key = outbox.sent[0]
    assert subject == seen["subject"]
    assert body == seen["body"].replace("[first name]", "Asha")


async def test_who_gets_it(client: AsyncClient, db_session: AsyncSession, admin: dict[str, str], outbox: Outbox):
    now = datetime.now(UTC)
    yes = await add(db_session, "Yes")
    hidden = await add(db_session, "Already hid")
    db_session.add(UserPrivacySettings(user_id=hidden.id, show_in_members=False))
    await db_session.commit()
    await add(db_session, "Banned", is_active=False)
    await add(db_session, "Deleted", deleted_at=now)
    await add(db_session, "Suspended", suspended_until=now + timedelta(days=1))
    await add(db_session, "Not confirmed", verification_level=0)
    await add(db_session, "Email not confirmed", email_verified=False)
    await add(db_session, "Under 18", age_range="13-17")

    assert (await look(client, admin))["to_send"] == 2
    assert (await press(client, admin))["sent"] == 2
    # One email each, so nobody sees another address.
    assert sorted(outbox.to) == sorted([yes.email, hidden.email])


async def test_pressing_again_sends_only_what_is_left(
    client: AsyncClient, db_session: AsyncSession, admin: dict[str, str], outbox: Outbox
):
    for _ in range(service.BATCH_SIZE + 5):
        await add(db_session)
    first = await press(client, admin)
    assert (first["sent"], first["to_send"], first["left_today"]) == (20, 5, 40)
    assert (await press(client, admin))["sent"] == 5
    assert (await press(client, admin)) == {
        "sent": 0, "refused": 0, "unclear": 0, "to_send": 0, "left_today": 35
    }  # fmt: skip
    assert len(outbox.to) == len(set(outbox.to)) == 25


async def test_the_day_keeps_room_for_sign_in_codes(
    client: AsyncClient,
    db_session: AsyncSession,
    admin: dict[str, str],
    outbox: Outbox,
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(service, "DAILY_LIMIT", 3)
    for _ in range(5):
        await add(db_session)
    assert (await press(client, admin))["sent"] == 3
    assert (await press(client, admin))["sent"] == 0
    await age(db_session, timedelta(days=1))
    assert (await press(client, admin))["sent"] == 2
    assert len(set(outbox.to)) == len(outbox.to) == 5


async def test_stopping_halfway_never_sends_twice(
    client: AsyncClient, db_session: AsyncSession, admin: dict[str, str], outbox: Outbox
):
    """The server dies right after handing one over: the same key makes the retry harmless."""
    member = await add(db_session)

    def die(_to: str) -> SendOutcome:
        raise ServerDied

    outbox.answer = die
    with pytest.raises(ServerDied):
        await client.post(URL, headers=admin)
    await db_session.rollback()
    outbox.answer = lambda _to: SendOutcome.SENT

    # Right away another press leaves them alone: the first may still be running.
    assert (await press(client, admin))["sent"] == 0
    await age(db_session, timedelta(minutes=5))
    assert (await press(client, admin))["sent"] == 1
    assert outbox.to == [member.email, member.email]
    assert outbox.sent[0][3] == outbox.sent[1][3]
    assert (await press(client, admin))["sent"] == 0


async def test_an_unclear_one_is_left_alone_once_its_key_runs_out(
    client: AsyncClient, db_session: AsyncSession, admin: dict[str, str], outbox: Outbox
):
    await add(db_session)
    outbox.answer = lambda _to: SendOutcome.UNKNOWN
    assert (await press(client, admin))["unclear"] == 1
    await age(db_session, timedelta(hours=24))
    outbox.answer = lambda _to: SendOutcome.SENT
    assert (await press(client, admin))["sent"] == 0
    seen = await look(client, admin)
    assert (seen["to_send"], seen["unsure"]) == (0, 1)


async def test_a_refused_one_can_be_tried_again(
    client: AsyncClient, db_session: AsyncSession, admin: dict[str, str], outbox: Outbox
):
    member = await add(db_session)
    outbox.answer = lambda _to: SendOutcome.REFUSED
    result = await press(client, admin)
    assert (result["refused"], result["to_send"]) == (1, 1)
    outbox.answer = lambda _to: SendOutcome.SENT
    assert (await press(client, admin))["sent"] == 1
    assert (await db_session.scalar(select(MemberEmail.sent_at).where(MemberEmail.user_id == member.id))) is not None


async def test_bad_addresses_do_not_hold_up_the_rest(
    client: AsyncClient, db_session: AsyncSession, admin: dict[str, str], outbox: Outbox
):
    bad = {(await add(db_session, "Bad")).email for _ in range(3)}
    good = {(await add(db_session)).email for _ in range(5)}
    outbox.answer = lambda to: SendOutcome.REFUSED if to in bad else SendOutcome.SENT
    for _ in range(60):
        await press(client, admin)
    assert (await look(client, admin))["sent"] == 5
    assert all(outbox.to.count(email) == 1 for email in good)


async def test_stops_when_the_provider_is_down(
    client: AsyncClient, db_session: AsyncSession, admin: dict[str, str], outbox: Outbox
):
    for _ in range(6):
        await add(db_session)
    outbox.answer = lambda _to: SendOutcome.UNKNOWN
    assert (await press(client, admin))["unclear"] == 3
    assert len(outbox.sent) == 3


async def test_two_presses_at_once_cannot_take_the_same_member(db_session: AsyncSession):
    member = await add(db_session)
    recipient = service.Recipient(member.id, member.email, member.name)
    assert await service.claim(db_session, recipient) is True
    await db_session.commit()
    assert await service.claim(db_session, recipient) is False


async def test_not_after_the_list_opened(
    client: AsyncClient,
    db_session: AsyncSession,
    admin: dict[str, str],
    outbox: Outbox,
    monkeypatch: pytest.MonkeyPatch,
):
    await add(db_session)
    monkeypatch.setattr(service, "LIST_OPENS", datetime.now(service.IST).date())
    assert (await look(client, admin))["out_of_date"] is True
    assert (await client.post(URL, headers=admin)).status_code == 409
    assert outbox.sent == []


# --- What Resend's answers mean -------------------------------------------------------


@pytest.mark.parametrize(
    ("status", "outcome"),
    [
        (200, SendOutcome.SENT),
        (422, SendOutcome.REFUSED),
        (429, SendOutcome.REFUSED),
        (409, SendOutcome.UNKNOWN),
        (500, SendOutcome.UNKNOWN),
        (None, SendOutcome.UNKNOWN),
    ],
)
async def test_resend_answers(monkeypatch: pytest.MonkeyPatch, status: int | None, outcome: SendOutcome):
    requests: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if status is None:
            raise httpx.ReadTimeout("no answer")
        return httpx.Response(status, json={})

    real = httpx.AsyncClient
    monkeypatch.setattr(httpx, "AsyncClient", lambda **_: real(transport=httpx.MockTransport(answer)))
    provider = ResendProvider()

    assert await provider.send_email_once("a@example.com", "Subject", "Text", key="k1") is outcome
    assert requests[0].headers["idempotency-key"] == "k1"
    # Every other email works as before, without a key.
    assert await provider.send_email("a@example.com", "Subject", "Text") is (outcome is SendOutcome.SENT)
    assert "idempotency-key" not in requests[1].headers


async def test_the_development_provider_only_logs():
    assert await ConsoleProvider().send_email_once("a@example.com", "s", "b", key="k") is SendOutcome.SENT
