"""Pydantic schemas for unauthenticated landing-page reads.

The shape is deliberately narrower than the authenticated payloads in
``schemas/post.py`` / ``schemas/comment.py`` — anonymous visitors must
never see private fields (address, pincode, lat/lng, contact_prefs,
phone, email). The router builds these models field-by-field from the
ORM so adding a new column on ``Post`` does not auto-leak into a public
response.
"""

from __future__ import annotations

from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel


class PublicAuthorInfo(BaseModel):
    """Never says who asked: the id is zero and the name is a placeholder. Only the verification level is real."""

    id: UUID
    name: str
    verification_level: int


class PublicPostDetail(BaseModel):
    """An open request, as someone with its link sees it before signing in."""

    id: UUID
    title: str
    description: str
    category: str
    urgency: str
    city: str
    status: str
    helper_count: int
    author: PublicAuthorInfo
    created_at: datetime


class PublicSignupMode(BaseModel):
    """Whether the sign-up form must ask for an invite code."""

    invite_required: bool
    # Cloudflare Turnstile site key; None when no bot check is needed.
    bot_check_site_key: str | None = None


class LandingStatsResponse(BaseModel):
    helped: int
    verified_members: int
    active_cases: int
    cities: int
    # Different visitors on visitors_day (India time) and since visitors_since.
    visitors_day: date
    visitors_today: int
    visitors_all_time: int
    visitors_since: date | None
    generated_at: datetime
