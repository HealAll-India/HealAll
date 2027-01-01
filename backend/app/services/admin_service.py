"""Admin-only aggregate queries."""

from sqlalchemy import ColumnElement, ScalarSelect, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.case import Case, CaseStatus
from app.models.post import Post, PostStatus
from app.models.report import Report, ReportStatus
from app.models.user import User
from app.schemas.admin import AdminStatsResponse

_OPEN_CASE_STATUSES = {CaseStatus.ACTIVE.value, CaseStatus.CLOSURE_REQUESTED.value, CaseStatus.REOPENED.value}
_PENDING_REPORT_STATUSES = {ReportStatus.PENDING.value, ReportStatus.REVIEWING.value}


async def get_platform_stats(db: AsyncSession) -> AdminStatsResponse:
    """Return platform-wide counts for the admin dashboard. Single round-trip via subqueries."""

    def count(model: type[User | Post | Case | Report], *where: ColumnElement[bool]) -> ScalarSelect[int]:
        return select(func.count(model.id)).where(*where).scalar_subquery()

    members, posts = User.deleted_at.is_(None), Post.deleted_at.is_(None)
    totals = await db.execute(
        select(
            count(User, members).label("total_users"),
            count(User, members, User.verification_level >= 1).label("verified_users"),
            count(User, members, User.is_active.is_(False)).label("suspended_users"),
            count(Post, posts, Post.status == PostStatus.ACTIVE.value).label("active_posts"),
            count(Post, posts, Post.status == PostStatus.SUBMITTED.value).label("pending_verifications"),
            count(Case, Case.status.in_(_OPEN_CASE_STATUSES)).label("open_cases"),
            count(Report, Report.status.in_(_PENDING_REPORT_STATUSES)).label("pending_reports"),
        )
    )
    return AdminStatsResponse(**totals.one()._mapping)
