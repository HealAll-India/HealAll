"""Unauthenticated public endpoints used by the landing page.

No ``Depends(get_current_user)`` anywhere in this module — that's the
contract that lets logged-out visitors see real activity. Field
stripping is enforced by the response_model pydantic projection
(``schemas.public``) rather than ad-hoc dict trimming.
"""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import ForbiddenException
from app.core.limiter import client_network, limiter
from app.db.session import get_db
from app.schemas.public import (
    LandingStatsResponse,
    PublicCommentResponse,
    PublicFeedResponse,
    PublicPostDetail,
    PublicSignupMode,
)
from app.services import bot_check, public_service, signup_service, usage_service

router = APIRouter(prefix="/public", tags=["public"])


@router.get("/stats", response_model=LandingStatsResponse)
@limiter.limit("120/minute")
async def get_landing_stats(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> LandingStatsResponse:
    """Aggregated counts for the landing-page stats card."""
    data = await public_service.get_landing_stats(db)
    return LandingStatsResponse(**data)


@router.post("/visits", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("5/minute;20/hour", key_func=client_network)
async def count_visit(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    first: bool = False,
) -> None:
    """Add one to the visitor totals. The website calls it once a day per browser.

    ``first`` says this browser was never counted before. Nothing else is sent,
    and only totals are stored. Other sites, previews and plain scripts are
    refused; the limit slows down anyone who forges the Origin header.
    """
    if request.headers.get("origin") not in get_settings().allowed_origins:
        raise ForbiddenException("Visits are counted on HealAll's website only")
    await usage_service.record_visit(db, first)
    await db.commit()


@router.get("/signup", response_model=PublicSignupMode)
@limiter.limit("120/minute")
async def get_signup_mode(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PublicSignupMode:
    """Whether joining needs an invite code right now."""
    required = await signup_service.invite_required(db)
    return PublicSignupMode(
        invite_required=required,
        bot_check_site_key=None if required else bot_check.site_key(),
    )


@router.get("/posts", response_model=PublicFeedResponse)
@limiter.limit("120/minute")
async def list_public_posts(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    city: str | None = None,
    category: str | None = None,
    urgency: str | None = None,
    page: int = Query(1, ge=1),
    per_page: int = Query(20, ge=1, le=50),
) -> PublicFeedResponse:
    """Active posts feed for unauthenticated visitors."""
    data = await public_service.get_public_feed(
        db, page=page, per_page=per_page, city=city, category=category, urgency=urgency
    )
    return PublicFeedResponse(**data)


@router.get("/posts/{post_id}", response_model=PublicPostDetail)
@limiter.limit("120/minute")
async def get_public_post(
    request: Request,
    post_id: UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PublicPostDetail:
    """Single ACTIVE post; RESOLVED posts are private from anonymous viewers."""
    data = await public_service.get_public_post(db, post_id)
    return PublicPostDetail(**data)


@router.get("/posts/{post_id}/comments", response_model=list[PublicCommentResponse])
@limiter.limit("120/minute")
async def list_public_comments(
    request: Request,
    post_id: UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[PublicCommentResponse]:
    """Comments on an ACTIVE post; same visibility rule as the post itself."""
    data = await public_service.list_public_comments(db, post_id)
    return [PublicCommentResponse(**c) for c in data]
