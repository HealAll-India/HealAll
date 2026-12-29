"""ID verification: checks an ID, keeps the result, never the ID.

Aadhaar: the member's browser reads the QR and sends only its signed contents,
which are checked in memory and dropped. Any other ID: a picture with the
number covered waits in the private bucket until an admin decides, then goes.
"""

import base64
import binascii
import logging
from datetime import UTC, datetime, timedelta, timezone
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import UNDER_18_MESSAGE, UserRole, VerificationLevel
from app.core.exceptions import (
    ForbiddenException,
    InvalidStateException,
    NotFoundException,
    ValidationException,
)
from app.models.identity import IdentityCheck, IdentityFileOpen, IdentityStatus, IdType, RejectReason
from app.models.user import User
from app.services import aadhaar_qr, upload_service
from app.services.name_match import names_match

logger = logging.getLogger(__name__)

#: Changes whenever the consent wording on the ID page changes, in both places.
CONSENT_VERSION = "2026-12-30"

REVIEWER_ROLES = (UserRole.ADMIN, UserRole.HEAD_ADMIN)
_INDIA = timezone(timedelta(hours=5, minutes=30))
_MAX_IMAGE_BYTES = 2_500_000

NAME_MISMATCH = (
    "The name on this ID doesn't match your HealAll name. Change your profile name to match your ID, then try again."
)


def is_enabled() -> bool:
    return get_settings().ID_VERIFICATION_ENABLED


def aadhaar_available() -> bool:
    return is_enabled() and bool(aadhaar_qr.public_keys())


def id_verified(user: User) -> bool:
    """Whether an ID was checked for them, whichever kind it was."""
    return user.verification_level >= VerificationLevel.ID_VERIFIED


def shown_id_verified(user: User) -> bool | None:
    """What other members are told about it. None while nobody can verify, so nobody is called unverified."""
    return id_verified(user) if is_enabled() else None


async def _lock_member(db: AsyncSession, user_id: UUID) -> User:
    """The member's row, locked, so two submissions can't interleave."""
    result = await db.execute(
        select(User).where(User.id == user_id).with_for_update().execution_options(populate_existing=True)
    )
    return result.scalar_one()


async def get_check(db: AsyncSession, user_id: UUID) -> IdentityCheck | None:
    result = await db.execute(select(IdentityCheck).where(IdentityCheck.user_id == user_id))
    return result.scalar_one_or_none()


async def _start(db: AsyncSession, user_id: UUID, consent_version: str) -> User:
    """Shared gate for a submission. Clears a rejected check, refuses any other."""
    if consent_version != CONSENT_VERSION:
        raise InvalidStateException("This page has been updated. Reload it and read the new wording first.")
    user = await _lock_member(db, user_id)
    if user.verification_level < VerificationLevel.PHONE_EMAIL_VERIFIED:
        raise ForbiddenException("Confirm your phone or email first.")
    check = await get_check(db, user.id)
    if check:
        if check.status == IdentityStatus.APPROVED.value:
            raise InvalidStateException("Your ID is already verified.")
        if check.status == IdentityStatus.PENDING.value:
            raise InvalidStateException("Your ID is already waiting for review.")
        await db.delete(check)
        await db.flush()
    return user


async def _aadhaar_in_use(db: AsyncSession, user_id: UUID, details: aadhaar_qr.AadhaarDetails) -> bool:
    """Whether another account already used an Aadhaar with these digits and this name."""
    rows = await db.execute(
        select(User.name)
        .join(IdentityCheck, IdentityCheck.user_id == User.id)
        .where(IdentityCheck.last4 == details.last4, User.id != user_id)
    )
    return any(names_match(name, details.name) for name in rows.scalars())


async def verify_aadhaar(db: AsyncSession, user_id: UUID, qr_data: str, consent_version: str) -> IdentityCheck:
    """Approve on the spot when UIDAI's signature, the name and the age all check out.

    Nothing is saved when any of them fails.
    """
    if not aadhaar_available():
        raise NotFoundException("Aadhaar verification is not available")
    user = await _start(db, user_id, consent_version)
    details = aadhaar_qr.read_verified(qr_data)
    adult = aadhaar_qr.is_adult(details.dob, datetime.now(_INDIA).date())
    if adult is None:
        raise ValidationException("This Aadhaar doesn't show a full date of birth. Please choose another ID.")
    if not adult:
        raise ForbiddenException(UNDER_18_MESSAGE)
    if not names_match(user.name, details.name):
        raise ValidationException(NAME_MISMATCH)
    if await _aadhaar_in_use(db, user.id, details):
        raise InvalidStateException("This Aadhaar is already used on another account. Please choose another ID.")

    now = datetime.now(UTC)
    check = IdentityCheck(
        user_id=user.id,
        id_type=IdType.AADHAAR.value,
        status=IdentityStatus.APPROVED.value,
        last4=details.last4,
        consent_version=consent_version,
        consented_at=now,
        decided_at=now,
    )
    db.add(check)
    user.verification_level = max(user.verification_level, VerificationLevel.ID_VERIFIED.value)
    await db.flush()
    return check


def _decode_jpeg(image_base64: str) -> bytes:
    try:
        image = base64.b64decode(image_base64, validate=True)
    except (binascii.Error, ValueError):
        raise ValidationException("The picture didn't arrive properly. Please try again.") from None
    if not (image.startswith(b"\xff\xd8\xff") and image.endswith(b"\xff\xd9")):
        raise ValidationException("The picture must be a JPEG.")
    if len(image) > _MAX_IMAGE_BYTES:
        raise ValidationException("The picture is too large.")
    return image


async def submit_other_id(
    db: AsyncSession, user_id: UUID, id_type: str, image_base64: str, consent_version: str
) -> IdentityCheck:
    """Store the covered picture privately and queue it for an admin."""
    image = _decode_jpeg(image_base64)
    user = await _start(db, user_id, consent_version)
    key = f"identity/{user.id}/{uuid4()}.jpg"
    check = IdentityCheck(
        user_id=user.id,
        id_type=IdType(id_type).value,
        status=IdentityStatus.PENDING.value,
        object_key=key,
        consent_version=consent_version,
        consented_at=datetime.now(UTC),
    )
    db.add(check)
    await db.flush()
    await upload_service.put_identity_file(key, image)
    return check


async def withdraw(db: AsyncSession, user_id: UUID) -> datetime:
    """Take consent back: the file, the check and the badge all go.

    The log of who opened a picture stays; it says nothing about the ID.

    Works even while the feature is off. Returns when it was done.
    """
    user = await _lock_member(db, user_id)
    check = await get_check(db, user.id)
    if not check:
        raise NotFoundException("There is no ID check to remove")
    if check.object_key:
        await upload_service.delete_identity_file(check.object_key)
    await db.delete(check)
    user.verification_level = min(user.verification_level, VerificationLevel.PHONE_EMAIL_VERIFIED.value)
    await db.flush()
    return datetime.now(UTC)


async def forget_approval(db: AsyncSession, user: User) -> None:
    """Drop the badge when a verified member changes their name: it vouched for the old one."""
    check = await get_check(db, user.id)
    if check and check.status == IdentityStatus.APPROVED.value:
        await db.delete(check)
    user.verification_level = min(user.verification_level, VerificationLevel.PHONE_EMAIL_VERIFIED.value)


# Review ---------------------------------------------------------------------


def _require_reviewer(reviewer: User) -> None:
    if not any(role.value in reviewer.roles for role in REVIEWER_ROLES):
        raise ForbiddenException("Only admins can review IDs")


async def pending(db: AsyncSession, reviewer: User, limit: int) -> tuple[list[tuple[IdentityCheck, User]], int]:
    """IDs waiting, oldest first, and how many there are."""
    _require_reviewer(reviewer)
    waiting = (IdentityCheck.status == IdentityStatus.PENDING.value, User.deleted_at.is_(None))
    joined = select(IdentityCheck, User).join(User, IdentityCheck.user_id == User.id).where(*waiting)
    rows = await db.execute(joined.order_by(IdentityCheck.consented_at).limit(limit))
    total = await db.scalar(select(func.count()).select_from(joined.subquery()))
    return [(check, user) for check, user in rows.all()], total or 0


async def _pending_check(db: AsyncSession, reviewer: User, check_id: UUID) -> IdentityCheck:
    _require_reviewer(reviewer)
    check = (
        await db.execute(select(IdentityCheck).where(IdentityCheck.id == check_id).with_for_update())
    ).scalar_one_or_none()
    if not check:
        raise NotFoundException("This ID is no longer here")
    if check.user_id == reviewer.id:
        raise ForbiddenException("You can't review your own ID")
    if check.status != IdentityStatus.PENDING.value or not check.object_key:
        raise InvalidStateException("This ID has already been decided")
    return check


async def record_open(db: AsyncSession, reviewer: User, check_id: UUID) -> str:
    """Note who is opening the picture. The caller commits before reading the file."""
    check = await _pending_check(db, reviewer, check_id)
    db.add(IdentityFileOpen(check_id=check.id, member_id=check.user_id, opened_by=reviewer.id))
    await db.flush()
    assert check.object_key  # _pending_check refuses a check with no file
    return check.object_key


async def decide(
    db: AsyncSession, reviewer: User, check_id: UUID, approve: bool, reason: RejectReason | None
) -> IdentityCheck:
    """Approve or reject, and delete the picture first: no decision while the file remains."""
    if approve == (reason is not None):
        raise ValidationException("Give a reason to reject, and none to approve")
    check = await _pending_check(db, reviewer, check_id)
    if approve:
        opened = await db.scalar(
            select(func.count())
            .select_from(IdentityFileOpen)
            .where(IdentityFileOpen.check_id == check.id, IdentityFileOpen.opened_by == reviewer.id)
        )
        if not opened:
            raise InvalidStateException("Open the picture before you approve it")
    assert check.object_key
    await upload_service.delete_identity_file(check.object_key)
    check.object_key = None
    check.status = (IdentityStatus.APPROVED if approve else IdentityStatus.REJECTED).value
    check.reject_reason = reason.value if reason else None
    check.decided_by = reviewer.id
    check.decided_at = datetime.now(UTC)
    if approve:
        user = await _lock_member(db, check.user_id)
        user.verification_level = max(user.verification_level, VerificationLevel.ID_VERIFIED.value)
    await db.flush()
    return check
