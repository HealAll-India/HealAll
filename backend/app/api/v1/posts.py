"""Post endpoints."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.exceptions import DuplicateException, NotFoundException
from app.core.limiter import limiter
from app.db.session import get_db
from app.models.post import PostStatus
from app.models.user import User
from app.schemas.post import (
    AuthorInfo,
    CreatePostRequest,
    FeedResponse,
    PostCaseInfo,
    PostResponse,
    PostSummary,
    UpdatePostRequest,
    area_coordinate,
)
from app.services import case_helper_service, case_service, identity_service, post_service, user_service

router = APIRouter(prefix="/posts", tags=["posts"])


def _post_to_response(post, author: User, *, exact_location: bool = True, own: bool = True) -> PostResponse:
    """Build a PostResponse from ORM models.

    With ``exact_location=False`` the street address is dropped and the pin is
    rounded to area level. ``own=False`` leaves out who the request is for.
    """
    return PostResponse(
        id=post.id,
        title=post.title,
        description=post.description,
        category=post.category,
        urgency=post.urgency,
        city=post.city,
        address=post.address if exact_location else None,
        pincode=post.pincode,
        society=post.society,
        for_someone_else=post.on_behalf_of is not None,
        on_behalf_of=post.on_behalf_of if own else None,
        latitude=post.latitude if exact_location else area_coordinate(post.latitude),
        longitude=post.longitude if exact_location else area_coordinate(post.longitude),
        location_precision="exact" if exact_location else "area",
        status=post.status,
        author=AuthorInfo(
            id=author.id,
            name=author.name,
            verification_level=author.verification_level,
            id_verified=identity_service.shown_id_verified(author),
        ),
        created_at=post.created_at,
        updated_at=post.updated_at,
    )


@router.post("", response_model=PostResponse, status_code=status.HTTP_201_CREATED)
@limiter.limit("30/hour")
async def create_post(
    request: Request,
    post_data: CreatePostRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PostResponse:
    """Create a new help request post."""
    post = await post_service.create_post(db, current_user.id, post_data)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise DuplicateException("Resource already exists or constraint violated") from None

    return _post_to_response(post, current_user)


@router.get("/{post_id}", response_model=PostResponse)
async def get_post(
    post_id: UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> PostResponse:
    """Get post details."""
    post = await post_service.get_post_by_id(db, post_id)

    # Only expose posts that are visible to the public; non-owners must not
    # see drafts, submitted, needs_info, or rejected posts.
    visible_statuses = {PostStatus.ACTIVE.value, PostStatus.RESOLVED.value}
    if post.status not in visible_statuses and post.author_id != current_user.id:
        raise NotFoundException("Post not found") from None

    exact = await case_service.can_see_exact_location(db, post, current_user)

    # Get author info — use scalar_one_or_none to avoid 500 on deleted authors
    author_query = select(User).where(User.id == post.author_id)
    # After a block neither sees the other's requests, as in the feed. Whoever handles reports
    # still does, and so does anyone who may see its exact address: a block ends that for helpers.
    if not exact and not case_service.has_any_role(current_user, case_service.MODERATION_ROLES):
        author_query = author_query.where(user_service.no_block_between(User.id, current_user.id))
    author_result = await db.execute(author_query)
    author = author_result.scalar_one_or_none()
    if not author:
        raise NotFoundException("Post not found") from None

    response = _post_to_response(post, author, exact_location=exact, own=post.author_id == current_user.id)
    response.author.name = user_service.shown_name(author, current_user)
    if found := await case_helper_service.post_case(db, post.id, current_user):
        case, helper = found
        response.case = PostCaseInfo(
            id=case.id,
            open=case.status in case_helper_service.JOINABLE_STATUSES,
            helper_status=helper.status if helper else None,
            ask_again_at=case_helper_service.can_ask_again_at(helper) if helper else None,
            needs_id=not exact and identity_service.shown_id_verified(current_user) is False,
            needs_invite=current_user.joined_without_invite,
        )
    return response


@router.patch("/{post_id}", response_model=PostResponse)
async def update_post(
    post_id: UUID,
    update_data: UpdatePostRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PostResponse:
    """Update a post (only draft or needs_info)."""
    post = await post_service.update_post(db, post_id, current_user.id, update_data)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise DuplicateException("Resource already exists or constraint violated") from None

    return _post_to_response(post, current_user)


@router.delete("/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_post(
    post_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Delete a post."""
    await post_service.delete_post(db, post_id, current_user.id)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise DuplicateException("Resource already exists or constraint violated") from None


@router.delete("/{post_id}/society", response_model=PostResponse)
async def remove_society(
    post_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PostResponse:
    """Take the society off your own post, also once it is live."""
    post = await post_service.remove_society(db, post_id, current_user.id)
    await db.commit()
    return _post_to_response(post, current_user)


@router.post("/{post_id}/submit", response_model=PostResponse)
@limiter.shared_limit("30/hour", scope="post-submits")  # as many as can be created
async def submit_post(
    request: Request,
    post_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PostResponse:
    """Submit post for verification."""
    post = await post_service.submit_post(db, post_id, current_user.id)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise DuplicateException("Resource already exists or constraint violated") from None

    return _post_to_response(post, current_user)


@router.get("", response_model=FeedResponse)
async def get_my_posts(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=50),
) -> FeedResponse:
    """Get current user's posts."""
    posts, total = await post_service.get_my_posts(db, current_user.id, page, per_page)

    items = []
    for post in posts:
        items.append(
            PostSummary(
                id=post.id,
                title=post.title,
                description=post.description[:200] + "..." if len(post.description) > 200 else post.description,
                category=post.category,
                urgency=post.urgency,
                city=post.city,
                pincode=post.pincode,
                society=post.society,
                for_someone_else=post.on_behalf_of is not None,
                status=post.status,
                author=AuthorInfo(
                    id=current_user.id,
                    name=current_user.name,
                    verification_level=current_user.verification_level,
                    id_verified=identity_service.shown_id_verified(current_user),
                ),
                created_at=post.created_at,
            )
        )

    return FeedResponse(
        items=items,
        page=page,
        per_page=per_page,
        total=total,
        has_next=(page * per_page) < total,
    )
