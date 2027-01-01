"""User profile schemas."""

from typing import Annotated
from uuid import UUID

from pydantic import AfterValidator, BaseModel, Field, StringConstraints

from app.core.constants import AgeRange, MemberTag, reject_under_18
from app.schemas.common import NotNull


class UserProfileUpdate(BaseModel):
    """Update user profile."""

    name: Annotated[str | None, Field(min_length=2, max_length=120), NotNull] = None
    city: Annotated[str | None, Field(min_length=2, max_length=100), NotNull] = None
    age_range: Annotated[AgeRange | None, AfterValidator(reject_under_18), NotNull] = None
    bio: str | None = Field(None, max_length=1000)
    avatar_url: str | None = Field(None, max_length=500)
    member_tag: MemberTag | None = None  # null takes the tag off


class AddSkillRequest(BaseModel):
    """Add skill to user profile."""

    skill: str = Field(..., min_length=2, max_length=100)


class SkillResponse(BaseModel):
    """Skill response."""

    id: UUID
    skill: str


class PrivacySettings(BaseModel):
    """User privacy settings."""

    show_email: bool = False
    show_phone: bool = False
    show_full_city: bool = True  # If false, only show state/region
    show_in_members: bool  # Whether the member list shows them


class UpdatePrivacyRequest(BaseModel):
    """Update privacy settings."""

    show_email: Annotated[bool | None, NotNull] = None
    show_phone: Annotated[bool | None, NotNull] = None
    show_full_city: Annotated[bool | None, NotNull] = None
    show_in_members: bool | None = None  # null is "never chose"


class PublicUserProfile(BaseModel):
    """Public user profile (respects privacy settings)."""

    id: UUID
    name: str
    city: str | None = None  # May be hidden
    age_range: str
    bio: str | None = None
    avatar_url: str | None = None
    roles: list[str]
    verification_level: int
    skills: list[str] = Field(default_factory=list)
    email: str | None = None  # Only if show_email=True
    phone: str | None = None  # Only if show_phone=True


class MyUserProfile(BaseModel):
    """Own user profile (full access)."""

    id: UUID
    name: str
    email: str
    phone: str
    city: str
    age_range: str
    bio: str | None = None
    avatar_url: str | None = None
    roles: list[str]
    verification_level: int
    phone_verified: bool
    email_verified: bool
    is_active: bool
    # They joined without an invite code, and can only look around and ask for help.
    needs_invite: bool = False
    member_tag: str | None = None
    # Whether a WhatsApp signs in to this account, and its number if we were given one.
    whatsapp_linked: bool = False
    whatsapp_phone: str | None = None
    skills: list[str] = Field(default_factory=list)
    privacy_settings: PrivacySettings


class AddInviteRequest(BaseModel):
    """An invite code for an account made without one."""

    invite_code: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=20)]


class BlockUserRequest(BaseModel):
    """Block a user."""

    pass  # User ID comes from path parameter


class BlockedUserResponse(BaseModel):
    """Blocked user info."""

    id: UUID
    blocked_user_id: UUID
    blocked_at: str
