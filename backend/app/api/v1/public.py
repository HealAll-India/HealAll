"""Unauthenticated public endpoints used by the landing page.

No ``Depends(get_current_user)`` anywhere in this module — that's the
contract that lets logged-out visitors see it. Nothing here may say who
asked for help, or list requests: those are for members. Field
stripping is enforced by the response_model pydantic projection
(``schemas.public``) rather than ad-hoc dict trimming.
"""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import ForbiddenException
from app.core.limiter import client_network, limiter
from app.db.session import get_db
from app.schemas.public import (
    LandingStatsResponse,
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


@router.get("/posts/{post_id}", response_model=PublicPostDetail)
@limiter.limit("120/minute")
async def get_public_post(
    request: Request,
    post_id: UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PublicPostDetail:
    """One open request, for someone with its link. Lists, names and comments are for members."""
    data = await public_service.get_public_post(db, post_id)
    return PublicPostDetail(**data)
