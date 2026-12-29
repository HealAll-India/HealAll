"""Schemas for the member list."""

from pydantic import BaseModel, Field


class MemberCard(BaseModel):
    """One member on the list.

    Only what the members page shows. Never add contact details, age, roles,
    activity or anything that says a member asked for help. There is no id
    either: the list is for looking around, not for collecting accounts.
    """

    name: str
    avatar_url: str | None = None
    city: str | None = None  # None when the member hides it
    skills: list[str] = Field(default_factory=list)
    verification_level: int
    member_tag: str | None = None  # The member's own word; nobody checked it
    is_you: bool = False


class MemberListResponse(BaseModel):
    """A page of members. There is no total, on purpose."""

    items: list[MemberCard]
    next_cursor: str | None = None
    # Whether the member asking is on the list themselves.
    you_are_listed: bool
    # Choices for the filters. Only on the first page.
    cities: list[str] | None = None
    skills: list[str] | None = None
