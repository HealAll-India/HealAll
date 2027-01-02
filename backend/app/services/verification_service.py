"""Services for verifier queue and decision actions."""

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ForbiddenException, InvalidStateException, NotFoundException
from app.models.case import Case, CaseStatus
from app.models.post import Post, PostStatus
from app.models.user import User
from app.models.verification import Verification, VerificationDecision
from app.services import user_service
from app.services.case_service import ADMIN_ROLES, has_any_role

VERIFICATION_ALLOWED_FROM = {
    PostStatus.SUBMITTED.value,
    PostStatus.NEEDS_INFO.value,
}


async def get_pending_posts(
    db: AsyncSession,
    viewer: User,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[Post], int]:
    """Return posts waiting for a decision that ``viewer`` may take."""
    query = select(Post).where(
        Post.status == PostStatus.SUBMITTED.value,
        Post.deleted_at.is_(None),
    )
    # apply_verification_decision refuses them across a block, and lets admins through.
    if not has_any_role(viewer, ADMIN_ROLES):
        query = query.where(user_service.no_block_between(Post.author_id, viewer.id))

    total_result = await db.execute(select(func.count()).select_from(query.subquery()))
    total = total_result.scalar_one()

    # Oldest submission first. A submitted post can't be edited, so updated_at is
    # when it was submitted (the queue shows it as submitted_at).
    result = await db.execute(
        query.order_by(Post.updated_at.asc(), Post.id.asc()).offset((page - 1) * per_page).limit(per_page)
    )
    posts = list(result.scalars().all())

    return posts, total


async def get_post_for_decision(db: AsyncSession, post_id: UUID) -> Post:
    """Load a post and validate that it can still be actioned by a verifier.

    Locked and freshly read, so a decision or a block that is being saved counts too.
    """
    result = await db.execute(
        select(Post)
        .where(Post.id == post_id, Post.deleted_at.is_(None))
        .with_for_update(key_share=True)
        .execution_options(populate_existing=True)
    )
    post = result.scalar_one_or_none()

    if not post:
        raise NotFoundException("Post not found")

    if post.status not in VERIFICATION_ALLOWED_FROM:
        raise InvalidStateException("This post cannot be actioned from its current status")

    return post


async def apply_verification_decision(
    db: AsyncSession,
    post_id: UUID,
    verifier: User,
    decision: VerificationDecision,
    remarks: str,
    evidence_s3_key: str | None = None,
) -> tuple[Post, Verification, Case | None]:
    """Apply a decision, persist verification history, and create case on approval."""
    post = await get_post_for_decision(db, post_id)
    if post.author_id == verifier.id and decision != VerificationDecision.REJECTED:
        # Nobody approves their own request, or asks themselves for more
        # details. Turning it down is allowed: it only takes their own request
        # out of the queue, and the decision and note are kept like any other.
        raise ForbiddenException(
            "You can't verify your own request or ask yourself for more details. "
            "Another reviewer has to decide. You can still reject it."
        )
    # Checking it would open the exact address to them. Admins see that anyway, so someone can always decide.
    if not has_any_role(verifier, ADMIN_ROLES) and await user_service.is_user_blocked(db, post.author_id, verifier.id):
        raise ForbiddenException("You can't check this member's request. Another verifier or an admin can.")

    verification = Verification(
        post_id=post.id,
        verifier_id=verifier.id,
        decision=decision.value,
        remarks=remarks,
        evidence_s3_key=evidence_s3_key,
    )
    db.add(verification)

    created_case: Case | None = None
    if decision == VerificationDecision.VERIFIED:
        post.status = PostStatus.ACTIVE.value

        existing_case_result = await db.execute(select(Case).where(Case.post_id == post.id))
        existing_case = existing_case_result.scalar_one_or_none()

        if existing_case:
            created_case = existing_case
        else:
            created_case = Case(
                post_id=post.id,
                status=CaseStatus.ACTIVE.value,
            )
            db.add(created_case)

    elif decision == VerificationDecision.NEEDS_INFO:
        post.status = PostStatus.NEEDS_INFO.value
    elif decision == VerificationDecision.REJECTED:
        post.status = PostStatus.REJECTED.value
    else:
        raise InvalidStateException("Unsupported verification decision")

    await db.flush()
    await db.refresh(post)
    await db.refresh(verification)
    if created_case:
        await db.refresh(created_case)

    return post, verification, created_case
