"""The member list, for signed-in members."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user_id
from app.core.limiter import limiter, member_or_network
from app.db.session import get_db
from app.schemas.member import MemberCard, MemberListResponse
from app.services import member_list_service

router = APIRouter(prefix="/members", tags=["members"])


@router.get("", response_model=MemberListResponse)
# Plenty for someone looking around, slow for someone copying the list.
@limiter.limit("20/minute;60/hour;200/day", key_func=member_or_network)
async def list_members(
    request: Request,
    response: Response,
    db: Annotated[AsyncSession, Depends(get_db)],
    # The token alone, not ``get_current_user``: that reads the database on
    # every request. ``get_viewer`` makes the same checks and keeps the answer.
    user_id: Annotated[str, Depends(get_current_user_id)],
    city: str | None = Query(None, max_length=100),
    skill: str | None = Query(None, max_length=100),
    cursor: str | None = Query(None, max_length=1000),
) -> MemberListResponse:
    """Members who are on the list, by name, a page at a time."""
    member_list_service.require_open()
    viewer = await member_list_service.get_viewer(db, UUID(user_id))
    member_list_service.require_invited(viewer)
    page = await member_list_service.get_page(db, city=city, skill=skill, cursor=cursor)
    choices = None if cursor else await member_list_service.get_choices(db)

    # Other people's names and photos don't belong in a shared computer's cache.
    response.headers["Cache-Control"] = "private, no-store"
    return MemberListResponse(
        items=[
            MemberCard(
                name=member.name,
                avatar_url=member.avatar_url,
                city=member.city,
                skills=list(member.skills),
                verification_level=member.verification_level,
                member_tag=member.member_tag,
                is_you=member.id == viewer.id,
            )
            for member in page.members
            if member.id not in viewer.blocked
        ],
        next_cursor=page.next_cursor,
        you_are_listed=viewer.listed,
        cities=list(choices.cities) if choices else None,
        skills=list(choices.skills) if choices else None,
    )
