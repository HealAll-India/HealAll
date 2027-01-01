"""Who may sign up: invite-only, or open to anyone with a daily limit.

Invite-only is the default and the fallback. A valid invite code works in both
modes and is never held back by the daily limit.

Members who joined without a code can use HealAll, but need one to help on a case
(``ensure_invited``). They can add it later.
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
from app.models.signup import SignupModeChange
from app.models.user import User
from app.services import bot_check, invite_service

INVITE_REQUIRED = "HealAll is invite-only right now. Enter your invite code to join."
INVITE_TO_HELP = "You need an invite code to help on a case. Add yours on your profile."
DAY_IS_FULL = "A lot of people joined today, so new sign-ups are paused. Please try again tomorrow."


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
    """Raise if this member still needs an invite code before helping on a case."""
    if user.joined_without_invite:
        raise ForbiddenException(INVITE_TO_HELP)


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
