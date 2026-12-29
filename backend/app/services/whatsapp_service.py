"""Sign-in by WhatsApp, where the person messages HealAll and we send nothing.

A browser asks for a code. The person sends it to HealAll's WhatsApp number in
a ready-written message, Meta tells us which account sent it, and that browser,
and no other, may then act as the sender.

Two rules keep accounts apart:

* Only ``link`` ties a WhatsApp to an account, and it needs a session as well
  as the message. Sessions come from an emailed code, Google, or a WhatsApp
  that is already linked, so neither a phone number typed at sign-up (never
  checked) nor an email typed at sign-up (not yet checked) opens an account.
* A number alone isn't enough once Meta has told us the person's id: numbers
  are handed to new people, ids are not.
"""

import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

import jwt
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import UserRole
from app.core.exceptions import (
    DuplicateException,
    ExpiredException,
    ForbiddenException,
    NotFoundException,
    ValidationException,
)
from app.core.security import hash_token
from app.models.user import User
from app.models.whatsapp import WhatsAppCheck
from app.services import auth_service
from app.services import whatsapp_message as wording
from app.services.whatsapp_message import Incoming

settings = get_settings()

CODE_MINUTES = 10
# After the message arrives, long enough to fill in the sign-up form.
PROVEN_MINUTES = 30
MAX_PER_SENDER_PER_HOUR = 10
NOT_ME_DAYS = 7

OFF = "Sign-in by WhatsApp isn't available right now. Please use Google or your email."
START_AGAIN = "That WhatsApp check has ended. Please start again."
STAFF_ONLY_EMAIL = "HealAll team accounts can't use WhatsApp to sign in. Please use Google or your email."
LINKED_ELSEWHERE = "This WhatsApp already signs in to another HealAll account."

# What the waiting page is told. The other states are the values of ``problem``.
WAITING = "waiting"
PROVEN = "proven"
EXPIRED = "expired"
CHANGED = "changed"
FORWARDED = "forwarded"
TOO_MANY = "too_many"


@dataclass(frozen=True)
class Started:
    browser_secret: str
    text: str
    link: str


def require_on() -> None:
    if not settings.whatsapp_sign_in_active:
        raise NotFoundException(OFF)


def _is_member_only(user: User) -> bool:
    return set(user.roles) <= {UserRole.HELPER.value, UserRole.HELP_SEEKER.value}


def _keyed(purpose: str, value: str) -> str:
    return hmac.new(settings.APP_SECRET_KEY.encode(), f"{purpose}:{value}".encode(), hashlib.sha256).hexdigest()


async def delete_old_checks(db: AsyncSession) -> None:
    """Runs when anyone starts a check, as no worker is deployed to do it on a schedule."""
    old = (
        select(WhatsAppCheck.id)
        .where(WhatsAppCheck.created_at < datetime.now(UTC) - timedelta(hours=1))
        .with_for_update(skip_locked=True)
    )
    await db.execute(
        delete(WhatsAppCheck).where(WhatsAppCheck.id.in_(old)).execution_options(synchronize_session=False)
    )


async def start(db: AsyncSession, user: User | None, user_agent: str) -> Started:
    """A new code for this browser. With ``user``, it can only link that account."""
    require_on()
    if user is not None and not _is_member_only(user):
        raise ForbiddenException(STAFF_ONLY_EMAIL)
    await delete_old_checks(db)

    code = wording.new_code()
    browser_secret = secrets.token_urlsafe(32)
    device = wording.device_name(user_agent)
    db.add(
        WhatsAppCheck(
            code_hash=hash_token(code),
            browser_hash=hash_token(browser_secret),
            device=device,
            user_id=user.id if user else None,
            expires_at=datetime.now(UTC) + timedelta(minutes=CODE_MINUTES),
        )
    )
    await db.flush()
    text = wording.link_text(code, user.email) if user else wording.sign_in_text(code, device)
    return Started(browser_secret, text, wording.chat_link(settings.whatsapp_number_digits, text))


async def receive(db: AsyncSession, message: Incoming) -> None:
    """Record who sent a code. Messages that aren't a live code are ignored."""
    if message.phone is None and message.user_id is None:
        return
    code = wording.find_code(message.text)
    if code is None:
        return
    check = await db.scalar(select(WhatsAppCheck).where(WhatsAppCheck.code_hash == hash_token(code)).with_for_update())
    # The first sender keeps it: a code can't be proven twice.
    if check is None or check.proven_at is not None or check.expires_at <= datetime.now(UTC):
        return

    if check.user_id is None:
        expected = wording.sign_in_text(code, check.device)
    else:
        email = await db.scalar(select(User.email).where(User.id == check.user_id))
        expected = wording.link_text(code, email or "")
    if message.forwarded:
        check.problem = FORWARDED
    elif not wording.same_text(message.text, expected):
        check.problem = CHANGED
    else:
        sender_key = _keyed("whatsapp-sender", message.user_id or message.phone or "")
        recent = await db.scalar(select(func.count(WhatsAppCheck.id)).where(WhatsAppCheck.sender_key == sender_key))
        if (recent or 0) >= MAX_PER_SENDER_PER_HOUR:
            check.problem = TOO_MANY
        else:
            now = datetime.now(UTC)
            check.problem = None
            check.phone = message.phone
            check.whatsapp_user_id = message.user_id
            check.sender_key = sender_key
            check.proven_at = now
            check.expires_at = now + timedelta(minutes=PROVEN_MINUTES)
    await db.flush()


async def state(db: AsyncSession, browser_secret: str | None) -> str:
    """What the waiting page should show."""
    if not browser_secret:
        return EXPIRED
    check = await db.scalar(select(WhatsAppCheck).where(WhatsAppCheck.browser_hash == hash_token(browser_secret)))
    if check is None or check.used_at is not None or check.expires_at <= datetime.now(UTC):
        return EXPIRED
    if check.proven_at is not None:
        return PROVEN
    return check.problem or WAITING


async def _proven_check(db: AsyncSession, browser_secret: str | None) -> WhatsAppCheck:
    """This browser's proven, unused check, locked so it can be used only once."""
    check = None
    if browser_secret:
        check = await db.scalar(
            select(WhatsAppCheck).where(WhatsAppCheck.browser_hash == hash_token(browser_secret)).with_for_update()
        )
    if check is None or check.proven_at is None or check.used_at is not None or check.expires_at <= datetime.now(UTC):
        raise ExpiredException(START_AGAIN)
    return check


def _use(check: WhatsAppCheck) -> None:
    check.used_at = datetime.now(UTC)
    check.phone = None
    check.whatsapp_user_id = None


async def _member_for(db: AsyncSession, check: WhatsAppCheck) -> User | None:
    """The member who linked the WhatsApp that sent this check's code."""
    if check.whatsapp_user_id:
        member = await db.scalar(
            select(User).where(User.whatsapp_user_id == check.whatsapp_user_id, User.deleted_at.is_(None))
        )
        if member is not None:
            return member
    if check.phone is None:
        return None
    member = await db.scalar(select(User).where(User.whatsapp_phone == check.phone, User.deleted_at.is_(None)))
    if member is None:
        return None
    if member.whatsapp_user_id and check.whatsapp_user_id:
        # Same number, different person: the number has a new owner.
        return None
    if check.whatsapp_user_id:
        member.whatsapp_user_id = check.whatsapp_user_id
        await db.flush()
    return member


@dataclass(frozen=True)
class SignIn:
    """``user`` is None when no account uses that WhatsApp yet; ``phone`` then fills the sign-up form."""

    user: User | None
    phone: str | None
    device: str


async def sign_in(db: AsyncSession, browser_secret: str | None) -> SignIn:
    """The member this browser may be signed in as. Uses the check up when there is one."""
    require_on()
    check = await _proven_check(db, browser_secret)
    if check.user_id is not None:
        # Asked for from a signed-in page, with a message about linking.
        raise ExpiredException(START_AGAIN)
    member = await _member_for(db, check)
    if member is None:
        return SignIn(None, check.phone, check.device)
    if not _is_member_only(member):
        raise ForbiddenException(STAFF_ONLY_EMAIL)
    device = check.device
    _use(check)
    await db.flush()
    return SignIn(member, None, device)


async def link(db: AsyncSession, user: User, browser_secret: str | None) -> str:
    """Let the WhatsApp proven in this browser sign in to ``user``. Returns the device name."""
    require_on()
    if not _is_member_only(user):
        raise ForbiddenException(STAFF_ONLY_EMAIL)
    check = await _proven_check(db, browser_secret)
    if check.user_id is not None and check.user_id != user.id:
        raise ExpiredException(START_AGAIN)

    same = []
    if check.whatsapp_user_id:
        same.append(User.whatsapp_user_id == check.whatsapp_user_id)
    if check.phone:
        same.append(User.whatsapp_phone == check.phone)
    others = await db.scalars(select(User).where(or_(*same), User.id != user.id).with_for_update())
    for other in others.all():
        new_owner = (
            other.whatsapp_user_id and check.whatsapp_user_id and other.whatsapp_user_id != check.whatsapp_user_id
        )
        if not new_owner:
            raise DuplicateException(LINKED_ELSEWHERE)
        unlink(other)
    try:
        async with db.begin_nested():
            await db.flush()
            user.whatsapp_phone = check.phone
            user.whatsapp_user_id = check.whatsapp_user_id
            user.whatsapp_linked_at = datetime.now(UTC)
            await db.flush()
    except IntegrityError as exc:  # linked elsewhere in the same moment
        raise DuplicateException(LINKED_ELSEWHERE) from exc
    device = check.device
    _use(check)
    await db.flush()
    return device


def unlink(user: User) -> None:
    user.whatsapp_phone = None
    user.whatsapp_user_id = None
    user.whatsapp_linked_at = None


# --- Telling the member -----------------------------------------------------


def known_browser_value(user: User) -> str:
    """Cookie for a browser this member used WhatsApp sign-in on. Changes when they link again."""
    linked_at = user.whatsapp_linked_at.astimezone(UTC).isoformat() if user.whatsapp_linked_at else ""
    return _keyed("whatsapp-known-browser", f"{user.id}:{linked_at}")


def is_known_browser(user: User, cookie: str | None) -> bool:
    return wording.same_secret(cookie or "", known_browser_value(user))


def _not_me_key() -> str:
    # Its own key, so this token can never pass for an access token.
    return _keyed("whatsapp-not-me", "key")


def not_me_link(user: User) -> str:
    """The "this wasn't me" link for emails. After the #, so it reaches no server log."""
    token = jwt.encode(
        {"sub": str(user.id), "exp": datetime.now(UTC) + timedelta(days=NOT_ME_DAYS)}, _not_me_key(), algorithm="HS256"
    )
    return f"https://healallindia.com/whatsapp-not-me#{token}"


async def not_me(db: AsyncSession, token: str) -> None:
    """Stop WhatsApp sign-in for the account and end every session."""
    try:
        user_id = UUID(jwt.decode(token, _not_me_key(), algorithms=["HS256"])["sub"])
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise ValidationException("This link has expired. Write to hello@healallindia.com and we'll help.") from exc
    user = await db.scalar(select(User).where(User.id == user_id, User.deleted_at.is_(None)))
    if user is not None:
        unlink(user)
        await auth_service.revoke_all_user_tokens(db, user.id)
