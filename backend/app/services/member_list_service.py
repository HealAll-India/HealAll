"""The member list: signed-in members see who else is on HealAll.

Efficient by keeping three things in the instance's memory (``LocalCache``):
pages of members, the filter choices, and who is asking. Pages are shared by
everyone, so members in a block with the viewer are taken out afterwards. While
all three are warm, a view reads nothing from the database.

The price is that a change made through another instance shows up to
``CACHE_SECONDS`` late. ``forget`` clears this instance's copies at once; call
it after committing a change to anything the list shows or hides.
"""

from __future__ import annotations

import base64
import binascii
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import ColumnElement, and_, func, or_, select, tuple_
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import AgeRange, VerificationLevel
from app.core.exceptions import ForbiddenException, NotFoundException, UnauthenticatedException, ValidationException
from app.core.local_cache import LocalCache
from app.models.privacy import UserBlock, UserPrivacySettings
from app.models.user import User, UserSkill
from app.services import signup_service

# Whether members who never chose are on the list. The only place this is
# decided: a member's own choice is stored, "never chose" is stored as NULL.
LISTED_BY_DEFAULT = True

# Closed until members have had time to hide themselves: the switch and the
# privacy policy go live first. Open it together with MEMBERS_PAGE_OPEN in
# frontend/lib/data/members.ts.
LIST_IS_OPEN = False

PAGE_SIZE = 24
CACHE_SECONDS = 60
_CHOICES_CACHE_SECONDS = 300
_MAX_CITIES = 300
_MAX_SKILLS = 60

_pages = LocalCache(CACHE_SECONDS, max_entries=500)
_viewers = LocalCache(CACHE_SECONDS, max_entries=2000)
_choices = LocalCache(_CHOICES_CACHE_SECONDS, max_entries=1)


@dataclass(frozen=True, slots=True)
class Viewer:
    """The member asking, and the members a block hides from them (either way round)."""

    id: UUID
    listed: bool
    invited: bool
    blocked: frozenset[UUID]


@dataclass(frozen=True, slots=True)
class ListedMember:
    id: UUID
    name: str
    avatar_url: str | None
    city: str | None
    skills: tuple[str, ...]
    verification_level: int
    member_tag: str | None


@dataclass(frozen=True, slots=True)
class MemberPage:
    members: tuple[ListedMember, ...]
    next_cursor: str | None


@dataclass(frozen=True, slots=True)
class FilterChoices:
    cities: tuple[str, ...]
    skills: tuple[str, ...]


def forget() -> None:
    """Drop this instance's copies, so a change just committed shows on the next view."""
    _pages.clear()
    _viewers.clear()
    _choices.clear()


def require_open() -> None:
    if not LIST_IS_OPEN:
        raise NotFoundException("The member list isn't open yet")


def require_invited(viewer: Viewer) -> None:
    """Anyone can sign up once that is open, so the list waits for an invite code."""
    if not viewer.invited:
        raise ForbiddenException(signup_service.NEEDS_INVITE)


def is_listed(choice: bool | None) -> bool:
    """A member's setting, with the default filled in when they never chose."""
    return LISTED_BY_DEFAULT if choice is None else choice


def in_good_standing() -> ColumnElement[bool]:
    """Open, confirmed accounts of adults, not suspended or restricted right now."""
    return and_(
        User.is_active,
        User.deleted_at.is_(None),
        or_(User.suspended_until.is_(None), User.suspended_until <= datetime.now(UTC)),
        # Sign-ups that never confirmed their email, and accounts being closed for age.
        User.verification_level >= VerificationLevel.PHONE_EMAIL_VERIFIED.value,
        User.age_range != AgeRange.TEEN.value,
    )


def _on_the_list() -> ColumnElement[bool]:
    """Who the list shows. Needs an outer join to ``UserPrivacySettings``."""
    return and_(func.coalesce(UserPrivacySettings.show_in_members, LISTED_BY_DEFAULT), in_good_standing())


def _city_is_shown() -> ColumnElement[bool]:
    return func.coalesce(UserPrivacySettings.show_full_city, True)


async def get_viewer(db: AsyncSession, user_id: UUID) -> Viewer:
    """Who is asking. Refuses closed accounts, as ``deps.get_current_user`` does."""
    return await _viewers.get_or_load(user_id, lambda: _load_viewer(db, user_id))


async def _load_viewer(db: AsyncSession, user_id: UUID) -> Viewer:
    blocked_by_viewer = select(func.array_agg(UserBlock.blocked_id)).where(UserBlock.blocker_id == user_id)
    blocked_viewer = select(func.array_agg(UserBlock.blocker_id)).where(UserBlock.blocked_id == user_id)
    row = (
        await db.execute(
            select(
                User.is_active,
                User.joined_without_invite,
                UserPrivacySettings.show_in_members,
                blocked_by_viewer.scalar_subquery().label("blocked"),
                blocked_viewer.scalar_subquery().label("blocked_by"),
            )
            .outerjoin(UserPrivacySettings, UserPrivacySettings.user_id == User.id)
            .where(User.id == user_id, User.deleted_at.is_(None))
        )
    ).one_or_none()
    if row is None:
        raise UnauthenticatedException("User not found")
    if not row.is_active:
        raise UnauthenticatedException("User account is inactive")
    return Viewer(
        id=user_id,
        listed=is_listed(row.show_in_members),
        invited=not row.joined_without_invite,
        blocked=frozenset([*(row.blocked or ()), *(row.blocked_by or ())]),
    )


def _encode_cursor(sort_name: str, user_id: UUID) -> str:
    return base64.urlsafe_b64encode(json.dumps([sort_name, str(user_id)]).encode()).decode().rstrip("=")


def _decode_cursor(cursor: str) -> tuple[str, UUID]:
    try:
        raw: Any = json.loads(base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)))
        sort_name, user_id = raw
        if not isinstance(sort_name, str) or "\x00" in sort_name:
            raise ValueError("not a name")
        return sort_name, UUID(user_id)
    except (binascii.Error, ValueError, TypeError, AttributeError) as error:
        raise ValidationException("That page link isn't valid. Open the member list again.") from error


async def get_page(
    db: AsyncSession, city: str | None = None, skill: str | None = None, cursor: str | None = None
) -> MemberPage:
    """One page, the same for every viewer: take out ``Viewer.blocked`` before showing it."""
    city = (city or "").strip() or None
    skill = (skill or "").strip().lower() or None
    after = _decode_cursor(cursor) if cursor else None
    return await _pages.get_or_load((city, skill, after), lambda: _load_page(db, city, skill, after))


async def _load_page(
    db: AsyncSession, city: str | None, skill: str | None, after: tuple[str, UUID] | None
) -> MemberPage:
    sort_name = func.lower(User.name)
    skills = (
        select(func.array_agg(aggregate_order_by(UserSkill.skill, UserSkill.skill)))
        .where(UserSkill.user_id == User.id)
        .correlate(User)
        .scalar_subquery()
    )
    query = (
        select(
            User.id,
            User.name,
            sort_name.label("sort_name"),
            User.avatar_url,
            User.city,
            _city_is_shown().label("city_is_shown"),
            skills.label("skills"),
            User.verification_level,
            User.member_tag,
        )
        .outerjoin(UserPrivacySettings, UserPrivacySettings.user_id == User.id)
        .where(_on_the_list())
        .order_by(sort_name, User.id)
        .limit(PAGE_SIZE + 1)
    )
    if city:
        # A hidden city must not be found by filtering for it either.
        query = query.where(User.city == city, _city_is_shown())
    if skill:
        query = query.where(User.id.in_(select(UserSkill.user_id).where(func.lower(UserSkill.skill) == skill)))
    if after:
        query = query.where(tuple_(sort_name, User.id) > tuple_(*after))

    rows = (await db.execute(query)).all()
    shown = rows[:PAGE_SIZE]
    return MemberPage(
        members=tuple(
            ListedMember(
                id=row.id,
                name=row.name,
                avatar_url=row.avatar_url or None,
                city=row.city if row.city_is_shown else None,
                skills=tuple(row.skills or ()),
                verification_level=row.verification_level,
                member_tag=row.member_tag,
            )
            for row in shown
        ),
        next_cursor=_encode_cursor(shown[-1].sort_name, shown[-1].id) if len(rows) > PAGE_SIZE else None,
    )


async def get_choices(db: AsyncSession) -> FilterChoices:
    """Cities and the most common skills on the list, without counts."""
    return await _choices.get_or_load("choices", lambda: _load_choices(db))


async def _load_choices(db: AsyncSession) -> FilterChoices:
    listed = (
        select(User.id, User.city, _city_is_shown().label("city_is_shown"))
        .outerjoin(UserPrivacySettings, UserPrivacySettings.user_id == User.id)
        .where(_on_the_list())
        .cte("listed")
        .prefix_with("MATERIALIZED")
    )
    cities = (
        select(listed.c.city).where(listed.c.city_is_shown).distinct().order_by(listed.c.city).limit(_MAX_CITIES)
    ).subquery()
    # Spellings that differ only in capitals are one choice.
    skills = (
        select(func.min(UserSkill.skill).label("skill"))
        .join(listed, listed.c.id == UserSkill.user_id)
        .group_by(func.lower(UserSkill.skill))
        .order_by(func.count().desc(), func.lower(UserSkill.skill))
        .limit(_MAX_SKILLS)
    ).subquery()
    row = (
        await db.execute(
            select(
                select(func.array_agg(cities.c.city)).scalar_subquery().label("cities"),
                select(func.array_agg(skills.c.skill)).scalar_subquery().label("skills"),
            )
        )
    ).one()
    return FilterChoices(
        cities=tuple(sorted(row.cities or ())), skills=tuple(sorted(row.skills or (), key=str.casefold))
    )
