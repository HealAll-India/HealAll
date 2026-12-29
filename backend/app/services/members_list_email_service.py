"""The email that tells members about the member list and how to hide from it.

The privacy policy promises an email for a change like this. An admin sends it
from the dashboard, a batch per request. Each member gets an email of their own.

Nobody gets it twice: a member's row in ``member_emails`` is committed before
their email is handed over, so a batch that stops halfway leaves a trace. When
we can't tell whether one went out, trying again uses the same idempotency key,
which Resend honours for 24 hours. After that it stays "unsure" and is left be.

The route commits between these steps, once per member.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import ColumnElement, and_, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import InvalidStateException
from app.models.member_email import MemberEmail
from app.models.user import User
from app.services import notification_service
from app.services.member_list_service import in_good_standing
from app.services.notification_service import SendOutcome

KIND = "members-list-2027-01"
IST = timezone(timedelta(hours=5, minutes=30))
# The email says "from January 6", so it's out of date once that day comes.
LIST_OPENS = date(2027, 1, 6)

# Resend's free plan sends 100 a day (UTC), sign-in codes included. This leaves 40 for those.
DAILY_LIMIT = 60
# Emails go out inside the request, which Lambda ends at 29 seconds.
BATCH_SIZE = 20
BATCH_SECONDS = 15.0

# Resend remembers a key for 24 hours; stop an hour early.
_SAFE_TO_RETRY = timedelta(hours=23)
# Longer than one request can take, so two presses at once never send to the same member.
_BUSY = timedelta(minutes=2)

SUBJECT = "A HealAll members list opens on January 6, and how to hide yourself"
_BODY = """Hi {first_name},

We're changing HealAll's privacy policy. From January 6, 2027, signed-in members can see a list of who else is on HealAll.

The list shows your name, photo, city, skills, verified badge and the tag you pick for yourself, if any. It never shows your phone number, your email address, your age, or whether you have asked for help. People who aren't signed in can't see it.

You're on the list unless you hide yourself. To hide, open your profile at healallindia.com/profile, go to Privacy, turn off "Show me in the members list" and press "Save privacy settings". You can do this now, and change it back at any time.

The full policy is at healallindia.com/privacy-policy. If you have a question, write to hello@healallindia.com.

The HealAll team
"""


@dataclass(frozen=True, slots=True)
class Recipient:
    user_id: UUID
    email: str
    name: str


@dataclass(frozen=True, slots=True)
class Summary:
    """What the dashboard shows before anyone presses Send. Counts only."""

    subject: str
    body: str
    to_send: int
    sent: int
    unsure: int
    left_today: int
    daily_limit: int
    out_of_date: bool


def body_for(name: str) -> str:
    words = name.split()
    return _BODY.format(first_name=words[0] if words else "there")


def _out_of_date(now: datetime) -> bool:
    return now.astimezone(IST).date() >= LIST_OPENS


def _may_get_it() -> ColumnElement[bool]:
    """Members in good standing with a confirmed email, whether or not they already hid."""
    return and_(in_good_standing(), User.email_verified)


def _not_yet(now: datetime) -> ColumnElement[bool]:
    """No email yet, or one we're unsure of while its key still protects against a second copy."""
    return or_(
        MemberEmail.user_id.is_(None),
        and_(MemberEmail.sent_at.is_(None), MemberEmail.first_tried_at > now - _SAFE_TO_RETRY),
    )


def _this_email() -> ColumnElement[bool]:
    return and_(MemberEmail.user_id == User.id, MemberEmail.kind == KIND)


async def _left_today(db: AsyncSession, now: datetime) -> int:
    midnight = now.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    tried = await db.scalar(select(func.count()).select_from(MemberEmail).where(MemberEmail.last_tried_at >= midnight))
    return max(0, DAILY_LIMIT - (tried or 0))


async def summary(db: AsyncSession, now: datetime | None = None) -> Summary:
    now = now or datetime.now(UTC)
    row = (
        await db.execute(
            select(
                func.count().filter(_may_get_it(), _not_yet(now)).label("to_send"),
                func.count(MemberEmail.sent_at).label("sent"),
                func.count()
                .filter(MemberEmail.sent_at.is_(None), MemberEmail.first_tried_at <= now - _SAFE_TO_RETRY)
                .label("unsure"),
            )
            .select_from(User)
            .outerjoin(MemberEmail, _this_email())
        )
    ).one()
    return Summary(
        subject=SUBJECT,
        body=_BODY.format(first_name="[first name]"),
        to_send=row.to_send,
        sent=row.sent,
        unsure=row.unsure,
        left_today=await _left_today(db, now),
        daily_limit=DAILY_LIMIT,
        out_of_date=_out_of_date(now),
    )


async def next_batch(db: AsyncSession, now: datetime | None = None) -> list[Recipient]:
    """Who to email next, within what is left of today's limit."""
    now = now or datetime.now(UTC)
    if _out_of_date(now):
        raise InvalidStateException("The members list has opened, so this email is out of date")
    size = min(BATCH_SIZE, await _left_today(db, now))
    if not size:
        return []
    rows = await db.execute(
        select(User.id, User.email, User.name)
        .outerjoin(MemberEmail, _this_email())
        .where(
            _may_get_it(),
            _not_yet(now),
            or_(MemberEmail.user_id.is_(None), MemberEmail.last_tried_at < now - _BUSY),
        )
        # In no set order, so a few addresses that are always refused can't hold up everyone else.
        .order_by(func.random())
        .limit(size)
    )
    return [Recipient(row.id, row.email, row.name) for row in rows]


async def claim(db: AsyncSession, recipient: Recipient, now: datetime | None = None) -> bool:
    """Take this member for this request. False when another request has them. Commit before ``send``."""
    now = now or datetime.now(UTC)
    fresh = await db.scalar(
        insert(MemberEmail)
        .values(user_id=recipient.user_id, kind=KIND, first_tried_at=now, last_tried_at=now)
        .on_conflict_do_nothing()
        .returning(MemberEmail.user_id)
    )
    if fresh:
        return True
    again = await db.scalar(
        update(MemberEmail)
        .where(
            MemberEmail.user_id == recipient.user_id,
            MemberEmail.kind == KIND,
            MemberEmail.sent_at.is_(None),
            MemberEmail.first_tried_at > now - _SAFE_TO_RETRY,
            MemberEmail.last_tried_at < now - _BUSY,
        )
        .values(last_tried_at=now)
        .returning(MemberEmail.user_id)
    )
    return again is not None


async def send(recipient: Recipient) -> SendOutcome:
    return await notification_service.send_email_once(
        recipient.email, SUBJECT, body_for(recipient.name), key=f"{KIND}/{recipient.user_id}"
    )


async def record(db: AsyncSession, recipient: Recipient, outcome: SendOutcome, now: datetime | None = None) -> None:
    """Keep how it went. A clear refusal frees the member for the next press."""
    this_one = and_(MemberEmail.user_id == recipient.user_id, MemberEmail.kind == KIND)
    if outcome is SendOutcome.SENT:
        await db.execute(update(MemberEmail).where(this_one).values(sent_at=now or datetime.now(UTC)))
    elif outcome is SendOutcome.REFUSED:
        # Unless an earlier try may have gone out: then its key still has to protect the member.
        await db.execute(delete(MemberEmail).where(this_one, MemberEmail.first_tried_at == MemberEmail.last_tried_at))
