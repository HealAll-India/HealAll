"""Announcement endpoints: members read them, admins manage them."""

from dataclasses import asdict
from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_optional_user, require_any_role
from app.core.after_response import after_response
from app.core.config import get_settings
from app.core.constants import UserRole
from app.core.exceptions import UnauthenticatedException
from app.core.limiter import limiter
from app.db.session import get_db
from app.models.announcement import Announcement
from app.models.user import User
from app.schemas.announcement import (
    AnnouncementListResponse,
    AnnouncementResponse,
    CreateAnnouncementRequest,
    MarkSeenRequest,
    UnreadAnnouncementsResponse,
    UpdateAnnouncementRequest,
)
from app.services import announcement_service, push_service

router = APIRouter(prefix="/announcements", tags=["announcements"])

_require_admin = require_any_role([UserRole.ADMIN, UserRole.HEAD_ADMIN])


def _response(announcement: Announcement, seen_through: datetime | None = None) -> AnnouncementResponse:
    return AnnouncementResponse(
        id=announcement.id,
        title=announcement.title,
        body=announcement.body,
        pinned=announcement.pinned,
        created_at=announcement.created_at,
        edited_at=announcement.edited_at,
        is_new=seen_through is not None and announcement.created_at > seen_through,
    )


@router.get("", response_model=AnnouncementListResponse)
async def list_announcements(
    viewer: Annotated[User | None, Depends(get_optional_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    page: int = Query(1, ge=1, le=10_000),
    per_page: int = Query(20, ge=1, le=50),
) -> AnnouncementListResponse:
    """Announcements, pinned first. For everyone, unless ANNOUNCEMENTS_PUBLIC is off: then only members."""
    if viewer is None and not get_settings().ANNOUNCEMENTS_PUBLIC:
        raise UnauthenticatedException()
    items, total, latest_at = await announcement_service.list_announcements(db, page=page, per_page=per_page)
    seen_through = await announcement_service.seen_through(db, viewer) if viewer else None
    return AnnouncementListResponse(
        items=[_response(item, seen_through) for item in items],
        page=page,
        per_page=per_page,
        total=total,
        has_next=(page * per_page) < total,
        latest_at=latest_at,
    )


@router.get("/unread", response_model=UnreadAnnouncementsResponse)
async def count_unread(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> UnreadAnnouncementsResponse:
    """How many announcements the member hasn't seen, for the badge."""
    return UnreadAnnouncementsResponse(unread=await announcement_service.count_unread(db, current_user))


@router.post("/seen", status_code=status.HTTP_204_NO_CONTENT)
async def mark_seen(
    payload: MarkSeenRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Remember that the member has seen the announcements up to ``through``."""
    await announcement_service.mark_seen(db, current_user, payload.through)
    await db.commit()


@router.post("", response_model=AnnouncementResponse, status_code=status.HTTP_201_CREATED)
@limiter.limit("30/hour")
async def create_announcement(
    request: Request,
    payload: CreateAnnouncementRequest,
    background_tasks: BackgroundTasks,
    current_user: Annotated[User, Depends(_require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AnnouncementResponse:
    """Post an announcement and alert members who turned notifications on. Requires ADMIN or HEAD_ADMIN."""
    announcement = await announcement_service.create_announcement(
        db, current_user, title=payload.title, body=payload.body, pinned=payload.pinned
    )
    await db.commit()
    notice = push_service.new_announcement(announcement.id, announcement.title)
    await after_response(background_tasks, push_service.notify_everyone, **asdict(notice))
    return _response(announcement)


@router.patch("/{announcement_id}", response_model=AnnouncementResponse)
async def update_announcement(
    announcement_id: UUID,
    payload: UpdateAnnouncementRequest,
    current_user: Annotated[User, Depends(_require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AnnouncementResponse:
    """Edit, pin or unpin an announcement. Requires ADMIN or HEAD_ADMIN."""
    announcement = await announcement_service.update_announcement(
        db, current_user, announcement_id, title=payload.title, body=payload.body, pinned=payload.pinned
    )
    await db.commit()
    return _response(announcement)


@router.delete("/{announcement_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_announcement(
    announcement_id: UUID,
    current_user: Annotated[User, Depends(_require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Take an announcement down for everyone. Requires ADMIN or HEAD_ADMIN."""
    await announcement_service.delete_announcement(db, current_user, announcement_id)
    await db.commit()
