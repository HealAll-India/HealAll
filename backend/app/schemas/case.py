"""Case lifecycle schemas."""

from datetime import datetime
from enum import Enum
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


class CaseResolutionType(str, Enum):
    """Supported closure reason types."""

    RESOLVED = "resolved"
    STALE = "stale"
    INVALID = "invalid"
    WITHDRAWN = "withdrawn"


class CasePostInfo(BaseModel):
    """Post metadata attached to a case response."""

    id: UUID
    title: str
    category: str
    urgency: str
    city: str
    author_id: UUID


class CaseOwnerInfo(BaseModel):
    """Owner details for a case."""

    id: UUID
    name: str
    verification_level: int


class CaseClosureRequestInfo(BaseModel):
    """What was written when asking to close a case."""

    remarks: str
    resolution_type: str


class CaseResponse(BaseModel):
    """Case details."""

    id: UUID
    post: CasePostInfo
    owner: CaseOwnerInfo | None
    status: str
    helper_count: int
    # Whether the member asking is an active helper on this case.
    viewer_is_helper: bool
    # Whether they offered to help and are waiting for the author's answer.
    viewer_has_offered: bool = False
    # In a single case only: they are helping, but the exact address waits until their ID is verified.
    viewer_needs_id: bool = False
    # After a no: when they can ask again.
    ask_again_at: datetime | None = None
    # For the author only (0 for everyone else): how many people are waiting for theirs.
    waiting_count: int = 0
    closure_requested_by: UUID | None = None
    closure_requested_at: datetime | None = None
    # In a single case only, for verifiers, admins and whoever asked, while it waits. None for them
    # too once the account of whoever asked is gone.
    closure_request: CaseClosureRequestInfo | None = None
    closed_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class CaseListResponse(BaseModel):
    """Paginated case listing."""

    items: list[CaseResponse]
    page: int
    per_page: int
    total: int
    has_next: bool


class UpdateCaseRequest(BaseModel):
    """Update case metadata."""

    owner_id: UUID | None = None
    # The coordinator the client showed, null for none. If that has changed by now, nothing else does.
    seen_owner_id: UUID | None = None


class CaseHelperResponse(BaseModel):
    """Helper membership response."""

    id: UUID
    case_id: UUID
    user_id: UUID
    status: str
    offered_at: datetime
    withdrawn_at: datetime | None = None


class CaseMember(BaseModel):
    """What the author sees of someone who offered to help."""

    id: UUID
    name: str
    verification_level: int
    # Whether their ID was checked. None while ID checks are off.
    id_verified: bool | None = None


class CaseHelperDetail(BaseModel):
    """Someone who wants to help ("pending") or is helping ("active")."""

    member: CaseMember
    status: Literal["pending", "active"]
    offered_at: datetime
    # Whether they see the exact address right now.
    sees_address: bool


class AddCaseNoteRequest(BaseModel):
    """Payload for adding a case note."""

    body: str = Field(..., min_length=2, max_length=4000)
    support_type: str | None = Field(None, max_length=50)
    hours_contributed: float | None = Field(None, ge=0, le=1000)
    attachment_s3_key: str | None = Field(None, max_length=500)


class CaseNoteAuthor(BaseModel):
    """Case note author info."""

    id: UUID
    name: str
    verification_level: int


class CaseNoteResponse(BaseModel):
    """Case note response."""

    id: UUID
    case_id: UUID
    author: CaseNoteAuthor
    body: str
    support_type: str | None = None
    hours_contributed: float | None = None
    attachment_s3_key: str | None = None
    created_at: datetime


class CloseCaseRequest(BaseModel):
    """Payload for closing/requesting closure of a case."""

    closure_remarks: str = Field(..., min_length=5, max_length=4000)
    resolution_type: CaseResolutionType
    impact_story: str | None = Field(None, max_length=5000)
    impact_consent: bool = False
    closure_requested_at: datetime | None = Field(
        None,
        description="Staff: the time of the request to close you saw, or null if you saw none. "
        "409 if that isn't what is waiting now. Leave it out to skip the check.",
    )


class ReopenCaseRequest(BaseModel):
    """Optional payload for reopening a case."""

    closure_requested_at: datetime | None = Field(
        None,
        description="The time of the request to close you saw, or null if you saw none. "
        "409 if that isn't what is waiting now. Leave it out to skip the check.",
    )


class CaseClosureResponse(BaseModel):
    """Case closure record response."""

    id: UUID
    case_id: UUID
    closed_by: UUID
    confirmed_by: UUID | None = None
    resolution_type: str
    remarks: str
    impact_story: str | None = None
    impact_consent: bool
    created_at: datetime
