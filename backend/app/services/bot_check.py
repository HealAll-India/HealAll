"""Cloudflare Turnstile, which tells people from scripts on open sign-up."""

import logging

import httpx

from app.core.config import get_settings
from app.core.exceptions import ValidationException

logger = logging.getLogger(__name__)

SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
NOT_PASSED = "We couldn't check that you're a person. Please try again."


def site_key() -> str | None:
    """The public key the sign-up form needs, or None while the check is off."""
    settings = get_settings()
    return settings.TURNSTILE_SITE_KEY if settings.TURNSTILE_SECRET_KEY else None


async def _siteverify(token: str, visitor_ip: str | None) -> dict:
    data = {"secret": get_settings().TURNSTILE_SECRET_KEY, "response": token}
    if visitor_ip:
        data["remoteip"] = visitor_ip
    async with httpx.AsyncClient(timeout=5.0) as client:
        response = await client.post(SITEVERIFY_URL, data=data)
        return response.json()


async def require_person(token: str | None, visitor_ip: str | None) -> None:
    """Raise unless Cloudflare says this token came from a person. Off without a secret.

    If Cloudflare can't be reached the answer is no: people with an invite code
    never come through here, so a Cloudflare outage only pauses open sign-up.
    """
    if site_key() is None:
        return
    if not token:
        raise ValidationException(NOT_PASSED)
    try:
        result = await _siteverify(token, visitor_ip)
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("bot check: siteverify failed (%s)", type(exc).__name__)
        raise ValidationException(NOT_PASSED) from exc
    if result.get("success") is not True:
        logger.info("bot check: refused (%s)", result.get("error-codes"))
        raise ValidationException(NOT_PASSED)
