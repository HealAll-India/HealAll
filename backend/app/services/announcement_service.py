"""Announcements: news from the HealAll team to members."""

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole
from app.core.exceptions import ForbiddenException, NotFoundException
from app.models.announcement import Announcement, AnnouncementRead
from app.models.user import User

_ADMIN_ROLES = {UserRole.ADMIN.value, UserRole.HEAD_ADMIN.value}


def _require_admin(user: User) -> None:
    if not _ADMIN_ROLES.intersection(user.roles or []):
        raise ForbiddenException("Only admins can manage announcements")


async def _get(db: AsyncSession, announcement_id: UUID) -> Announcement:
    result = await db.execute(
        select(Announcement).where(Announcement.id == announcement_id, Announcement.deleted_at.is_(None))
    )
    announcement = result.scalar_one_or_none()
    if not announcement:
        raise NotFoundException("Announcement not found")
    return announcement


async def list_announcements(
    db: AsyncSession, page: int, per_page: int
) -> tuple[list[Announcement], int, datetime | None]:
    """One page (pinned first, then newest), how many there are, and when the newest was posted."""
    live = Announcement.deleted_at.is_(None)
    total, latest_at = (
        await db.execute(select(func.count(Announcement.id), func.max(Announcement.created_at)).where(live))
    ).one()
    result = await db.execute(
        select(Announcement)
        .where(live)
        .order_by(Announcement.pinned.desc(), Announcement.created_at.desc(), Announcement.id)
        .limit(per_page)
        .offset((page - 1) * per_page)
    )
    return list(result.scalars().all()), total, latest_at


async def seen_through(db: AsyncSession, user: User) -> datetime:
    """Announcements posted after this are new to the member. News from before they joined isn't."""
    seen = await db.scalar(select(AnnouncementRead.seen_through).where(AnnouncementRead.user_id == user.id))
    return seen or user.created_at


async def count_unread(db: AsyncSession, user: User) -> int:
    """How many announcements the member hasn't seen: those after ``seen_through``, in one trip to the database."""
    seen = select(AnnouncementRead.seen_through).where(AnnouncementRead.user_id == user.id).scalar_subquery()
    count = await db.scalar(
        select(func.count(Announcement.id)).where(
            Announcement.deleted_at.is_(None), Announcement.created_at > func.coalesce(seen, user.created_at)
        )
    )
    return count or 0


async def mark_seen(db: AsyncSession, user: User, through: datetime | None) -> None:
    """Mark everything up to ``through`` as read. Never past the newest one, and never backwards."""
    latest_at = await db.scalar(select(func.max(Announcement.created_at)))
    if latest_at is None:
        return
    statement = insert(AnnouncementRead).values(
        user_id=user.id, seen_through=min(through, latest_at) if through else latest_at
    )
    await db.execute(
        statement.on_conflict_do_update(
            index_elements=[AnnouncementRead.user_id],
            set_={"seen_through": func.greatest(AnnouncementRead.seen_through, statement.excluded.seen_through)},
        )
    )


async def create_announcement(db: AsyncSession, actor: User, title: str, body: str, pinned: bool) -> Announcement:
    """Post an announcement. Admins only."""
    _require_admin(actor)
    announcement = Announcement(created_by=actor.id, title=title, body=body, pinned=pinned)
    db.add(announcement)
    await db.flush()
    await db.refresh(announcement)
    return announcement


async def update_announcement(
    db: AsyncSession,
    actor: User,
    announcement_id: UUID,
    title: str | None = None,
    body: str | None = None,
    pinned: bool | None = None,
) -> Announcement:
    """Change an announcement's words or pin. It doesn't become unread again. Admins only."""
    _require_admin(actor)
    announcement = await _get(db, announcement_id)
    title = announcement.title if title is None else title
    body = announcement.body if body is None else body
    if (title, body) != (announcement.title, announcement.body):
        announcement.title, announcement.body = title, body
        announcement.edited_at = datetime.now(UTC)
    if pinned is not None:
        announcement.pinned = pinned
    await db.flush()
    await db.refresh(announcement)
    return announcement


async def delete_announcement(db: AsyncSession, actor: User, announcement_id: UUID) -> None:
    """Take an announcement down for everyone. The row stays as a record. Admins only."""
    _require_admin(actor)
    (await _get(db, announcement_id)).soft_delete()
    await db.flush()
