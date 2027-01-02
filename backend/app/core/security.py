"""Security utilities for authentication and authorization."""

import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt

from app.core.config import get_settings
from app.core.constants import UserRole

settings = get_settings()


def keyed_hash(purpose: str, value: str) -> str:
    """HMAC-SHA256 with the app's key. Without the key, which isn't in the database, it says nothing."""
    return hmac.new(settings.APP_SECRET_KEY.encode(), f"{purpose}:{value}".encode(), hashlib.sha256).hexdigest()


def hash_otp(address: str, otp: str) -> str:
    """Hash a sign-in code for one address.

    Keyed, not slow: six digits are only a million tries, so bcrypt would hold
    a thief of the database up for minutes, and every sign-in for 0.3 s.
    """
    return keyed_hash("sign-in-code", f"{address}:{otp}")


def verify_otp(address: str, plain_otp: str, hashed_otp: str) -> bool:
    """Verify a sign-in code against its hash."""
    return hmac.compare_digest(hash_otp(address, plain_otp), hashed_otp)


# JWT tokens
def create_access_token(
    subject: str,
    roles: list[str],
    verification_level: int,
    expires_delta: timedelta | None = None,
    session_id: str | None = None,
) -> str:
    """Create a JWT access token.

    ``session_id`` names the sign-in the token belongs to (its refresh
    token's family) as the ``sid`` claim. A renewal keeps it and a new sign-in
    gets a new one, so the frontend can tell a late renewal for an earlier
    session from one for the session it has now.
    """
    if expires_delta:
        expire = datetime.now(UTC) + expires_delta
    else:
        expire = datetime.now(UTC) + timedelta(minutes=settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES)

    to_encode: dict[str, Any] = {
        "sub": subject,
        "roles": roles,
        "verification_level": verification_level,
        "exp": expire,
        "iat": datetime.now(UTC),
    }
    if session_id is not None:
        to_encode["sid"] = session_id

    encoded_jwt = jwt.encode(to_encode, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return encoded_jwt


def hash_token(token: str) -> str:
    """SHA-256 lookup hash for a high-entropy random token (refresh tokens).

    The same token always gives the same hash, so it can be looked up, and a
    256-bit random value can't be guessed from it.
    """
    return hashlib.sha256(token.encode()).hexdigest()


def create_refresh_token() -> str:
    """Create a cryptographically secure refresh token."""
    return secrets.token_urlsafe(32)


def decode_access_token(token: str) -> dict[str, Any]:
    """Decode and verify a JWT access token."""
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        return payload
    except jwt.PyJWTError as e:
        raise ValueError(f"Invalid token: {e}") from e


def has_role(user_roles: list[str], required_role: UserRole) -> bool:
    """Check if user has a required role."""
    return required_role.value in user_roles


def has_any_role(user_roles: list[str], required_roles: list[UserRole]) -> bool:
    """Check if user has any of the required roles."""
    return any(role.value in user_roles for role in required_roles)


def generate_otp() -> str:
    """Generate a random 6-digit OTP."""
    from app.core.constants import OTP_LENGTH

    return "".join(str(secrets.randbelow(10)) for _ in range(OTP_LENGTH))


def generate_invite_code() -> str:
    """Generate a unique invite code."""
    from app.core.constants import INVITE_CODE_LENGTH, INVITE_CODE_PREFIX

    code = "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(INVITE_CODE_LENGTH))
    return f"{INVITE_CODE_PREFIX}{code}"
