"""Application constants and enums."""

from enum import Enum


class VerificationLevel(int, Enum):
    """User verification levels."""

    UNVERIFIED = 0  # Not verified
    PHONE_EMAIL_VERIFIED = 1  # Phone + email verified
    ID_VERIFIED = 2  # Government ID checked (Aadhaar QR or another ID)
    REQUEST_VERIFIED = 3  # Has verified help requests (deprecated - not used)


class UserRole(str, Enum):
    """User roles in the system."""

    HELP_SEEKER = "help_seeker"
    HELPER = "helper"
    CASE_VERIFIER = "case_verifier"
    CASE_OWNER = "case_owner"
    MODERATOR = "moderator"
    ADMIN = "admin"
    HEAD_ADMIN = "head_admin"


class MemberTag(str, Enum):
    """A word members choose about themselves. HealAll checks none of them.

    A fixed list, so a tag can't pose as something HealAll vouches for: never
    add a team role (admin, verifier, moderator), a profession people would
    trust with their health, money or law (doctor, lawyer), or one that says
    someone needs help.
    """

    HERE_TO_HELP = "here_to_help"
    COMMUNITY_VOLUNTEER = "community_volunteer"
    STUDENT = "student"
    WORKING_PROFESSIONAL = "working_professional"
    BUSINESS_OWNER = "business_owner"
    HOMEMAKER = "homemaker"
    ARTIST = "artist"
    RETIRED = "retired"


class AgeRange(str, Enum):
    """Age range options.

    HealAll is for people 18 and over. TEEN stays only so accounts made before
    that rule still load; new sign-ups and profile edits can't choose it (see
    ``reject_under_18``).
    """

    TEEN = "13-17"
    YOUNG_ADULT = "18-24"
    ADULT = "25-34"
    MIDDLE_AGED = "35-44"
    SENIOR = "45+"


MINIMUM_AGE = 18
UNDER_18_MESSAGE = "HealAll is for people 18 and over."


def reject_under_18(value: AgeRange | None) -> AgeRange | None:
    """Refuse the under-18 age range on sign-up and profile edits."""
    if value == AgeRange.TEEN:
        raise ValueError(UNDER_18_MESSAGE)
    return value


# OTP Configuration
OTP_LENGTH = 6
OTP_EXPIRY_MINUTES = 10
OTP_MAX_ATTEMPTS = 5
OTP_RATE_LIMIT_PER_HOUR = 5

# Invite Code Configuration
INVITE_CODE_PREFIX = "HEAL-"
INVITE_CODE_LENGTH = 8  # After prefix
