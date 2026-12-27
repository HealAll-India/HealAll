"""Schemas for admin-only endpoints."""

from datetime import date, datetime

from pydantic import BaseModel


class AdminStatsResponse(BaseModel):
    total_users: int
    verified_users: int
    suspended_users: int
    active_posts: int
    open_cases: int
    pending_verifications: int
    pending_reports: int


class Under18SummaryResponse(BaseModel):
    """Accounts made at 13 to 17. Counts only, no member details."""

    total: int
    not_warned: int
    waiting: int
    due: int
    staff: int
    next_close_on: date | None


class Under18WarnResponse(BaseModel):
    sent: int
    failed: int
    close_on: date | None


class Under18CloseResponse(BaseModel):
    closed: int


class SignupModeRequest(BaseModel):
    invite_required: bool


class SignupModeResponse(BaseModel):
    """How sign-up works now, and how busy open sign-up is."""

    invite_required: bool
    changed_at: datetime | None
    changed_by: str | None
    joined_last_24h: int
    daily_limit: int
    bot_check_on: bool
