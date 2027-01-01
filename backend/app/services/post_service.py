"""Post service."""

from uuid import UUID

from sqlalchemy import Select, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ForbiddenException, InvalidStateException, NotFoundException
from app.models.post import Post, PostStatus, urgency_rank
from app.models.privacy import UserBlock
from app.models.user import User
from app.schemas.post import CreatePostRequest, UpdatePostRequest
from app.services import signup_service, text_filter
from app.services.society import SocietyGroup, group_societies, same_society, society_key


async def create_post(
    db: AsyncSession,
    author_id: UUID,
    post_data: CreatePostRequest,
) -> Post:
    """Create a new post."""
    await signup_service.ensure_may_ask(db, author_id)
    text_filter.check(post_data.title, post_data.description, post_data.address)
    post = Post(
        author_id=author_id,
        title=post_data.title,
        description=post_data.description,
        category=post_data.category.value,
        urgency=post_data.urgency.value,
        city=post_data.city,
        address=post_data.address,
        pincode=post_data.pincode,
        latitude=post_data.latitude,
        longitude=post_data.longitude,
        society=post_data.society,
        society_key=society_key(post_data.society) if post_data.society else None,
        on_behalf_of=post_data.on_behalf_of.value if post_data.on_behalf_of else None,
        contact_prefs=post_data.contact_prefs,
        status=PostStatus.DRAFT.value,
    )

    db.add(post)
    await db.flush()
    await db.refresh(post)

    return post


async def get_post_by_id(db: AsyncSession, post_id: UUID) -> Post:
    """Get post by ID."""
    result = await db.execute(select(Post).where(Post.id == post_id, Post.deleted_at.is_(None)))
    post = result.scalar_one_or_none()

    if not post:
        raise NotFoundException("Post not found")

    return post


async def update_post(
    db: AsyncSession,
    post_id: UUID,
    author_id: UUID,
    update_data: UpdatePostRequest,
) -> Post:
    """Update a post (only by author, only if draft or needs_info)."""
    post = await get_post_by_id(db, post_id)

    if post.author_id != author_id:
        raise ForbiddenException("You can only edit your own posts")

    if post.status not in [PostStatus.DRAFT.value, PostStatus.NEEDS_INFO.value]:
        raise InvalidStateException("Can only edit posts in draft or needs_info status")

    text_filter.check(update_data.title, update_data.description, update_data.address)

    update_dict = update_data.model_dump(exclude_unset=True, exclude={"on_behalf_consent"})
    if "society" in update_dict:
        name = update_dict["society"]
        update_dict["society_key"] = society_key(name) if name else None
    for field, value in update_dict.items():
        if field in ["category", "urgency", "on_behalf_of"] and value:
            setattr(post, field, value.value)
        else:
            setattr(post, field, value)

    await db.flush()
    await db.refresh(post)

    return post


async def delete_post(db: AsyncSession, post_id: UUID, user_id: UUID) -> None:
    """Soft delete a post."""
    post = await get_post_by_id(db, post_id)

    if post.author_id != user_id:
        raise ForbiddenException("You can only delete your own posts")

    post.soft_delete()
    await db.flush()


async def remove_society(db: AsyncSession, post_id: UUID, author_id: UUID) -> Post:
    """Take the society off a post. Unlike other edits, allowed at any status."""
    post = await get_post_by_id(db, post_id)

    if post.author_id != author_id:
        raise ForbiddenException("You can only edit your own posts")

    post.society = None
    post.society_key = None
    await db.flush()
    await db.refresh(post)

    return post


async def submit_post(db: AsyncSession, post_id: UUID, author_id: UUID) -> Post:
    """Submit a post for verification."""
    post = await get_post_by_id(db, post_id)

    if post.author_id != author_id:
        raise ForbiddenException("You can only submit your own posts")

    if post.status not in {PostStatus.DRAFT.value, PostStatus.NEEDS_INFO.value}:
        raise InvalidStateException("Can only submit posts in draft or needs_info status")

    post.status = PostStatus.SUBMITTED.value
    await db.flush()
    await db.refresh(post)

    return post


def _open_posts(viewer_id: UUID | None) -> Select[tuple[Post]]:
    """Active posts, minus those from users in a block relationship with the viewer."""
    query = select(Post).where(
        Post.status == PostStatus.ACTIVE.value,
        Post.deleted_at.is_(None),
    )
    if viewer_id:
        blocked_by_viewer = select(UserBlock.blocked_id).where(UserBlock.blocker_id == viewer_id)
        blocked_viewer = select(UserBlock.blocker_id).where(UserBlock.blocked_id == viewer_id)
        query = query.where(
            ~Post.author_id.in_(blocked_by_viewer),
            ~Post.author_id.in_(blocked_viewer),
        )
    return query


async def list_societies(db: AsyncSession, viewer_id: UUID, city: str) -> list[SocietyGroup]:
    """Societies named on the open posts the viewer can see in one city."""
    query = _open_posts(viewer_id).where(Post.city == city, Post.society_key.is_not(None))
    rows = await db.execute(
        query.with_only_columns(Post.society, Post.society_key, func.count(Post.id)).group_by(
            Post.society, Post.society_key
        )
    )
    return group_societies([(name or "", key or "", count) for name, key, count in rows.all()])


async def _matching_society_keys(db: AsyncSession, city: str, society: str) -> list[str]:
    """Every key in the city that names this society, whatever the spelling."""
    wanted = society_key(society)
    keys = await db.scalars(
        select(Post.society_key)
        .where(
            Post.city == city,
            Post.society_key.is_not(None),
            Post.status == PostStatus.ACTIVE.value,
            Post.deleted_at.is_(None),
        )
        .distinct()
    )
    return [key for key in keys if key and same_society(wanted, key)]


async def get_feed(
    db: AsyncSession,
    viewer_id: UUID | None = None,
    city: str | None = None,
    society: str | None = None,
    category: str | None = None,
    urgency: str | None = None,
    search: str | None = None,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[tuple[Post, User]], int]:
    """One page of active posts with their authors, and how many posts there are. One trip to the database."""
    query = _open_posts(viewer_id)

    # Apply filters. Society names repeat across cities, so one needs a city.
    if city:
        query = query.where(Post.city == city)
        if society:
            query = query.where(Post.society_key.in_(await _matching_society_keys(db, city, society)))
    if category:
        query = query.where(Post.category == category)
    if urgency:
        query = query.where(Post.urgency == urgency)
    if search:
        # Simple search for MVP (will use full-text search later)
        search_term = f"%{search}%"
        query = query.where(
            or_(
                Post.title.ilike(search_term),
                Post.description.ilike(search_term),
            )
        )

    count = select(func.count()).select_from(query.subquery())
    result = await db.execute(
        query.join(User, User.id == Post.author_id)
        .add_columns(User, count.scalar_subquery())
        .order_by(urgency_rank(), Post.created_at.desc())
        .limit(per_page)
        .offset((page - 1) * per_page)
    )
    rows = result.all()
    if rows:
        return [(post, author) for post, author, _ in rows], rows[0][2]
    # No row to bring the total along: nothing matches, or the page is past the end.
    return [], (await db.execute(count)).scalar_one() if page > 1 else 0


async def get_my_posts(
    db: AsyncSession,
    user_id: UUID,
    page: int = 1,
    per_page: int = 20,
) -> tuple[list[Post], int]:
    """Get user's own posts."""
    query = select(Post).where(
        Post.author_id == user_id,
        Post.deleted_at.is_(None),
    )

    # Get total count
    count_query = select(func.count()).select_from(query.subquery())
    total_result = await db.execute(count_query)
    total = total_result.scalar_one()

    # Apply pagination
    query = query.order_by(Post.created_at.desc()).limit(per_page).offset((page - 1) * per_page)

    result = await db.execute(query)
    posts = list(result.scalars().all())

    return posts, total
