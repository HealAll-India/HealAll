"""Who may sign up: invite-only, or open to anyone with a daily limit.

Invite-only is the default and the fallback. A valid invite code works in both
modes and is never held back by the daily limit.

Members who joined without a code can look around, but need one to post, comment,
chat, help or check requests (``ensure_invited``). They can add it later. The one
exception is asking for help: one request at a time, checked by the team alone
(``ensure_may_ask``), and whatever they need to answer people about it
(``ensure_invited_or_author``).
"""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import UserRole
from app.core.exceptions import (
    ForbiddenException,
    InvalidStateException,
    RateLimitException,
    ValidationException,
)
from app.models.post import Post, PostStatus
from app.models.signup import SignupModeChange
from app.models.user import User
from app.services import bot_check, invite_service

INVITE_REQUIRED = "HealAll is invite-only right now. Enter your invite code to join."
NEEDS_INVITE = "You need an invite code to do this. Add yours on your profile at healallindia.com."
ONE_AT_A_TIME = (
    "Without an invite code you can have one request at a time. "
    "Close or delete your last one first, or add a code on your profile at healallindia.com."
)
DAY_IS_FULL = "A lot of people joined today, so new sign-ups are paused. Please try again tomorrow."

FINISHED_REQUESTS = (PostStatus.RESOLVED.value, PostStatus.REJECTED.value)


@dataclass(frozen=True)
class SignupStatus:
    invite_required: bool
    changed_at: datetime | None
    changed_by: str | None
    joined_last_24h: int
    daily_limit: int
    bot_check_on: bool


async def _latest_change(db: AsyncSession) -> SignupModeChange | None:
    result = await db.execute(select(SignupModeChange).order_by(SignupModeChange.created_at.desc()).limit(1))
    return result.scalar_one_or_none()


async def invite_required(db: AsyncSession) -> bool:
    """True unless a head admin's latest change opened sign-up."""
    latest = await _latest_change(db)
    return latest is None or latest.invite_required


async def _joined_last_24h(db: AsyncSession) -> int:
    since = datetime.now(UTC) - timedelta(hours=24)
    count = await db.scalar(
        select(func.count(User.id)).where(User.joined_without_invite.is_(True), User.created_at >= since)
    )
    return int(count or 0)


async def status(db: AsyncSession) -> SignupStatus:
    """What admins see beside the switch."""
    latest = await _latest_change(db)
    name = None
    if latest is not None and latest.changed_by is not None:
        name = await db.scalar(select(User.name).where(User.id == latest.changed_by))
    return SignupStatus(
        invite_required=latest is None or latest.invite_required,
        changed_at=latest.created_at if latest else None,
        changed_by=name,
        joined_last_24h=await _joined_last_24h(db),
        daily_limit=get_settings().OPEN_SIGNUP_DAILY_LIMIT,
        bot_check_on=bot_check.site_key() is not None,
    )


async def set_invite_required(db: AsyncSession, admin: User, required: bool) -> None:
    """Open sign-up or make it invite-only again. Head admins only; every change is kept."""
    if UserRole.HEAD_ADMIN.value not in admin.roles:
        raise ForbiddenException("Only a head admin can change who may sign up")
    if required == await invite_required(db):
        return
    if not required and get_settings().APP_ENV == "production" and bot_check.site_key() is None:
        raise InvalidStateException("Turn on the bot check before opening sign-up")
    db.add(SignupModeChange(invite_required=required, changed_by=admin.id, created_at=datetime.now(UTC)))
    await db.flush()


async def check_may_sign_up(
    db: AsyncSession, invite_code: str | None, bot_check_token: str | None, visitor_ip: str | None
) -> None:
    """Raise unless this sign-up may go ahead. Does not use the code.

    Call this before anything that depends on the email or phone number, so
    that nobody can use sign-up to find out who has an account.
    """
    if invite_code:
        await invite_service.check_invite(db, invite_code)
        return
    if await invite_required(db):
        raise ValidationException(INVITE_REQUIRED)
    await bot_check.require_person(bot_check_token, visitor_ip)
    if await _joined_last_24h(db) >= get_settings().OPEN_SIGNUP_DAILY_LIMIT:
        raise RateLimitException(DAY_IS_FULL)


def ensure_invited(user: User) -> None:
    """Raise if this member can only look around until they add an invite code."""
    if user.joined_without_invite:
        raise ForbiddenException(NEEDS_INVITE)


async def ensure_invited_or_author(db: AsyncSession, user: User, post_id: UUID | None) -> None:
    """Like ``ensure_invited``, but anyone may answer people about their own request."""
    if not user.joined_without_invite:
        return
    if post_id and await db.scalar(select(Post.id).where(Post.id == post_id, Post.author_id == user.id)):
        return
    raise ForbiddenException(NEEDS_INVITE)


async def ensure_may_ask(db: AsyncSession, user_id: UUID) -> None:
    """Raise if this member has no invite code and already has a request that isn't over."""
    # Locked, so two requests sent at once can't both get through.
    uninvited = await db.scalar(select(User.joined_without_invite).where(User.id == user_id).with_for_update())
    if not uninvited:
        return
    unfinished = select(Post.id).where(
        Post.author_id == user_id, Post.deleted_at.is_(None), Post.status.not_in(FINISHED_REQUESTS)
    )
    if await db.scalar(unfinished.limit(1)):
        raise ForbiddenException(ONE_AT_A_TIME)


async def add_invite(db: AsyncSession, user_id: UUID, code: str) -> User:
    """Use an invite code on an account that was made without one."""
    # Locked, so a double tap can't use the code twice.
    result = await db.execute(
        select(User).where(User.id == user_id).with_for_update().execution_options(populate_existing=True)
    )
    user = result.scalar_one()
    if not user.joined_without_invite:
        raise InvalidStateException("You already have an invite, so you don't need to add a code")
    await invite_service.validate_and_use_invite(db, code)
    user.joined_without_invite = False
    await db.flush()
    return user
