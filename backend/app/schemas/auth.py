"""Authentication schemas."""

import re
from typing import Annotated
from uuid import UUID

from email_validator import EmailNotValidError, validate_email
from pydantic import AfterValidator, BaseModel, BeforeValidator, EmailStr, Field, field_validator

from app.core.constants import AgeRange, UserRole, reject_under_18

_PHONE_SEPARATORS = re.compile(r"[\s\-().]")


def normalize_phone_or_email(value: str) -> str:
    """Write a typed identifier the way signup stored it.

    Phones become +91XXXXXXXXXX whether typed as "98765 43210", "098765-43210",
    "91 98765 43210" or "+91 98765 43210", since lookups are exact. Emails are
    normalised as signup's EmailStr does, and keep their capitals: see
    ``auth_service.get_user_by_email``.
    """
    value = value.strip()
    if "@" in value:
        try:
            return validate_email(value, check_deliverability=False).normalized
        except EmailNotValidError as exc:
            raise ValueError("Enter a valid email address") from exc
    compact = _PHONE_SEPARATORS.sub("", value)
    if re.fullmatch(r"\+\d{8,15}", compact):
        return compact
    if re.fullmatch(r"\d{10}", compact):
        return f"+91{compact}"
    if re.fullmatch(r"0\d{10}", compact):
        return f"+91{compact[1:]}"
    if re.fullmatch(r"(00)?91\d{10}", compact):
        return f"+91{compact[-10:]}"
    raise ValueError("Enter a 10-digit mobile number or an email address")


PhoneOrEmail = Annotated[str, AfterValidator(normalize_phone_or_email)]

EMAIL_ONLY_MESSAGE = "Codes are sent by email only. Use the email on your HealAll account, or sign in with Google."


def _email_only(value: str) -> str:
    """Sign-in codes go by email only; HealAll doesn't send codes by text message."""
    if "@" not in value:
        raise ValueError(EMAIL_ONLY_MESSAGE)
    return value


# Where a sign-in code goes. The field keeps its old name so apps already out
# there still send it, but only an email address is accepted.
CodeAddress = Annotated[PhoneOrEmail, AfterValidator(_email_only)]


def _blank_to_none(value: object) -> object:
    """An empty invite box means no code."""
    return (value.strip() or None) if isinstance(value, str) else value


# Whether a code is needed is signup_service's decision, not the schema's.
InviteCodeInput = Annotated[
    Annotated[str, Field(min_length=5, max_length=20)] | None,
    BeforeValidator(_blank_to_none),
]


class SignupRequest(BaseModel):
    """Signup request."""

    name: str = Field(..., min_length=2, max_length=120)
    phone: str = Field(..., pattern=r"^\+91\d{10}$")
    # Saved without capitals: nobody remembers later which ones they typed.
    email: Annotated[EmailStr, AfterValidator(str.lower)]
    city: str = Field(..., min_length=2, max_length=100)
    age_range: Annotated[AgeRange, AfterValidator(reject_under_18)]
    invite_code: InviteCodeInput = None
    # From the Turnstile widget; only needed without an invite code.
    bot_check_token: str | None = Field(default=None, max_length=2048)
    roles: list[UserRole] = Field(..., min_length=1)

    @field_validator("roles")
    @classmethod
    def validate_roles(cls, v: list[UserRole]) -> list[UserRole]:
        """Validate that only helper and help_seeker roles are allowed during signup."""
        allowed = {UserRole.HELPER, UserRole.HELP_SEEKER}
        for role in v:
            if role not in allowed:
                raise ValueError("Only 'helper' and 'help_seeker' roles allowed during signup")
        return v


class SignupResponse(BaseModel):
    """Signup response.

    ``id`` is ``None`` when the email already had an account, and for every
    sign-up without an invite code: the response must not reveal who has an
    account.
    """

    id: UUID | None = None
    name: str
    verification_level: int
    pending_verification: list[str]
    message: str


class VerifyOTPRequest(BaseModel):
    """OTP verification request."""

    phone_or_email: CodeAddress
    otp_code: str = Field(..., min_length=6, max_length=6)


class VerifyOTPResponse(BaseModel):
    """OTP verification response.

    When the user becomes fully verified (verification_level >= 1), the response
    also includes access_token + user so the frontend can auto-login without a
    separate /token round-trip.
    """

    verified: bool
    verification_level: int
    message: str
    # Populated only when user is fully verified after this OTP
    access_token: str | None = None
    token_type: str = "bearer"
    expires_in: int | None = None
    user: "UserInfo | None" = None


class ResendOTPRequest(BaseModel):
    """Resend OTP request."""

    phone_or_email: CodeAddress


class ResendOTPResponse(BaseModel):
    """Resend OTP response."""

    message: str


class LoginRequest(BaseModel):
    """Login request."""

    phone_or_email: CodeAddress
    otp_code: str = Field(..., min_length=6, max_length=6)


class TokenResponse(BaseModel):
    """Token response."""

    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: "UserInfo"


class UserInfo(BaseModel):
    """User information in token response."""

    id: UUID
    name: str
    email: str
    phone: str
    city: str
    age_range: str
    roles: list[str]
    verification_level: int
    avatar_url: str | None = None
    # They joined without an invite code, so they can only look around and ask for help.
    needs_invite: bool = False


class GoogleSignupRequest(BaseModel):
    """Google OAuth signup request.

    Frontend sends invite code + Google ID token + phone + profile fields.
    Backend verifies token, creates user, returns JWT immediately.
    """

    invite_code: InviteCodeInput = None
    # From the Turnstile widget; only needed without an invite code.
    bot_check_token: str | None = Field(default=None, max_length=2048)
    id_token: str = Field(..., min_length=10)
    # Server-issued single-use nonce echoed back from the Google ID token.
    # Optional during deploy skew; the route enforces it once present.
    nonce: str | None = Field(default=None, max_length=128)
    phone: str = Field(..., pattern=r"^\+91\d{10}$")
    city: str = Field(..., min_length=2, max_length=100)
    age_range: Annotated[AgeRange, AfterValidator(reject_under_18)]
    roles: list[UserRole] = Field(..., min_length=1)

    @field_validator("roles")
    @classmethod
    def validate_roles(cls, v: list[UserRole]) -> list[UserRole]:
        """Only helper and help_seeker roles allowed during signup."""
        allowed = {UserRole.HELPER, UserRole.HELP_SEEKER}
        for role in v:
            if role not in allowed:
                raise ValueError("Only 'helper' and 'help_seeker' roles allowed during signup")
        return v


class GoogleLoginRequest(BaseModel):
    """Google OAuth login request."""

    id_token: str = Field(..., min_length=10)
    # Server-issued single-use nonce echoed back from the Google ID token.
    nonce: str | None = Field(default=None, max_length=128)


class GoogleNonceResponse(BaseModel):
    """Response for the issue-nonce endpoint."""

    nonce: str


class RefreshTokenRequest(BaseModel):
    """Refresh token request (token comes from httpOnly cookie)."""

    pass


class RevokeTokenRequest(BaseModel):
    """Revoke token request."""

    pass
