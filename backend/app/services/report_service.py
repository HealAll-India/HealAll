"""Services for user moderation reports."""

from uuid import UUID

from sqlalchemy import ColumnElement, and_, any_, case, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.core.exceptions import DuplicateException, NotFoundException, ValidationException
from app.models.comment import Comment
from app.models.message import Conversation, Message
from app.models.post import Post, PostStatus
from app.models.report import Report, ReportReason, ReportStatus, ReportTargetType
from app.models.report_triage import ReportTriage, TriageSeverity
from app.models.user import User
from app.services.case_service import ADMIN_ROLES, MODERATION_ROLES, has_any_role


async def _reported_member_id(
    db: AsyncSession, target_type: ReportTargetType, target_id: UUID, reporter_id: UUID
) -> UUID:
    """Who is being reported. Raises unless the target exists and the reporter could have seen it."""
    if target_type == ReportTargetType.POST:
        # Only public posts: GET /v1/posts/{id} 404s for anything else, so the
        # moderators handling the report couldn't open it.
        query = select(Post.author_id).where(
            Post.id == target_id,
            Post.deleted_at.is_(None),
            Post.status.in_((PostStatus.ACTIVE.value, PostStatus.RESOLVED.value)),
        )
    elif target_type == ReportTargetType.COMMENT:
        query = select(Comment.author_id).where(Comment.id == target_id, Comment.deleted_at.is_(None))
    elif target_type == ReportTargetType.MESSAGE:
        # Messages are private: only the two in the chat can have read one.
        query = (
            select(Message.sender_id)
            .join(Conversation, Conversation.id == Message.conversation_id)
            .where(Message.id == target_id, or_(Conversation.user_a == reporter_id, Conversation.user_b == reporter_id))
        )
    elif target_type == ReportTargetType.USER:
        query = select(User.id).where(User.id == target_id, User.deleted_at.is_(None))
    else:
        raise ValidationException("Unsupported report target type")

    member_id = await db.scalar(query)
    if member_id is None:
        raise NotFoundException(f"{target_type.value} target not found")
    return member_id


async def create_report(
    db: AsyncSession,
    reporter_id: UUID,
    target_type: ReportTargetType,
    target_id: UUID,
    reason: str,
    description: str | None,
) -> Report:
    """Create report and reject duplicates by same reporter on same target."""
    # Prevent self-reporting, also of something they wrote
    if await _reported_member_id(db, target_type, target_id, reporter_id) == reporter_id:
        raise ValidationException("You cannot report yourself")

    existing_result = await db.execute(
        select(Report.id).where(
            Report.reporter_id == reporter_id,
            Report.target_type == target_type.value,
            Report.target_id == target_id,
        )
    )
    if existing_result.scalar_one_or_none() is not None:
        raise DuplicateException("You have already reported this target")

    report = Report(
        reporter_id=reporter_id,
        target_type=target_type.value,
        target_id=target_id,
        reason=reason,
        description=description,
        status=ReportStatus.PENDING.value,
    )
    db.add(report)
    await db.flush()
    await db.refresh(report)
    return report


async def get_report_by_id(db: AsyncSession, report_id: UUID) -> Report:
    """Get report by id."""
    result = await db.execute(select(Report).where(Report.id == report_id))
    report = result.scalar_one_or_none()
    if not report:
        raise NotFoundException("Report not found")
    return report


def _about_the_team_or(moderator: User) -> ColumnElement[bool]:
    """SQL condition: the report is about ``moderator`` or someone on the team, or something they wrote."""
    members = select(User.id).where(
        or_(User.id == moderator.id, *(role == any_(User.roles) for role in MODERATION_ROLES))
    )
    targets = {
        ReportTargetType.USER: members,
        ReportTargetType.POST: select(Post.id).where(Post.author_id.in_(members)),
        ReportTargetType.COMMENT: select(Comment.id).where(Comment.author_id.in_(members)),
        ReportTargetType.MESSAGE: select(Message.id).where(Message.sender_id.in_(members)),
    }
    return or_(*(and_(Report.target_type == kind.value, Report.target_id.in_(ids)) for kind, ids in targets.items()))


async def list_reports(
    db: AsyncSession,
    viewer: User,
    status: ReportStatus | None = None,
    page: int = 1,
    per_page: int = 20,
    urgent_first: bool = False,
) -> tuple[list[Report], int]:
    """List reports with optional status filter.

    Moderators don't get reports about themselves or the team. They can't act on
    those (see moderation_service), and a report names whoever sent it. Admins
    get every report, so none goes unseen.

    ``urgent_first`` (AI triage enabled) sorts reason=crisis reports, and reports
    whose AI triage came back urgent, ahead of everything else.
    """
    query = select(Report)
    if not has_any_role(viewer, ADMIN_ROLES):
        query = query.where(~_about_the_team_or(viewer))
    if status:
        query = query.where(Report.status == status.value)

    total = (await db.execute(select(func.count()).select_from(query.subquery()))).scalar_one()
    order_by = [Report.created_at.desc()]
    if urgent_first:
        # Only the latest triage per report counts: once an edited post is
        # re-triaged as non-urgent, the older urgent row stops floating it.
        newer = aliased(ReportTriage)
        triaged_urgent = exists().where(
            ReportTriage.report_id == Report.id,
            ReportTriage.suggested_severity == TriageSeverity.URGENT.value,
            ~exists().where(newer.report_id == Report.id, newer.created_at > ReportTriage.created_at),
        )
        urgent = or_(Report.reason == ReportReason.CRISIS.value, triaged_urgent)
        order_by.insert(0, case((urgent, 0), else_=1))
    rows = await db.execute(query.order_by(*order_by).offset((page - 1) * per_page).limit(per_page))
    return list(rows.scalars().all()), total


async def update_report_status(db: AsyncSession, report: Report, status: ReportStatus) -> Report:
    """Update moderation status on report."""
    report.status = status.value
    await db.flush()
    await db.refresh(report)
    return report
