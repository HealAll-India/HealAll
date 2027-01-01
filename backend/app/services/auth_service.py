"""Authentication service."""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.constants import OTP_EXPIRY_MINUTES, OTP_MAX_ATTEMPTS, UserRole, VerificationLevel
from app.core.exceptions import (
    DuplicateException,
    ExpiredException,
    InvalidOTPException,
    NotFoundException,
    RateLimitException,
    UnauthenticatedException,
    ValidationException,
)
from app.core.security import (
    create_access_token,
    create_refresh_token,
    generate_otp,
    hash_otp,
    hash_token,
    verify_otp,
)
from app.models.user import OTPAttempt, RefreshToken, User
from app.models.whatsapp import WhatsAppCheck
from app.schemas.auth import SignupRequest
from app.services import account_status, usage_service

settings = get_settings()


async def check_phone_exists(db: AsyncSession, phone: str) -> bool:
    """Check if phone number already exists."""
    result = await db.execute(select(User).where(User.phone == phone, User.deleted_at.is_(None)))
    return result.scalar_one_or_none() is not None


async def check_email_exists(db: AsyncSession, email: str) -> bool:
    """Check if email already exists."""
    result = await db.execute(select(User).where(User.email == email, User.deleted_at.is_(None)))
    return result.scalar_one_or_none() is not None


async def get_user_by_email(db: AsyncSession, email: str) -> User | None:
    """Find an active user by email."""
    result = await db.execute(select(User).where(User.email == email, User.deleted_at.is_(None)))
    return result.scalar_one_or_none()


async def create_user(db: AsyncSession, signup_data: SignupRequest) -> User:
    """Create a new user."""
    # Check for duplicates
    if await check_phone_exists(db, signup_data.phone):
        raise DuplicateException("Phone number already registered")

    if await check_email_exists(db, signup_data.email):
        raise DuplicateException("Email already registered")

    # Create user
    user = User(
        name=signup_data.name,
        phone=signup_data.phone,
        email=signup_data.email,
        city=signup_data.city,
        age_range=signup_data.age_range.value,
        roles=[role.value for role in signup_data.roles],
        verification_level=VerificationLevel.UNVERIFIED,
        joined_without_invite=signup_data.invite_code is None,
    )

    db.add(user)
    await db.flush()
    await db.refresh(user)

    return user


async def delete_old_codes(db: AsyncSession) -> None:
    """Delete every code record, emailed or WhatsApp, the hourly limits no longer need.

    Runs when anyone asks for a code or signs in, as no worker is deployed to do
    it on a schedule. The privacy policy says so. Rows another request is
    deleting are skipped, not waited for.
    """
    hour_ago = datetime.now(UTC) - timedelta(hours=1)
    for record in (OTPAttempt, WhatsAppCheck):
        old = select(record.id).where(record.created_at < hour_ago).with_for_update(skip_locked=True)
        await db.execute(delete(record).where(record.id.in_(old)).execution_options(synchronize_session=False))


def review_code_for(user: User) -> str | None:
    """The fixed sign-in code for the app store reviewers' account, or None.

    Only for the one address in REVIEW_LOGIN_EMAIL, and never for an account
    with a staff role. The code goes through the same one-time record as any
    other, so it expires, allows OTP_MAX_ATTEMPTS guesses, and can be asked for
    five times an hour: at most 25 guesses an hour against a million codes.
    """
    if not settings.REVIEW_LOGIN_EMAIL or not settings.REVIEW_LOGIN_CODE:
        return None
    if user.email.lower() != settings.REVIEW_LOGIN_EMAIL.strip().lower():
        return None
    if not set(user.roles) <= {UserRole.HELPER.value, UserRole.HELP_SEEKER.value}:
        return None
    return settings.REVIEW_LOGIN_CODE


async def create_otp(
    db: AsyncSession,
    phone_or_email: str,
    purpose: str = "signup",
    code: str | None = None,
    emailed: bool = True,
) -> tuple[str, OTPAttempt]:
    """Create a new OTP for verification: random, unless ``code`` fixes it.

    With ``emailed=False`` nobody gets the code. It is only there so that an
    address without an account has the same limits and answers as any other.
    """
    await delete_old_codes(db)

    # Check rate limit
    one_hour_ago = datetime.now(UTC) - timedelta(hours=1)
    result = await db.execute(
        select(OTPAttempt).where(
            OTPAttempt.phone_or_email == phone_or_email,
            OTPAttempt.created_at >= one_hour_ago,
        )
    )
    recent_attempts = result.scalars().all()

    if len(recent_attempts) >= 5:  # OTP_RATE_LIMIT_PER_HOUR
        raise RateLimitException("Too many OTP requests. Please try again in an hour.")

    # Generate OTP
    otp_plain = code or generate_otp()
    otp_hashed = hash_otp(phone_or_email, otp_plain)

    # Create OTP attempt
    otp_attempt = OTPAttempt(
        phone_or_email=phone_or_email,
        otp_hash=otp_hashed,
        purpose=purpose,
        expires_at=datetime.now(UTC) + timedelta(minutes=OTP_EXPIRY_MINUTES),
    )

    db.add(otp_attempt)
    await db.flush()
    if emailed:
        await usage_service.record_code_email(db, phone_or_email)
    await db.refresh(otp_attempt)

    return otp_plain, otp_attempt


async def forget_codes(db: AsyncSession, address: str) -> None:
    """Start an address's hourly limit again, for someone who asked for codes before they had an account."""
    await db.execute(
        delete(OTPAttempt).where(OTPAttempt.phone_or_email == address).execution_options(synchronize_session=False)
    )


async def verify_otp_code(
    db: AsyncSession,
    phone_or_email: str,
    otp_code: str,
) -> OTPAttempt:
    """Verify an OTP code."""
    # Get latest OTP for this phone/email
    result = await db.execute(
        select(OTPAttempt)
        .where(
            OTPAttempt.phone_or_email == phone_or_email,
            OTPAttempt.verified_at.is_(None),
        )
        .order_by(OTPAttempt.created_at.desc())
        .limit(1)
    )
    otp_attempt = result.scalar_one_or_none()

    if not otp_attempt:
        raise NotFoundException("No OTP found for this phone/email")

    if otp_attempt.is_expired:
        raise ExpiredException("OTP has expired. Please request a new one.")

    # Reserve this guess atomically before checking it, so parallel requests
    # cannot each read the same count and all slip under the limit. A code
    # another request used in the meantime no longer matches.
    reserved = await db.execute(
        update(OTPAttempt)
        .where(
            OTPAttempt.id == otp_attempt.id,
            OTPAttempt.attempts < OTP_MAX_ATTEMPTS,
            OTPAttempt.verified_at.is_(None),
        )
        .values(attempts=OTPAttempt.attempts + 1)
        .returning(OTPAttempt.attempts)
        .execution_options(synchronize_session=False)
    )
    attempts_used = reserved.scalar_one_or_none()
    if attempts_used is None:
        raise ValidationException("Maximum OTP attempts exceeded. Please request a new one.")
    otp_attempt.attempts = attempts_used

    if not verify_otp(phone_or_email, otp_code, otp_attempt.otp_hash):
        # InvalidOTPException tells the route to commit the spent guess before
        # the error response; get_db would otherwise roll it back.
        raise InvalidOTPException(f"Invalid OTP. {OTP_MAX_ATTEMPTS - attempts_used} attempts remaining.")

    # The privacy policy says codes are deleted after use. The row stays for up
    # to an hour without its code, so using one doesn't reset the hourly limit.
    # Older unused codes for the same address go too: they must not still work.
    await db.execute(
        update(OTPAttempt)
        .where(OTPAttempt.phone_or_email == phone_or_email, OTPAttempt.verified_at.is_(None))
        .values(otp_hash="", verified_at=datetime.now(UTC))
        .execution_options(synchronize_session=False)
    )
    await db.refresh(otp_attempt)

    return otp_attempt


async def mark_phone_verified(db: AsyncSession, user: User) -> User:
    """Mark user's phone as verified."""
    user.phone_verified = True
    if user.email_verified:
        # Never take an ID badge away here.
        user.verification_level = max(user.verification_level or 0, VerificationLevel.PHONE_EMAIL_VERIFIED.value)
    await db.flush()
    await db.refresh(user)
    return user


async def mark_email_verified(db: AsyncSession, user: User) -> User:
    """Mark user's email as verified."""
    user.email_verified = True
    if user.phone_verified:
        # Never take an ID badge away here.
        user.verification_level = max(user.verification_level or 0, VerificationLevel.PHONE_EMAIL_VERIFIED.value)
    await db.flush()
    await db.refresh(user)
    return user


async def get_user_by_phone_or_email(db: AsyncSession, phone_or_email: str) -> User:
    """Get user by phone or email."""
    # Try phone first (assuming it starts with +)
    if phone_or_email.startswith("+"):
        result = await db.execute(select(User).where(User.phone == phone_or_email, User.deleted_at.is_(None)))
    else:
        result = await db.execute(select(User).where(User.email == phone_or_email, User.deleted_at.is_(None)))

    user = result.scalar_one_or_none()
    if not user:
        raise NotFoundException("User not found")

    return user


async def create_tokens(db: AsyncSession, user: User) -> tuple[str, str]:
    """Create access and refresh tokens for a new sign-in session."""
    if account_status.lift_finished_suspension(user):
        await db.flush()
    if not user.is_active:
        # Same rule as get_current_user: a suspended account gets no session.
        raise UnauthenticatedException("This account is suspended.")
    await delete_old_codes(db)
    # The refresh token's family names this sign-in; access tokens carry it as `sid`.
    session_id = uuid4()
    access_token = create_access_token(
        subject=str(user.id),
        roles=user.roles,
        verification_level=user.verification_level,
        session_id=str(session_id),
    )

    # Create refresh token
    refresh_token_value = create_refresh_token()
    refresh_token_hash = hash_token(refresh_token_value)

    refresh_token = RefreshToken(
        user_id=user.id,
        token_hash=refresh_token_hash,
        family_id=session_id,
        expires_at=datetime.now(UTC) + timedelta(days=settings.JWT_REFRESH_TOKEN_EXPIRE_DAYS),
    )

    db.add(refresh_token)
    await db.flush()
    await usage_service.record_active(db, user)

    return access_token, refresh_token_value


async def verify_refresh_token(db: AsyncSession, token: str) -> RefreshToken:
    """Verify a refresh token."""
    token_hash = hash_token(token)

    result = await db.execute(
        select(RefreshToken).where(
            RefreshToken.token_hash == token_hash,
            RefreshToken.revoked_at.is_(None),
        )
    )
    refresh_token = result.scalar_one_or_none()

    if not refresh_token:
        raise UnauthenticatedException("Invalid refresh token")

    if refresh_token.is_expired:
        raise ExpiredException("Refresh token has expired")

    return refresh_token


async def get_active_user(db: AsyncSession, user_id: UUID) -> User:
    """Load a member whose session may continue (same checks as get_current_user)."""
    result = await db.execute(select(User).where(User.id == user_id, User.deleted_at.is_(None)))
    user = result.scalar_one_or_none()
    if user and account_status.lift_finished_suspension(user):
        await db.flush()
    if not user or not user.is_active:
        raise UnauthenticatedException("Your session has ended. Please sign in again.")
    return user


async def revoke_refresh_token(db: AsyncSession, refresh_token: RefreshToken) -> None:
    """Revoke a refresh token."""
    refresh_token.revoked_at = datetime.now(UTC)
    await db.flush()


async def revoke_all_user_tokens(db: AsyncSession, user_id: UUID) -> None:
    """Revoke all refresh tokens for a user."""
    result = await db.execute(
        select(RefreshToken).where(
            RefreshToken.user_id == user_id,
            RefreshToken.revoked_at.is_(None),
        )
    )
    tokens = result.scalars().all()

    for token in tokens:
        token.revoked_at = datetime.now(UTC)

    await db.flush()
