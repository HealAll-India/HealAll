"""Read-only services backing the public ``/v1/public/*`` namespace.

Every helper here is invoked from an unauthenticated route. Responses
are shaped via ``schemas/public.py`` (a narrower projection of the
authenticated models) so private fields can't leak out by accident. All
helpers degrade gracefully on Redis failure — see ``core/cache.py``.
"""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import get_or_set
from app.core.exceptions import NotFoundException
from app.models.case import Case, CaseHelper, CaseHelperStatus, CaseStatus
from app.models.post import Post, PostStatus
from app.models.user import User
from app.services import usage_service

# Cache TTLs (seconds). Bump the version suffix on a key when the shape
# changes — that invalidates without writing an alembic migration.
_STATS_TTL = 30

# Stands in for the person who asked: names and ids are for members only.
HIDDEN_AUTHOR = {"id": str(UUID(int=0)), "name": "HealAll member"}

# Active-ish case states for the "active_cases" stat. Closed is the only
# terminal state we exclude.
_ACTIVE_CASE_STATES = (
    CaseStatus.ACTIVE.value,
    CaseStatus.CLOSURE_REQUESTED.value,
    CaseStatus.REOPENED.value,
)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


async def _helper_count(db: AsyncSession, post_id: UUID) -> int:
    """How many helpers are active on the post's cases."""
    count = await db.scalar(
        select(func.count(CaseHelper.id))
        .join(Case, CaseHelper.case_id == Case.id)
        .where(Case.post_id == post_id, CaseHelper.status == CaseHelperStatus.ACTIVE.value)
    )
    return int(count or 0)


# ---------------------------------------------------------------------------
# Landing stats
# ---------------------------------------------------------------------------


async def _compute_stats(db: AsyncSession) -> dict[str, object]:
    helped_q = select(func.count(Case.id)).where(Case.status == CaseStatus.CLOSED.value)
    verified_q = select(func.count(User.id)).where(
        User.verification_level >= 1,
        User.is_active.is_(True),
    )
    active_q = select(func.count(Case.id)).where(Case.status.in_(_ACTIVE_CASE_STATES))
    # With resolved requests: closing the last one in a city doesn't take the city away.
    cities_q = select(func.count(func.distinct(Post.city))).where(
        Post.status.in_((PostStatus.ACTIVE.value, PostStatus.RESOLVED.value)),
        Post.deleted_at.is_(None),
    )

    # SQLAlchemy AsyncSession is NOT safe for concurrent use; running these
    # under asyncio.gather on the same session crashes under load. Sequential
    # awaits are fast enough at landing-page scale (a few small counts) and
    # the result is cached for 30s so the call rarely repeats.
    helped = await db.scalar(helped_q)
    verified = await db.scalar(verified_q)
    active = await db.scalar(active_q)
    cities = await db.scalar(cities_q)
    visitors = await usage_service.visitor_totals(db)

    return {
        "helped": int(helped or 0),
        "verified_members": int(verified or 0),
        "active_cases": int(active or 0),
        "cities": int(cities or 0),
        "visitors_day": visitors.day.isoformat(),
        "visitors_today": visitors.today,
        "visitors_all_time": visitors.all_time,
        "visitors_since": visitors.counted_from.isoformat() if visitors.counted_from else None,
        "generated_at": datetime.now(UTC).isoformat(),
    }


async def get_landing_stats(db: AsyncSession) -> dict[str, object]:
    return await get_or_set(
        "public:stats:v2",
        _STATS_TTL,
        lambda: _compute_stats(db),
    )


# ---------------------------------------------------------------------------
# Public post detail
# ---------------------------------------------------------------------------


async def _load_active_post(db: AsyncSession, post_id: UUID) -> Post:
    """Return the post only if it's currently visible to anonymous viewers.

    Public-facing rule is stricter than ``comment_service._get_visible_post``:
    we deliberately treat RESOLVED posts as private from anonymous viewers
    so historical-but-now-resolved sensitive context is not exposed.
    """
    result = await db.execute(
        select(Post).where(
            Post.id == post_id,
            Post.deleted_at.is_(None),
            Post.status == PostStatus.ACTIVE.value,
        )
    )
    post = result.scalar_one_or_none()
    if not post:
        raise NotFoundException("Post not found")
    return post


async def get_public_post(db: AsyncSession, post_id: UUID) -> dict[str, object]:
    """What someone with the link sees before signing in: the request and its city, never who asked."""
    post = await _load_active_post(db, post_id)
    level = await db.scalar(select(User.verification_level).where(User.id == post.author_id))
    return {
        "id": str(post.id),
        "title": post.title,
        "description": post.description,
        "category": post.category,
        "urgency": post.urgency,
        "city": post.city,
        "status": post.status,
        "helper_count": await _helper_count(db, post.id),
        "author": {**HIDDEN_AUTHOR, "verification_level": level or 0},
        "created_at": post.created_at.isoformat() if post.created_at else None,
    }
