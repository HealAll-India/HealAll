"""Services for moderation actions and enforcement."""

from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.constants import UserRole
from app.core.exceptions import ForbiddenException, InvalidStateException, NotFoundException
from app.models.comment import Comment
from app.models.message import Message
from app.models.post import Post
from app.models.report import (
    ModerationAction,
    ModerationActionType,
    Report,
    ReportStatus,
    ReportTargetType,
)
from app.models.user import User
from app.services import account_status
from app.services.case_service import ADMIN_ROLES, MODERATION_ROLES, has_any_role


async def _get_user_or_404(db: AsyncSession, user_id: UUID) -> User:
    result = await db.execute(select(User).where(User.id == user_id, User.deleted_at.is_(None)))
    user = result.scalar_one_or_none()
    if not user:
        raise NotFoundException("User not found")
    return user


async def _resolve_target_user_from_report(db: AsyncSession, report: Report) -> UUID:
    if report.target_type == ReportTargetType.USER.value:
        return report.target_id

    if report.target_type == ReportTargetType.POST.value:
        post = (await db.execute(select(Post).where(Post.id == report.target_id))).scalar_one_or_none()
        if not post:
            raise NotFoundException("Reported post not found")
        return post.author_id

    if report.target_type == ReportTargetType.COMMENT.value:
        comment = (await db.execute(select(Comment).where(Comment.id == report.target_id))).scalar_one_or_none()
        if not comment:
            raise NotFoundException("Reported comment not found")
        return comment.author_id

    if report.target_type == ReportTargetType.MESSAGE.value:
        message = (await db.execute(select(Message).where(Message.id == report.target_id))).scalar_one_or_none()
        if not message:
            raise NotFoundException("Reported message not found")
        return message.sender_id

    raise InvalidStateException("Unsupported report target type")


# These take something away from the member. A warning or closing a report doesn't.
_PENALTIES = {ModerationActionType.RESTRICT, ModerationActionType.SUSPEND, ModerationActionType.BAN}


def _ensure_may_act_on(actor: User, member: User, action: ModerationActionType) -> None:
    """Nobody acts on themselves, only admins act on the team, and only a head admin locks out a head admin."""
    if actor.id == member.id:
        raise ForbiddenException("Moderator cannot act on themselves")
    if has_any_role(member, MODERATION_ROLES) and not has_any_role(actor, ADMIN_ROLES):
        raise ForbiddenException("Insufficient privileges to act on this user")
    head_admin = {UserRole.HEAD_ADMIN.value}
    if action in _PENALTIES and has_any_role(member, head_admin) and not has_any_role(actor, head_admin):
        raise ForbiddenException("Only a head admin can restrict, suspend or ban a head admin")


async def _reported_member(db: AsyncSession, report: Report) -> User | None:
    """Who the report is about, or None once what was reported is gone with its author's account."""
    try:
        member_id = await _resolve_target_user_from_report(db, report)
    except NotFoundException:
        return None
    return await db.get(User, member_id)


async def apply_moderation_action(
    db: AsyncSession,
    acted_by: UUID,
    action: ModerationActionType,
    reason: str,
    duration_hours: int | None = None,
    report: Report | None = None,
    target_user_id: UUID | None = None,
) -> tuple[ModerationAction, User]:
    """Apply moderation action and update relevant report status."""
    if report is None and target_user_id is None:
        raise InvalidStateException("Either report or target_user_id is required")

    # Fetch the acting moderator to check privilege level
    actor = await _get_user_or_404(db, acted_by)

    if report is not None:
        if target_user_id is None:
            target_user_id = await _resolve_target_user_from_report(db, report)
        elif reported := await _reported_member(db, report):
            # Naming someone else still closes the report, so who it is about counts as well.
            _ensure_may_act_on(actor, reported, action)

    if target_user_id is None:
        raise InvalidStateException("Target user could not be resolved")

    target_user = await _get_user_or_404(db, target_user_id)
    _ensure_may_act_on(actor, target_user, action)

    expires_at = None

    # A ban is permanent. A later suspension or restriction would give it an end
    # time, and the account would then come back by itself.
    if action in (ModerationActionType.SUSPEND, ModerationActionType.RESTRICT) and account_status.is_banned(
        target_user
    ):
        raise InvalidStateException(
            "This member is banned. A suspension or restriction would lift the ban, so it wasn't applied."
        )
    # A restriction on a suspended member would change when the suspension ends.
    if action == ModerationActionType.RESTRICT and not target_user.is_active:
        raise InvalidStateException(
            "This member is suspended. Restrict them after the suspension ends, or suspend them again for longer."
        )

    if action == ModerationActionType.WARN:
        pass
    elif action == ModerationActionType.RESTRICT:
        applied_hours = duration_hours or 24
        expires_at = datetime.now(UTC) + timedelta(hours=applied_hours)
        target_user.suspended_until = expires_at
    elif action == ModerationActionType.SUSPEND:
        applied_hours = duration_hours or 24
        expires_at = datetime.now(UTC) + timedelta(hours=applied_hours)
        target_user.is_active = False
        target_user.suspended_until = expires_at
    elif action == ModerationActionType.BAN:
        target_user.is_active = False
        target_user.suspended_until = None
    elif action == ModerationActionType.DISMISS:
        pass
    else:
        raise InvalidStateException("Unsupported moderation action")

    moderation_action = ModerationAction(
        report_id=report.id if report else None,
        target_user_id=target_user.id,
        acted_by=acted_by,
        action=action.value,
        reason=reason,
        duration_hours=duration_hours,
        expires_at=expires_at,
    )
    db.add(moderation_action)

    if report:
        if action == ModerationActionType.DISMISS:
            report.status = ReportStatus.DISMISSED.value
        else:
            report.status = ReportStatus.RESOLVED.value

    await db.flush()
    await db.refresh(target_user)
    await db.refresh(moderation_action)
    return moderation_action, target_user


async def list_moderation_actions(
    db: AsyncSession,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[ModerationAction], int]:
    """List moderation actions newest first."""
    query = select(ModerationAction)

    total = (await db.execute(select(func.count()).select_from(query.subquery()))).scalar_one()
    rows = await db.execute(
        query.order_by(ModerationAction.created_at.desc()).offset((page - 1) * per_page).limit(per_page)
    )
    return list(rows.scalars().all()), total


async def get_report_for_action(db: AsyncSession, report_id: UUID) -> Report:
    """Fetch report for moderation action."""
    result = await db.execute(select(Report).where(Report.id == report_id))
    report = result.scalar_one_or_none()
    if not report:
        raise NotFoundException("Report not found")
    return report
