"""User profile endpoints."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.api.v1.auth import REFRESH_COOKIE
from app.core.after_response import after_response
from app.core.config import get_settings
from app.core.exceptions import ValidationException
from app.core.limiter import limiter, member_or_network
from app.db.session import get_db
from app.models.user import User
from app.schemas.user import (
    AddInviteRequest,
    AddSkillRequest,
    BlockedUserResponse,
    MyUserProfile,
    PrivacySettings,
    PublicUserProfile,
    SkillResponse,
    UpdatePrivacyRequest,
    UserProfileUpdate,
)
from app.services import case_helper_service, member_list_service, signup_service, upload_service, user_service

settings = get_settings()
router = APIRouter(prefix="/users", tags=["users"])


def _check_avatar_url(update_data: UserProfileUpdate, user: User) -> None:
    """Only accept avatars uploaded through our own profile-photo upload.

    Anything else (a tracking pixel, a huge remote image, a javascript: URL)
    would be shown to everyone who sees the member. Clearing the avatar and
    resending the current value are always allowed.
    """
    url = update_data.avatar_url
    if url is None or url == "" or url == user.avatar_url:
        return
    allowed = upload_service.public_object_url(settings.S3_BUCKET_MEDIA, f"profile-photos/{user.id}/")
    if not url.startswith(allowed) or ".." in url or "?" in url or "#" in url:
        raise ValidationException("avatar_url must be a photo uploaded through HealAll")


@router.get("/me", response_model=MyUserProfile)
async def get_my_profile(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> MyUserProfile:
    """Get current user's profile (full access)."""
    user = await user_service.get_user_by_id(db, current_user.id)

    # Get privacy settings
    privacy = await user_service.get_or_create_privacy_settings(db, user.id)

    return MyUserProfile(
        id=user.id,
        name=user.name,
        email=user.email,
        phone=user.phone,
        city=user.city,
        age_range=user.age_range,
        bio=user.bio,
        avatar_url=user.avatar_url,
        roles=user.roles,
        verification_level=user.verification_level,
        phone_verified=user.phone_verified,
        email_verified=user.email_verified,
        is_active=user.is_active,
        needs_invite=user.joined_without_invite,
        member_tag=user.member_tag,
        whatsapp_linked=user.whatsapp_linked_at is not None,
        whatsapp_phone=user.whatsapp_phone,
        skills=[skill.skill for skill in user.skills],
        privacy_settings=PrivacySettings(
            show_email=privacy.show_email,
            show_phone=privacy.show_phone,
            show_full_city=privacy.show_full_city,
            show_in_members=member_list_service.is_listed(privacy.show_in_members),
        ),
    )


@router.patch("/me", response_model=MyUserProfile)
async def update_my_profile(
    update_data: UserProfileUpdate,
    background_tasks: BackgroundTasks,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> MyUserProfile:
    """Update current user's profile."""
    _check_avatar_url(update_data, current_user)
    old_photo = current_user.avatar_url
    user = await user_service.update_user_profile(db, current_user.id, update_data)
    await db.commit()
    member_list_service.forget()
    if user.avatar_url != old_photo:
        await after_response(background_tasks, upload_service.delete_replaced_photo, str(user.id), old_photo)

    privacy = await user_service.get_or_create_privacy_settings(db, user.id)

    return MyUserProfile(
        id=user.id,
        name=user.name,
        email=user.email,
        phone=user.phone,
        city=user.city,
        age_range=user.age_range,
        bio=user.bio,
        avatar_url=user.avatar_url,
        roles=user.roles,
        verification_level=user.verification_level,
        phone_verified=user.phone_verified,
        email_verified=user.email_verified,
        is_active=user.is_active,
        needs_invite=user.joined_without_invite,
        member_tag=user.member_tag,
        whatsapp_linked=user.whatsapp_linked_at is not None,
        whatsapp_phone=user.whatsapp_phone,
        skills=[skill.skill for skill in user.skills],
        privacy_settings=PrivacySettings(
            show_email=privacy.show_email,
            show_phone=privacy.show_phone,
            show_full_city=privacy.show_full_city,
            show_in_members=member_list_service.is_listed(privacy.show_in_members),
        ),
    )


@router.post("/me/invite", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("10/hour", key_func=member_or_network)
async def add_invite(
    request: Request,
    payload: AddInviteRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Add an invite code to an account made without one, which lets the member do everything."""
    await signup_service.add_invite(db, current_user.id, payload.invite_code)
    await db.commit()
    member_list_service.forget()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
async def delete_my_account(
    response: Response,
    background_tasks: BackgroundTasks,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Permanently delete the current member's account and their data."""
    user_id = str(current_user.id)
    post_ids = await user_service.delete_account(db, current_user.id)
    await db.commit()
    member_list_service.forget()
    response.delete_cookie(key=REFRESH_COOKIE)
    await after_response(
        background_tasks, upload_service.delete_member_files, user_id, [str(post_id) for post_id in post_ids]
    )


@router.get("/{user_id}", response_model=PublicUserProfile)
async def get_user_profile(
    user_id: UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> PublicUserProfile:
    """Get public user profile (respects privacy settings)."""
    user = await user_service.get_user_by_id(db, user_id)
    privacy = await user_service.get_or_create_privacy_settings(db, user_id)

    # Check if blocked
    is_blocked = await user_service.is_user_blocked(db, current_user.id, user_id)
    if is_blocked:
        from app.core.exceptions import ForbiddenException

        raise ForbiddenException("Cannot view this profile")

    # Sharing them with members doesn't mean anyone who signs up.
    contacts = not current_user.joined_without_invite

    return PublicUserProfile(
        id=user.id,
        name=user_service.shown_name(user, current_user),
        city=user.city if privacy.show_full_city else None,
        age_range=user.age_range,
        bio=user.bio,
        avatar_url=user.avatar_url,
        roles=user.roles,
        verification_level=user.verification_level,
        skills=[skill.skill for skill in user.skills],
        email=user.email if privacy.show_email and contacts else None,
        phone=user.phone if privacy.show_phone and contacts else None,
    )


@router.post("/me/skills", response_model=SkillResponse, status_code=status.HTTP_201_CREATED)
async def add_skill(
    skill_data: AddSkillRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> SkillResponse:
    """Add a skill to current user's profile."""
    skill = await user_service.add_skill(db, current_user.id, skill_data.skill)
    await db.commit()
    member_list_service.forget()

    return SkillResponse(id=skill.id, skill=skill.skill)


@router.delete("/me/skills/{skill_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_skill(
    skill_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Remove a skill from current user's profile."""
    await user_service.remove_skill(db, current_user.id, skill_id)
    await db.commit()
    member_list_service.forget()


@router.patch("/me/privacy", response_model=PrivacySettings)
async def update_privacy_settings(
    update_data: UpdatePrivacyRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PrivacySettings:
    """Update privacy settings."""
    settings = await user_service.update_privacy_settings(db, current_user.id, update_data)
    await db.commit()
    member_list_service.forget()

    return PrivacySettings(
        show_email=settings.show_email,
        show_phone=settings.show_phone,
        show_full_city=settings.show_full_city,
        show_in_members=member_list_service.is_listed(settings.show_in_members),
    )


@router.post("/{user_id}/block", status_code=status.HTTP_201_CREATED)
async def block_user(
    user_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> dict[str, str]:
    """Block a user. This also takes the two off each other's cases."""
    await user_service.block_user(db, current_user.id, user_id)
    await case_helper_service.part_ways(db, current_user.id, user_id)
    await db.commit()
    member_list_service.forget()

    return {"message": "User blocked successfully"}


@router.delete("/{user_id}/block", status_code=status.HTTP_204_NO_CONTENT)
async def unblock_user(
    user_id: UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Unblock a user."""
    await user_service.unblock_user(db, current_user.id, user_id)
    await db.commit()
    member_list_service.forget()


@router.get("/me/blocked", response_model=list[BlockedUserResponse])
async def get_blocked_users(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[BlockedUserResponse]:
    """Get list of blocked users."""
    blocks = await user_service.get_blocked_users(db, current_user.id)

    return [
        BlockedUserResponse(
            id=block.id,
            blocked_user_id=block.blocked_id,
            blocked_at=block.created_at.isoformat(),
        )
        for block in blocks
    ]
