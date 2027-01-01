"""Helping on a case: asking to, being accepted by the author, and leaving.

Accept first: an offer starts out PENDING and opens nothing. Only the post's
author can accept it, because accepting shares their exact address (once the
helper's ID is verified, while ID checks are on) and the case's notes. No role stands in for them, not even staff.
"""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import (
    DuplicateException,
    ForbiddenException,
    InvalidStateException,
    NotFoundException,
    RateLimitException,
)
from app.models.case import Case, CaseHelper, CaseHelperStatus, CaseStatus
from app.models.post import Post
from app.models.privacy import UserBlock
from app.models.user import User
from app.services import identity_service, signup_service, user_service
from app.services.case_service import (
    VERIFIER_ROLES,
    get_case_and_post,
    has_any_role,
    is_on_case,
    who_can_see_exact_location,
)

# After a no, how long until the same person can ask again. Same as for messages.
DECLINE_COOLDOWN_DAYS = 7
JOINABLE_STATUSES = {CaseStatus.ACTIVE.value, CaseStatus.REOPENED.value}


@dataclass(frozen=True)
class ViewerOnCase:
    """What a case list or page says about the viewer's own place on a case."""

    # Their own offer's status, whatever it is. None when they never offered.
    helper_status: str | None = None
    # After a no: when they can ask again.
    ask_again_at: datetime | None = None
    # For the author only: how many people are waiting for their answer.
    waiting: int = 0


def _no_block_with(author_id):
    """SQL condition: neither the helper nor ``author_id`` has blocked the other."""
    return ~exists().where(
        or_(
            and_(UserBlock.blocker_id == author_id, UserBlock.blocked_id == CaseHelper.user_id),
            and_(UserBlock.blocked_id == author_id, UserBlock.blocker_id == CaseHelper.user_id),
        )
    )


async def viewer_on_cases(db: AsyncSession, cases: list[tuple[Case, Post]], viewer: User) -> dict[UUID, ViewerOnCase]:
    """The viewer's own place on each of ``cases``."""
    if not cases:
        return {}

    own = await db.execute(
        select(CaseHelper).where(
            CaseHelper.case_id.in_([case.id for case, _post in cases]),
            CaseHelper.user_id == viewer.id,
        )
    )
    offers = {helper.case_id: helper for helper in own.scalars()}

    waiting: dict[UUID, int] = {}
    asked_for = [case.id for case, post in cases if post.author_id == viewer.id and case.status in JOINABLE_STATUSES]
    if asked_for:
        counts = await db.execute(
            select(CaseHelper.case_id, func.count(CaseHelper.id))
            .join(User, User.id == CaseHelper.user_id)
            .where(
                CaseHelper.case_id.in_(asked_for),
                CaseHelper.status == CaseHelperStatus.PENDING.value,
                User.deleted_at.is_(None),
                User.is_active.is_(True),
                _no_block_with(viewer.id),
            )
            .group_by(CaseHelper.case_id)
        )
        waiting = dict(counts.tuples().all())

    return {
        case.id: ViewerOnCase(
            helper_status=offer.status if (offer := offers.get(case.id)) else None,
            ask_again_at=can_ask_again_at(offer) if offer else None,
            waiting=waiting.get(case.id, 0),
        )
        for case, _post in cases
    }


async def post_case(db: AsyncSession, post_id: UUID, viewer: User) -> tuple[Case, CaseHelper | None] | None:
    """The post's case and the viewer's own row on it, if there is a case."""
    result = await db.execute(
        select(Case, CaseHelper)
        .outerjoin(CaseHelper, (CaseHelper.case_id == Case.id) & (CaseHelper.user_id == viewer.id))
        .where(Case.post_id == post_id)
    )
    row = result.one_or_none()
    return None if row is None else (row[0], row[1])


def can_ask_again_at(helper: CaseHelper) -> datetime | None:
    """When someone who got a no can ask again, or None if they needn't wait."""
    if helper.status != CaseHelperStatus.DECLINED.value or helper.withdrawn_at is None:
        return None
    ends = helper.withdrawn_at + timedelta(days=DECLINE_COOLDOWN_DAYS)
    return ends if ends > datetime.now(UTC) else None


async def _get_helper(db: AsyncSession, case_id: UUID, user_id: UUID) -> CaseHelper | None:
    """Someone's row on a case, locked so that two answers can't cross."""
    result = await db.execute(
        select(CaseHelper)
        .where(CaseHelper.case_id == case_id, CaseHelper.user_id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def offer_help_on_case(db: AsyncSession, case_id: UUID, current_user: User) -> CaseHelper:
    """Ask to help on an open case. The post's author decides."""
    await user_service.keep_account(db, current_user.id)
    case, post = await get_case_and_post(db, case_id, lock=True)

    if post.author_id == current_user.id:
        raise ForbiddenException("You can't join your own request as a helper")
    signup_service.ensure_invited(current_user)
    if case.status not in JOINABLE_STATUSES:
        raise InvalidStateException("Cannot join a case that is closed or pending closure")
    if await user_service.is_user_blocked(db, post.author_id, current_user.id):
        raise ForbiddenException("You can't offer help on this case")

    helper = await _get_helper(db, case_id, current_user.id)
    if helper is None:
        helper = CaseHelper(case_id=case_id, user_id=current_user.id, status=CaseHelperStatus.PENDING.value)
        db.add(helper)
    else:
        if helper.status in {CaseHelperStatus.ACTIVE.value, CaseHelperStatus.PENDING.value}:
            raise DuplicateException("You have already offered help on this case")
        if can_ask_again_at(helper):
            raise RateLimitException(
                f"You can ask again {DECLINE_COOLDOWN_DAYS} days after a no, or after being taken off the case."
            )
        # Every new offer needs a new yes, even from someone accepted before.
        helper.status = CaseHelperStatus.PENDING.value
        helper.withdrawn_at = None
        helper.offered_at = datetime.now(UTC)

    await db.flush()
    await db.refresh(helper)
    return helper


async def list_helpers(db: AsyncSession, case_id: UUID, current_user: User) -> list[tuple[CaseHelper, User, bool]]:
    """Who wants to help and who is helping, for the post's author, and whether each sees the exact address. Oldest first."""
    case, post = await get_case_and_post(db, case_id)
    if post.author_id != current_user.id:
        raise ForbiddenException("Only the person who asked for help can see this")

    active = CaseHelper.status == CaseHelperStatus.ACTIVE.value
    # Leaves out offers that couldn't be accepted now.
    waiting = and_(
        CaseHelper.status == CaseHelperStatus.PENDING.value, User.is_active.is_(True), _no_block_with(current_user.id)
    )
    rows = await db.execute(
        select(CaseHelper, User)
        .join(User, User.id == CaseHelper.user_id)
        .where(
            CaseHelper.case_id == case_id,
            User.deleted_at.is_(None),
            or_(active, waiting) if case.status in JOINABLE_STATUSES else active,
        )
        .order_by(CaseHelper.offered_at, CaseHelper.id)
    )
    found = rows.all()
    seeing = await who_can_see_exact_location(db, post, [user for _, user in found])
    return [(helper, user, user.id in seeing) for helper, user in found]


def _say_no(case: Case, post: Post, helper: CaseHelper, actor: User) -> None:
    """Turn down an offer, or take a helper off the case."""
    helper.status = CaseHelperStatus.DECLINED.value
    helper.withdrawn_at = datetime.now(UTC)
    # The coordinator sees the address too, so the author's no has to end both.
    if actor.id == post.author_id and case.owner_id == helper.user_id:
        case.owner_id = None


async def answer_offer(
    db: AsyncSession, case_id: UUID, helper_user_id: UUID, current_user: User, *, accept: bool
) -> CaseHelper:
    """The post's author accepts or declines someone's offer to help."""
    # Locked, so the case can't close, or get another coordinator, halfway through.
    case, post = await get_case_and_post(db, case_id, lock=True)
    if post.author_id != current_user.id:
        raise ForbiddenException("Only the person who asked for help can answer this offer")

    helper = await _get_helper(db, case_id, helper_user_id)
    if helper is None:
        raise NotFoundException("Offer not found")
    if helper.status != CaseHelperStatus.PENDING.value:
        raise InvalidStateException("This offer isn't waiting for an answer any more")

    if accept:
        if case.status not in JOINABLE_STATUSES:
            raise InvalidStateException("Cannot add helpers to a case that is closed or pending closure")
        if await user_service.is_user_blocked(db, current_user.id, helper_user_id):
            raise ForbiddenException("Cannot accept this offer due to a block relationship")
        member = await db.get(User, helper_user_id)
        if member is None or member.deleted_at is not None or not member.is_active:
            raise InvalidStateException("This member can't join right now")
        helper.status = CaseHelperStatus.ACTIVE.value
        helper.needs_id = identity_service.is_enabled()
        # The list of cases shows the latest activity first.
        case.updated_at = datetime.now(UTC)
    else:
        _say_no(case, post, helper, current_user)

    await db.flush()
    await db.refresh(helper)
    return helper


async def withdraw_help_from_case(
    db: AsyncSession, case_id: UUID, helper_user_id: UUID, current_user: User
) -> CaseHelper:
    """Take back an offer or stop helping, or take someone else off the case.

    Only the author can turn down an offer. Once someone is on the case, the
    coordinator, verifiers on the case and admins can take them off it too.
    """
    case, post = await get_case_and_post(db, case_id, lock=True)

    is_self = current_user.id == helper_user_id
    can_manage = current_user.id in {post.author_id, case.owner_id} or (
        has_any_role(current_user, VERIFIER_ROLES) and await is_on_case(db, case, post, current_user)
    )
    if not is_self and not can_manage:
        raise ForbiddenException("Not allowed to withdraw this helper")

    helper = await _get_helper(db, case_id, helper_user_id)
    if helper is None or helper.status not in {CaseHelperStatus.ACTIVE.value, CaseHelperStatus.PENDING.value}:
        raise NotFoundException("Not on this case, or waiting to join it, any more")
    if helper.status == CaseHelperStatus.PENDING.value and current_user.id not in {helper_user_id, post.author_id}:
        raise ForbiddenException("Only the person who asked for help can answer this offer")

    if helper.status == CaseHelperStatus.ACTIVE.value:
        # Moves the case up the list, as joining does.
        case.updated_at = datetime.now(UTC)
    if is_self:
        helper.status = CaseHelperStatus.WITHDRAWN.value
        helper.withdrawn_at = datetime.now(UTC)
    else:
        # Counts as a no, so they can't ask again at once.
        _say_no(case, post, helper, current_user)
    await db.flush()
    await db.refresh(helper)
    return helper


async def part_ways(db: AsyncSession, blocker_id: UUID, blocked_id: UUID) -> None:
    """After a block, take the two members off each other's cases, closed ones too.

    Otherwise the one who was helping or coordinating keeps the other's exact
    address and the case's notes. Unblocking doesn't bring any of it back.

    Call it after the block, in the same transaction. Accepting an offer or
    choosing a coordinator waits for these locks, and then sees the block.
    """
    pair = (blocker_id, blocked_id)
    # The posts first, in one order, as in get_case_and_post. Those without a case too: approving one
    # changes it, so a case that would start now waits as well, and isn't missed below.
    await db.execute(select(Post.id).where(Post.author_id.in_(pair)).order_by(Post.id).with_for_update(key_share=True))
    cases = await db.execute(
        select(Case, Post.author_id)
        .join(Post, Case.post_id == Post.id)
        .where(Post.author_id.in_(pair))
        .order_by(Case.post_id)
        .with_for_update(of=Case)
        .execution_options(populate_existing=True)
    )
    now = datetime.now(UTC)
    for case, author_id in cases.tuples().all():
        other_id = blocked_id if author_id == blocker_id else blocker_id
        helper = await _get_helper(db, case.id, other_id)
        left = case.owner_id == other_id
        if left:
            case.owner_id = None
        if helper is not None and helper.status in {CaseHelperStatus.ACTIVE.value, CaseHelperStatus.PENDING.value}:
            left = left or helper.status == CaseHelperStatus.ACTIVE.value
            # The author's no, or the helper leaving: whoever blocked.
            helper.status = (CaseHelperStatus.DECLINED if author_id == blocker_id else CaseHelperStatus.WITHDRAWN).value
            helper.withdrawn_at = now
        if left:
            # Moves the case up the list, as leaving does.
            case.updated_at = now
    await db.flush()
