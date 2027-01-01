"""User profile service."""

from uuid import UUID

from sqlalchemy import ColumnElement, and_, delete, exists, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.core.constants import UserRole, VerificationLevel
from app.core.exceptions import DuplicateException, ForbiddenException, NotFoundException, ValidationException
from app.models.case import Case
from app.models.post import Post
from app.models.privacy import UserBlock, UserPrivacySettings
from app.models.user import OTPAttempt, User, UserSkill
from app.models.whatsapp import WhatsAppCheck
from app.schemas.user import UpdatePrivacyRequest, UserProfileUpdate
from app.services import identity_service, text_filter

# They are all shown on the member's profile and in the member list.
MAX_SKILLS = 30


def shown_name(person: User, viewer: User) -> str:
    """The name ``viewer`` sees for a member: first names only until they add an invite code."""
    if viewer.joined_without_invite and person.id != viewer.id:
        return next(iter((person.name or "").split()), "Someone")
    return person.name


async def get_user_by_id(db: AsyncSession, user_id: UUID) -> User:
    """Get user by ID with skills loaded."""
    result = await db.execute(
        select(User).options(joinedload(User.skills)).where(User.id == user_id, User.deleted_at.is_(None))
    )
    user = result.unique().scalar_one_or_none()

    if not user:
        raise NotFoundException("User not found")

    return user


async def update_user_profile(
    db: AsyncSession,
    user_id: UUID,
    update_data: UserProfileUpdate,
) -> User:
    """Update user profile."""
    text_filter.check(update_data.name, update_data.bio)
    user = await get_user_by_id(db, user_id)

    # Update fields
    update_dict = update_data.model_dump(exclude_unset=True)
    new_name = update_dict.get("name")
    if user.verification_level >= VerificationLevel.ID_VERIFIED and new_name and new_name.split() != user.name.split():
        await identity_service.forget_approval(db, user)
    for field, value in update_dict.items():
        if field in {"age_range", "member_tag"} and value:
            setattr(user, field, value.value)
        else:
            setattr(user, field, value)

    await db.flush()
    return await get_user_by_id(db, user_id)


async def add_skill(db: AsyncSession, user_id: UUID, skill: str) -> UserSkill:
    """Add skill to user profile."""
    text_filter.check(skill)
    # Check if skill already exists
    result = await db.execute(select(UserSkill).where(UserSkill.user_id == user_id, UserSkill.skill == skill))
    existing = result.scalar_one_or_none()

    if existing:
        raise DuplicateException(f"Skill '{skill}' already added")

    listed = await db.scalars(select(UserSkill.id).where(UserSkill.user_id == user_id))
    if len(listed.all()) >= MAX_SKILLS:
        raise ValidationException(f"You can list up to {MAX_SKILLS} skills")

    user_skill = UserSkill(user_id=user_id, skill=skill)
    db.add(user_skill)
    await db.flush()
    await db.refresh(user_skill)

    return user_skill


async def remove_skill(db: AsyncSession, user_id: UUID, skill_id: UUID) -> None:
    """Remove skill from user profile."""
    result = await db.execute(select(UserSkill).where(UserSkill.id == skill_id, UserSkill.user_id == user_id))
    skill = result.scalar_one_or_none()

    if not skill:
        raise NotFoundException("Skill not found")

    await db.delete(skill)
    await db.flush()


async def get_or_create_privacy_settings(
    db: AsyncSession,
    user_id: UUID,
) -> UserPrivacySettings:
    """Get or create privacy settings for user."""
    query = select(UserPrivacySettings).where(UserPrivacySettings.user_id == user_id)
    settings = await db.scalar(query)
    if settings is None:
        # Two requests at once may both get here.
        await db.execute(insert(UserPrivacySettings).values(user_id=user_id).on_conflict_do_nothing())
        settings = (await db.scalars(query)).one()
    return settings


async def update_privacy_settings(
    db: AsyncSession,
    user_id: UUID,
    update_data: UpdatePrivacyRequest,
) -> UserPrivacySettings:
    """Update privacy settings."""
    settings = await get_or_create_privacy_settings(db, user_id)

    update_dict = update_data.model_dump(exclude_unset=True)
    for field, value in update_dict.items():
        setattr(settings, field, value)

    await db.flush()
    await db.refresh(settings)

    return settings


async def block_user(db: AsyncSession, blocker_id: UUID, blocked_id: UUID) -> UserBlock:
    """Block a user."""
    if blocker_id == blocked_id:
        raise DuplicateException("Cannot block yourself")

    # Check if already blocked
    result = await db.execute(
        select(UserBlock).where(UserBlock.blocker_id == blocker_id, UserBlock.blocked_id == blocked_id)
    )
    existing = result.scalar_one_or_none()

    if existing:
        raise DuplicateException("User already blocked")

    if not await db.scalar(select(User.id).where(User.id == blocked_id, User.deleted_at.is_(None))):
        raise NotFoundException("User not found")

    block = UserBlock(blocker_id=blocker_id, blocked_id=blocked_id)
    db.add(block)
    await db.flush()
    await db.refresh(block)

    return block


async def unblock_user(db: AsyncSession, blocker_id: UUID, blocked_id: UUID) -> None:
    """Unblock a user."""
    result = await db.execute(
        select(UserBlock).where(UserBlock.blocker_id == blocker_id, UserBlock.blocked_id == blocked_id)
    )
    block = result.scalar_one_or_none()

    if not block:
        raise NotFoundException("User not blocked")

    await db.delete(block)
    await db.flush()


async def get_blocked_users(db: AsyncSession, user_id: UUID) -> list[UserBlock]:
    """Get list of blocked users."""
    result = await db.execute(
        select(UserBlock).where(UserBlock.blocker_id == user_id).order_by(UserBlock.created_at.desc())
    )
    return list(result.scalars().all())


async def is_user_blocked(db: AsyncSession, blocker_id: UUID, blocked_id: UUID) -> bool:
    """Check if user is blocked (bidirectional)."""
    result = await db.execute(
        select(UserBlock)
        .where(
            ((UserBlock.blocker_id == blocker_id) & (UserBlock.blocked_id == blocked_id))
            | ((UserBlock.blocker_id == blocked_id) & (UserBlock.blocked_id == blocker_id))
        )
        .limit(1)  # two rows when both blocked each other
    )
    return result.scalar_one_or_none() is not None


def no_block_between(one, other) -> ColumnElement[bool]:
    """SQL condition: neither of two members, given as ids or columns, has blocked the other."""
    return ~exists().where(
        or_(
            and_(UserBlock.blocker_id == one, UserBlock.blocked_id == other),
            and_(UserBlock.blocker_id == other, UserBlock.blocked_id == one),
        )
    )


# Staff accounts can't delete themselves in the app: their moderation actions
# reference them with ON DELETE CASCADE, so deleting the account would erase
# the audit trail for every member they acted on. They step down first.
_STAFF_ROLES = {UserRole.MODERATOR.value, UserRole.ADMIN.value, UserRole.HEAD_ADMIN.value}


async def keep_account(db: AsyncSession, user_id: UUID) -> None:
    """Make deleting this account wait until the transaction ends.

    Call it before locking a post or a case, if the member's id is saved after that: deleting an
    account takes the member first and their cases later, so the two could wait for each other.
    """
    await db.execute(select(User.id).where(User.id == user_id).with_for_update(read=True, key_share=True))


async def delete_account(db: AsyncSession, user_id: UUID) -> list[UUID]:
    """Permanently delete a member's account and everything tied to it.

    One DELETE on ``users``: the schema's ON DELETE CASCADE / SET NULL foreign
    keys remove their posts, comments, messages, conversations, skills,
    privacy settings, blocks, votes, reports and refresh tokens, and detach
    them from cases. OTP rows are keyed by phone/email, not by user id, so
    they are removed here as well.

    Returns the ids of the member's posts (soft-deleted ones included), so
    the caller can remove their uploaded files once the delete is committed.
    """
    user = await get_user_by_id(db, user_id)

    if _STAFF_ROLES.intersection(user.roles or []):
        raise ForbiddenException(
            "Moderators and admins can't delete their account in the app. "
            "Ask a head admin to remove your staff role first."
        )

    # The member, their posts and then the cases, as a block takes them. The DELETE alone would take
    # the cases in any order, and the two could wait for each other until one fails.
    await db.execute(select(User.id).where(User.id == user.id).with_for_update())
    posts = await db.execute(select(Post.id).where(Post.author_id == user.id).order_by(Post.id).with_for_update())
    post_ids = list(posts.scalars().all())
    await db.execute(
        select(Case.id)
        .where(or_(Case.post_id.in_(post_ids), Case.owner_id == user.id, Case.closure_requested_by == user.id))
        .order_by(Case.post_id)
        .with_for_update()
    )

    await db.execute(delete(OTPAttempt).where(OTPAttempt.phone_or_email.in_([user.phone, user.email])))
    # A WhatsApp check not used yet still holds its sender, and isn't tied to an account.
    if user.whatsapp_phone:
        await db.execute(delete(WhatsAppCheck).where(WhatsAppCheck.phone == user.whatsapp_phone))
    if user.whatsapp_user_id:
        await db.execute(delete(WhatsAppCheck).where(WhatsAppCheck.whatsapp_user_id == user.whatsapp_user_id))
    await db.execute(delete(User).where(User.id == user.id))
    await db.flush()
    return post_ids
