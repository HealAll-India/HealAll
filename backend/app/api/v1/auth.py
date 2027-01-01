"""Authentication endpoints."""

import asyncio
import time
from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Cookie, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.after_response import after_response, runs_on_lambda
from app.core.config import get_settings
from app.core.exceptions import (
    DuplicateException,
    EmailNotSentException,
    InvalidOTPException,
    NotFoundException,
    UnauthenticatedException,
)
from app.core.limiter import client_ip, limiter
from app.core.security import create_access_token
from app.db.session import get_db
from app.models.user import User
from app.schemas.auth import (
    LoginRequest,
    ResendOTPRequest,
    ResendOTPResponse,
    SignupRequest,
    SignupResponse,
    TokenResponse,
    UserInfo,
    VerifyOTPRequest,
    VerifyOTPResponse,
)
from app.services import auth_service, invite_service, notification_service, signup_service, usage_service
from app.services.notification_service import SendOutcome

# Celery tasks available for when worker service is deployed on Railway:
# from app.worker.tasks import send_otp_email as celery_send_otp_email

settings = get_settings()
router = APIRouter(prefix="/auth", tags=["auth"])

REFRESH_COOKIE = "healall_refresh"
SIGNUP_OTP_SENT = "OTP sent to your email. Please verify to continue."
# On Lambda a code is emailed before the answer. There, every answer that says a
# code was sent takes at least this long, so a quick one doesn't tell that none was.
CODE_ANSWER_SECONDS = 2.0


def _set_refresh_cookie(response: Response, refresh_token: str) -> None:
    """Keep the refresh token in an httpOnly cookie the page's JavaScript can't read."""
    response.set_cookie(
        key=REFRESH_COOKIE,
        value=refresh_token,
        httponly=True,
        secure=not settings.APP_DEBUG,  # True in production
        samesite="lax",
        max_age=settings.JWT_REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
    )


async def _check_otp(db: AsyncSession, typed: str, otp_code: str) -> User:
    """Verify an OTP and return whose it is, keeping a wrong guess on the attempt counter.

    get_db rolls back when a route raises, which would also undo the counter
    increment and leave OTP_MAX_ATTEMPTS unenforced. So a wrong guess is
    committed before its error goes back.
    """
    user = await auth_service.get_user_by_email(db, typed)
    try:
        await auth_service.verify_otp_code(db, auth_service.code_address(user, typed), otp_code)
    except InvalidOTPException:
        await db.commit()
        raise
    if user is None:
        raise NotFoundException("User not found")
    return user


async def _wait_as_if_emailed(started: float) -> None:
    if runs_on_lambda():
        await asyncio.sleep(max(0.0, started + CODE_ANSWER_SECONDS - time.monotonic()))


async def _email_code[**P](
    started: float,
    background_tasks: BackgroundTasks,
    send: Callable[P, Awaitable[SendOutcome]],
    *args: P.args,
    **kwargs: P.kwargs,
) -> None:
    """Email a code, and raise if it certainly didn't go out. Call it after the commit.

    Only on Lambda, where the email goes before the answer, is that known in time.
    """
    outcome: SendOutcome | None = None

    async def send_and_note() -> None:
        nonlocal outcome
        outcome = await send(*args, **kwargs)

    await after_response(background_tasks, send_and_note)
    if outcome is SendOutcome.REFUSED:
        raise EmailNotSentException()
    await _wait_as_if_emailed(started)


def _ensure_email_works() -> None:
    if notification_service.email_is_down():
        raise EmailNotSentException()


def _user_info(user: User) -> UserInfo:
    """The signed-in member as returned with a token."""
    return UserInfo(
        id=user.id,
        name=user.name,
        email=user.email,
        phone=user.phone,
        city=user.city,
        age_range=user.age_range,
        roles=user.roles,
        verification_level=user.verification_level,
        avatar_url=user.avatar_url,
        needs_invite=user.joined_without_invite,
    )


@router.post("/signup", response_model=SignupResponse, status_code=status.HTTP_201_CREATED)
@limiter.limit("5/hour")
async def signup(
    request: Request,
    signup_data: SignupRequest,
    background_tasks: BackgroundTasks,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> SignupResponse:
    """
    Register a new user. Sends OTP to email for verification.

    Requires a valid invite code unless a head admin has opened sign-up.
    """
    started = time.monotonic()
    _ensure_email_works()
    # Check this first so the steps below can't be used without an invite to
    # probe which emails and phone numbers have accounts.
    await signup_service.check_may_sign_up(db, signup_data.invite_code, signup_data.bot_check_token, client_ip(request))
    # Without an invite anyone can call this, so every answer below must look
    # the same whether or not the email or phone number has an account.
    without_invite = signup_data.invite_code is None

    existing_user = await auth_service.get_user_by_email(db, signup_data.email)
    if existing_user:
        # Send a sign-in code to the account's own inbox, and answer exactly as
        # a fresh signup would, so the response doesn't reveal the account.
        email_otp, _ = await auth_service.create_otp(db, existing_user.email, purpose="login")
        await db.commit()

        await _email_code(
            started, background_tasks, notification_service.send_otp_email, existing_user.email, email_otp, "login"
        )
        return SignupResponse(
            id=None,
            name=signup_data.name,
            verification_level=0,
            pending_verification=["email"],
            message=SIGNUP_OTP_SENT,
        )

    if without_invite and await auth_service.check_phone_exists(db, signup_data.phone):
        # Say so only in the inbox they typed. The unused code keeps the
        # per-address send limit, and /verify-otp, the same as a fresh signup.
        await auth_service.create_otp(db, signup_data.email, purpose="signup")
        await db.commit()
        await _email_code(started, background_tasks, notification_service.send_signup_help_email, signup_data.email)
        return SignupResponse(
            id=None,
            name=signup_data.name,
            verification_level=0,
            pending_verification=["email"],
            message=SIGNUP_OTP_SENT,
        )

    if await auth_service.check_phone_exists(db, signup_data.phone):
        # Keep this as a hard duplicate: SMS login is not active yet, and a
        # phone collision may be another person's account. Only reachable
        # with a valid invite code.
        raise DuplicateException("Phone number already registered")

    if signup_data.invite_code:
        await invite_service.validate_and_use_invite(db, signup_data.invite_code)
        # Trying to sign in first must not use up the codes they need to join.
        await auth_service.forget_codes(db, signup_data.email)
    user = await auth_service.create_user(db, signup_data)

    # HealAll doesn't send codes by text message, so the phone number is kept
    # as a contact detail and counted as checked; the email code verifies.
    user = await auth_service.mark_phone_verified(db, user)

    email_otp, _ = await auth_service.create_otp(db, user.email, purpose="signup")

    await db.commit()

    # Send email OTP in background (switch to celery_send_otp_email.delay() when worker deployed)
    await _email_code(started, background_tasks, notification_service.send_otp_email, user.email, email_otp, "signup")

    pending = []
    if not user.email_verified:
        pending.append("email")

    return SignupResponse(
        id=None if without_invite else user.id,
        name=user.name,
        verification_level=user.verification_level,
        pending_verification=pending,
        message=SIGNUP_OTP_SENT,
    )


@router.post("/verify-otp", response_model=VerifyOTPResponse)
@limiter.limit("10/minute")
async def verify_otp(
    request: Request,
    verify_data: VerifyOTPRequest,
    response: Response,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VerifyOTPResponse:
    """
    Verify an emailed code.

    Once the email is verified, the member reaches verification level 1.
    """
    user = await _check_otp(db, verify_data.phone_or_email, verify_data.otp_code)

    # Codes only go by email, so this verifies the email address.
    user = await auth_service.mark_email_verified(db, user)

    # Auto-login: issue tokens when user reaches full verification (level >= 1)
    access_token = None
    refresh_token = None
    if user.verification_level >= 1:
        access_token, refresh_token = await auth_service.create_tokens(db, user)

    await db.commit()

    resp = VerifyOTPResponse(
        verified=True,
        verification_level=user.verification_level,
        message="Email verified successfully!",
    )

    if access_token:
        resp.access_token = access_token
        resp.expires_in = settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES * 60
        resp.user = _user_info(user)
    if refresh_token:
        _set_refresh_cookie(response, refresh_token)

    return resp


@router.post("/resend-otp", response_model=ResendOTPResponse)
@limiter.limit("5/hour")
async def resend_otp(
    request: Request,
    resend_data: ResendOTPRequest,
    background_tasks: BackgroundTasks,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ResendOTPResponse:
    """
    Send a sign-in code to an email address.

    Rate limited to 5 requests per hour.
    """
    started = time.monotonic()
    _ensure_email_works()
    # Only send to addresses that belong to an account, so this endpoint can't
    # be used to mail strangers. All else is the same either way, down to a code
    # that nobody gets, so that no answer from here, /token or /verify-otp tells
    # which addresses have accounts.
    user = await auth_service.get_user_by_email(db, resend_data.phone_or_email)
    address = auth_service.code_address(user, resend_data.phone_or_email)
    code = auth_service.review_code_for(user) if user else None
    otp, _ = await auth_service.create_otp(db, address, purpose="login", code=code, emailed=user is not None)
    await db.commit()
    if user is not None:
        await _email_code(started, background_tasks, notification_service.send_otp_email, address, otp, "login")
    else:
        await _wait_as_if_emailed(started)

    return ResendOTPResponse(message="OTP sent to email")


@router.post("/token", response_model=TokenResponse)
@limiter.limit("10/minute")
async def login(
    request: Request,
    login_data: LoginRequest,
    response: Response,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TokenResponse:
    """
    Sign in with an emailed code.

    Returns access token and sets refresh token in httpOnly cookie.
    """
    user = await _check_otp(db, login_data.phone_or_email, login_data.otp_code)
    if not user.email_verified:
        # The code went to this address, as the one at sign-up did.
        user = await auth_service.mark_email_verified(db, user)

    # Create tokens
    access_token, refresh_token = await auth_service.create_tokens(db, user)

    _set_refresh_cookie(response, refresh_token)

    await db.commit()

    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in=settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=_user_info(user),
    )


@router.post("/refresh", response_model=TokenResponse)
@limiter.limit("30/minute")
async def refresh(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    healall_refresh: Annotated[str | None, Cookie()] = None,
) -> TokenResponse:
    """
    Swap the httpOnly refresh cookie for a new access token.

    The refresh token isn't rotated, so two open tabs can't sign each other
    out; logout revokes it. The new access token keeps the sign-in's `sid`.
    """
    if not healall_refresh:
        raise UnauthenticatedException("Your session has ended. Please sign in again.")
    stored = await auth_service.verify_refresh_token(db, healall_refresh)
    user = await auth_service.get_active_user(db, stored.user_id)
    if await usage_service.record_active(db, user):
        await db.commit()

    return TokenResponse(
        access_token=create_access_token(
            subject=str(user.id),
            roles=user.roles,
            verification_level=user.verification_level,
            session_id=str(stored.family_id),
        ),
        token_type="bearer",
        expires_in=settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=_user_info(user),
    )


@router.post("/logout")
async def logout(
    response: Response,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> dict[str, str]:
    """
    Logout current user.

    Revokes all refresh tokens and clears cookie.
    """
    await auth_service.revoke_all_user_tokens(db, current_user.id)
    await db.commit()

    # Clear refresh token cookie
    response.delete_cookie(key=REFRESH_COOKIE)

    return {"message": "Logged out successfully"}
