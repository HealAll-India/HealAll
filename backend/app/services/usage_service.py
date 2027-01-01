"""Monthly members and usage for the admin analytics page.

Everything comes from HealAll's own tables: no cookies, no third-party
analytics, and only totals leave this module. Months are calendar months in
India, except emails, which follow UTC days because the email plan's limits do.
"""

import logging
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, timezone

from sqlalchemy import ColumnElement, Date, Select, cast, func, literal, literal_column, or_, select, union_all, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from app.core.constants import UserRole
from app.core.exceptions import ForbiddenException
from app.models.case import Case, CaseHelper, CaseStatus
from app.models.comment import Comment
from app.models.message import DMConsentRequest, Message
from app.models.post import Post, PostMedia, PostStatus
from app.models.usage import DailyCodeEmails, DailyVisitors, MonthlyActiveMembers
from app.models.user import User
from app.schemas.admin import MonthlyUsage, UsageAnalyticsResponse

logger = logging.getLogger(__name__)

# India has one time zone and no daylight saving, so no time zone files are needed.
IST = timezone(timedelta(hours=5, minutes=30))
_ADMIN_ROLES = {UserRole.ADMIN.value, UserRole.HEAD_ADMIN.value}


def india_day(now: datetime | None = None) -> date:
    """Today's date in India."""
    return (now or datetime.now(UTC)).astimezone(IST).date()


def india_month(now: datetime | None = None) -> date:
    """The first day of the current month in India."""
    return india_day(now).replace(day=1)


def _add_months(month: date, count: int) -> date:
    index = month.year * 12 + month.month - 1 + count
    return date(index // 12, index % 12 + 1, 1)


async def record_active(db: AsyncSession, user: User) -> bool:
    """Count the member in this month's total, once. Returns whether it did.

    Called when a session starts or renews, which any use of HealAll needs
    within 15 minutes. Best effort: signing in must work even if this fails.
    The caller commits.
    """
    month = india_month()
    if user.last_active_month is not None and user.last_active_month >= month:
        return False
    try:
        async with db.begin_nested():
            # The WHERE is checked again under the row lock, so two renewals at
            # once count the member once. updated_at is kept: this isn't an edit.
            claimed = await db.execute(
                update(User)
                .where(User.id == user.id, or_(User.last_active_month.is_(None), User.last_active_month < month))
                .values(last_active_month=month, updated_at=User.updated_at)
                .returning(User.id)
                .execution_options(synchronize_session=False)
            )
            if claimed.scalar_one_or_none() is None:
                return False
            await db.execute(
                insert(MonthlyActiveMembers)
                .values(month=month, members=1)
                .on_conflict_do_update(
                    index_elements=[MonthlyActiveMembers.month],
                    set_={"members": MonthlyActiveMembers.members + 1},
                )
            )
    except SQLAlchemyError:
        logger.warning("usage: could not count an active member", exc_info=True)
        return False
    return True


async def record_code_email(db: AsyncSession, phone_or_email: str) -> None:
    """Add one to today's code emails; a text message isn't one. Keeps no address.

    Best effort, like record_active. The caller commits.
    """
    if "@" not in phone_or_email:
        return
    try:
        async with db.begin_nested():
            await db.execute(
                insert(DailyCodeEmails)
                .values(day=datetime.now(UTC).date(), sent=1)
                .on_conflict_do_update(index_elements=[DailyCodeEmails.day], set_={"sent": DailyCodeEmails.sent + 1})
            )
    except SQLAlchemyError:
        logger.warning("usage: could not count a code email", exc_info=True)


@dataclass(frozen=True)
class VisitorTotals:
    day: date
    today: int
    all_time: int
    counted_from: date | None


async def record_visit(db: AsyncSession, first_ever: bool) -> None:
    """Add one to today's visitors, and to the new ones if this browser was never counted.

    The browser says which; it sends nothing else. The caller commits.
    """
    new = int(first_ever)
    await db.execute(
        insert(DailyVisitors)
        .values(day=india_day(), visitors=1, new_visitors=new)
        .on_conflict_do_update(
            index_elements=[DailyVisitors.day],
            set_={"visitors": DailyVisitors.visitors + 1, "new_visitors": DailyVisitors.new_visitors + new},
        )
    )


async def visitor_totals(db: AsyncSession) -> VisitorTotals:
    """Different visitors today and since counting began."""
    day = india_day()
    today, all_time, counted_from = (
        await db.execute(
            select(
                func.coalesce(func.sum(DailyVisitors.visitors).filter(DailyVisitors.day == day), 0),
                func.coalesce(func.sum(DailyVisitors.new_visitors), 0),
                func.min(DailyVisitors.day),
            )
        )
    ).one()
    return VisitorTotals(day=day, today=int(today), all_time=int(all_time), counted_from=counted_from)


# Written into the SQL rather than bound: Postgres treats two bound copies of
# one expression as different, and refuses the GROUP BY.
_MONTH = literal_column("'month'")
_INDIA = literal_column("'Asia/Kolkata'")


def _month_of(column: InstrumentedAttribute) -> ColumnElement[date]:
    return cast(func.date_trunc(_MONTH, func.timezone(_INDIA, column)), Date)


def _per_month(name: str, column: InstrumentedAttribute, *where: ColumnElement[bool]) -> Select:
    month = _month_of(column)
    return (
        select(literal(name).label("name"), month.label("month"), func.count().label("total"))
        .where(*where)
        .group_by(month)
    )


async def get_usage(db: AsyncSession, current_user: User, months: int) -> UsageAnalyticsResponse:
    """Members and usage for up to ``months`` months, oldest first, ending with this one.

    Starts no earlier than the month the first member joined.
    """
    if not _ADMIN_ROLES.intersection(current_user.roles):
        raise ForbiddenException("Only admins can see usage")

    this_month = india_month()
    member = User.deleted_at.is_(None)
    rows = (
        await db.execute(
            union_all(
                _per_month("new_members", User.created_at, member),
                _per_month("requests", Post.created_at, Post.status != PostStatus.DRAFT.value),
                # Two ways to offer help: a chat about a request, or asking to join its case.
                _per_month("offers", DMConsentRequest.created_at, DMConsentRequest.post_id.is_not(None)),
                _per_month("offers", CaseHelper.offered_at),
                _per_month("comments", Comment.created_at),
                _per_month("messages", Message.created_at),
                _per_month("resolved", Case.closed_at, Case.status == CaseStatus.CLOSED.value),
                select(literal("active_members"), MonthlyActiveMembers.month, MonthlyActiveMembers.members),
            )
        )
    ).all()
    totals: dict[str, dict[date, int]] = {}
    for name, month, total in rows:
        by_month = totals.setdefault(name, {})
        by_month[month] = by_month.get(month, 0) + total

    email_month = cast(func.date_trunc(_MONTH, DailyCodeEmails.day), Date)
    email_rows = await db.execute(
        select(email_month, func.sum(DailyCodeEmails.sent), func.max(DailyCodeEmails.sent)).group_by(email_month)
    )
    code_emails = {month: (int(sent), int(busiest)) for month, sent, busiest in email_rows}

    database_bytes, photo_bytes = (
        await db.execute(
            select(
                func.pg_database_size(func.current_database()),
                select(func.coalesce(func.sum(PostMedia.size_bytes), 0)).scalar_subquery(),
            )
        )
    ).one()

    visitors = await visitor_totals(db)

    joined = totals.get("new_members", {})
    first = max(_add_months(this_month, 1 - months), min(joined, default=this_month))
    counted_from = min(totals.get("active_members", {}), default=None)

    def total(name: str, month: date) -> int:
        return totals.get(name, {}).get(month, 0)

    members = sum(count for month, count in joined.items() if month < first)
    usage: list[MonthlyUsage] = []
    month = first
    while month <= this_month:
        members += total("new_members", month)
        sent, busiest = code_emails.get(month, (0, 0))
        usage.append(
            MonthlyUsage(
                month=month,
                new_members=total("new_members", month),
                total_members=members,
                active_members=total("active_members", month) if counted_from and month >= counted_from else None,
                requests=total("requests", month),
                offers=total("offers", month),
                comments=total("comments", month),
                messages=total("messages", month),
                resolved=total("resolved", month),
                code_emails=sent,
                code_emails_busiest_day=busiest,
            )
        )
        month = _add_months(month, 1)

    return UsageAnalyticsResponse(
        months=usage,
        active_counted_from=counted_from,
        database_bytes=database_bytes,
        photo_bytes=photo_bytes,
        visitors_today=visitors.today,
        visitors_all_time=visitors.all_time,
        visitors_counted_from=visitors.counted_from,
    )
