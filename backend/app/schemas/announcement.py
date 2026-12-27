"""Announcement schemas."""

from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, Field, StringConstraints, model_validator

from app.models.announcement import TITLE_MAX_LENGTH

Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=TITLE_MAX_LENGTH)]
Body = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]


class CreateAnnouncementRequest(BaseModel):
    """Post an announcement."""

    title: Title
    body: Body
    pinned: bool = False


class UpdateAnnouncementRequest(BaseModel):
    """Change some of an announcement; fields left out stay as they are."""

    title: Title | None = None
    body: Body | None = None
    pinned: bool | None = None

    @model_validator(mode="after")
    def something_to_change(self) -> "UpdateAnnouncementRequest":
        if self.title is None and self.body is None and self.pinned is None:
            raise ValueError("Nothing to change")
        return self


class AnnouncementResponse(BaseModel):
    """An announcement as readers see it. Who wrote it stays with the team."""

    id: UUID
    title: str
    body: str
    pinned: bool
    created_at: datetime
    edited_at: datetime | None = None
    is_new: bool = False


class AnnouncementListResponse(BaseModel):
    """One page of announcements: pinned first, then newest first."""

    items: list[AnnouncementResponse]
    page: int
    per_page: int
    total: int
    has_next: bool
    # Send back to /announcements/seen, so one posted meanwhile stays unread.
    latest_at: datetime | None = None


class UnreadAnnouncementsResponse(BaseModel):
    """How many announcements the member hasn't seen yet."""

    unread: int


class MarkSeenRequest(BaseModel):
    """Mark announcements up to ``through`` as read; left out, all of them."""

    through: AwareDatetime | None = Field(None, description="`latest_at` from the list")
