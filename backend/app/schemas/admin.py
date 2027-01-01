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


class MonthlyUsage(BaseModel):
    """One month's totals. ``month`` is its first day."""

    month: date
    new_members: int
    total_members: int
    # None for months before active members were counted.
    active_members: int | None
    requests: int
    offers: int
    comments: int
    messages: int
    resolved: int
    code_emails: int
    code_emails_busiest_day: int


class UsageAnalyticsResponse(BaseModel):
    """Members and usage per month, and the storage they take. Totals only."""

    months: list[MonthlyUsage]
    active_counted_from: date | None
    database_bytes: int
    photo_bytes: int
    visitors_today: int
    visitors_all_time: int
    visitors_counted_from: date | None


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


class MembersListEmailSummary(BaseModel):
    """The email about the member list as it will read, and how many get it. No member details."""

    subject: str
    body: str
    to_send: int
    sent: int
    unsure: int
    left_today: int
    daily_limit: int
    out_of_date: bool


class MembersListEmailResult(BaseModel):
    """How one batch went. ``unclear`` ones may have arrived."""

    sent: int
    refused: int
    unclear: int
    to_send: int
    left_today: int
