"""What a member's moderation status lets them do, decided in one place.

The status lives in two columns on ``users``:

- Active, no end time: a normal member.
- Active with ``suspended_until`` in the future: restricted. They can sign in and
  read, but can't post, comment, message or offer help until then.
- Inactive with ``suspended_until``: suspended until that time, then active again
  by itself.
- Inactive with no end time: banned. Nothing here ever lifts a ban.
"""

import re
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from starlette.routing import compile_path

from app.models.user import User

# Writes a restricted member can't make. Everything else, such as reading, signing
# out, reporting, blocking and deleting their own things, stays open.
RESTRICTED_WRITES: tuple[tuple[str, str], ...] = (
    ("POST", "/v1/posts"),
    ("PATCH", "/v1/posts/{post_id}"),
    ("POST", "/v1/posts/{post_id}/submit"),
    ("POST", "/v1/posts/{post_id}/comments"),
    ("POST", "/v1/uploads/post-attachment"),
    ("POST", "/v1/messages/request-consent"),
    ("POST", "/v1/messages/consent/{request_id}/accept"),
    ("POST", "/v1/messages/conversations/{conversation_id}"),
    ("POST", "/v1/cases/{case_id}/helpers"),
    ("POST", "/v1/cases/{case_id}/notes"),
    ("POST", "/v1/community-verification/{post_id}/vote"),
)

_RESTRICTED_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (method, compile_path(path)[0]) for method, path in RESTRICTED_WRITES
)

_INDIA = ZoneInfo("Asia/Kolkata")


def _aware(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def is_banned(user: User) -> bool:
    return not user.is_active and user.suspended_until is None


def lift_finished_suspension(user: User, now: datetime | None = None) -> bool:
    """Turn a timed suspension off once its end time has passed. Never touches a ban."""
    if user.is_active or user.suspended_until is None:
        return False
    if _aware(user.suspended_until) > (now or datetime.now(UTC)):
        return False
    user.is_active = True
    user.suspended_until = None
    return True


def restricted_until(user: User, now: datetime | None = None) -> datetime | None:
    """The end of a restriction still running, or None."""
    if not user.is_active or user.suspended_until is None:
        return None
    until = _aware(user.suspended_until)
    return until if until > (now or datetime.now(UTC)) else None


def is_restricted_write(method: str, path: str) -> bool:
    method = method.upper()
    return any(m == method and pattern.match(path) for m, pattern in _RESTRICTED_PATTERNS)


def restriction_message(until: datetime) -> str:
    local = _aware(until).astimezone(_INDIA)
    when = f"{local.day} {local:%b %Y}, {local:%I:%M %p}".replace(" 0", " ") + " IST"
    return (
        f"Your account is restricted until {when}. "
        "You can still sign in and read, but you can't post, comment, message or offer help until then."
    )
