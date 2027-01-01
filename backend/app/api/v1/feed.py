"""Feed endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.exceptions import ValidationException
from app.db.session import get_db
from app.models.user import User
from app.schemas.post import AuthorInfo, FeedResponse, PostSummary, SocietyListResponse, SocietyOption
from app.services import identity_service, post_service, user_service

router = APIRouter(prefix="/feed", tags=["feed"])


@router.get("", response_model=FeedResponse)
async def get_feed(
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    city: str | None = Query(None, max_length=100),
    society: str | None = Query(None, max_length=80),
    category: str | None = Query(None, max_length=100),
    urgency: str | None = Query(None, max_length=100),
    search: str | None = Query(None, max_length=100),
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=50),
) -> FeedResponse:
    """Get feed of verified help requests. `society` narrows a `city`."""
    if society and not city:
        raise ValidationException("Choose a city before a society")

    posts, total = await post_service.get_feed(
        db,
        viewer_id=current_user.id,
        city=city,
        society=society,
        category=category,
        urgency=urgency,
        search=search,
        page=page,
        per_page=per_page,
    )

    # Get all unique author IDs
    author_ids = list({post.author_id for post in posts})

    # Fetch all authors in one query
    authors_result = await db.execute(select(User).where(User.id.in_(author_ids)))
    authors = {author.id: author for author in authors_result.scalars().all()}

    items = []
    for post in posts:
        author = authors.get(post.author_id)
        if author:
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
                        id=author.id,
                        name=user_service.shown_name(author, current_user),
                        verification_level=author.verification_level,
                        id_verified=identity_service.shown_id_verified(author),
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


@router.get("/societies", response_model=SocietyListResponse)
async def list_societies(
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    city: str | None = Query(None, max_length=100),
) -> SocietyListResponse:
    """Societies on open requests in a city, spellings grouped, busiest first.

    Without a city the list is empty: the apps call it that way to learn that
    this server knows about societies and asking for someone else.
    """
    if not city:
        return SocietyListResponse(items=[])
    groups = await post_service.list_societies(db, current_user.id, city)
    return SocietyListResponse(items=[SocietyOption(name=g.name, count=g.count) for g in groups])
