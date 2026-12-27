"""iPhone push notifications through Apple's push service (APNs).

Off, and every send a no-op, until all three APNS_* settings are set. Who gets
a notification and what it says is decided in ``push_service``; this module
keeps the iPhones' tokens and delivers.

https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns
"""

from __future__ import annotations

import asyncio
import logging
import time
from datetime import UTC, datetime
from uuid import UUID

import httpx
import jwt
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.push import IOSDevice
from app.models.user import User

logger = logging.getLogger(__name__)

HOSTS = {"production": "https://api.push.apple.com", "sandbox": "https://api.sandbox.push.apple.com"}
MAX_DEVICES_PER_USER = 10
SEND_TIMEOUT_SECONDS = 5.0
TTL_SECONDS = 24 * 60 * 60
# Apple refuses a signing token older than an hour, and refuses new ones made
# more often than every 20 minutes.
_SIGNING_TOKEN_SECONDS = 50 * 60
# Apple's reasons for a token that will never work again.
_DEAD_REASONS = {"BadDeviceToken", "DeviceTokenNotForTopic", "Unregistered"}

_signing_token: tuple[float, str] | None = None


async def save_device(db: AsyncSession, user: User, token: str, environment: str) -> None:
    """Upsert this iPhone for ``user``, moving it from anyone else, and keep only the newest few."""
    values = {"user_id": user.id, "environment": environment}
    stmt = insert(IOSDevice).values(token=token, **values)
    await db.execute(
        stmt.on_conflict_do_update(
            index_elements=[IOSDevice.token], set_={**values, "created_at": func.now(), "last_success_at": None}
        )
    )
    stale = (
        select(IOSDevice.id)
        .where(IOSDevice.user_id == user.id)
        .order_by(IOSDevice.created_at.desc(), IOSDevice.id.desc())
        .offset(MAX_DEVICES_PER_USER)
    )
    await db.execute(delete(IOSDevice).where(IOSDevice.id.in_(stale)))
    await db.flush()


async def delete_device(db: AsyncSession, user: User, token: str) -> None:
    """Forget ``user``'s iPhone. Another member's row is left alone."""
    await db.execute(delete(IOSDevice).where(IOSDevice.token == token, IOSDevice.user_id == user.id))
    await db.flush()


async def send(db: AsyncSession, user_id: UUID, title: str, body: str, url: str, tag: str) -> None:
    """Send to every iPhone of an active member, and forget the ones Apple says are gone."""
    if not get_settings().apns_enabled:
        return
    result = await db.execute(
        select(IOSDevice.id, IOSDevice.token, IOSDevice.environment)
        .join(User, User.id == IOSDevice.user_id)
        .where(IOSDevice.user_id == user_id, User.is_active.is_(True), User.deleted_at.is_(None))
    )
    devices = result.all()
    if not devices:
        return
    payload = {"aps": {"alert": {"title": title, "body": body}, "sound": "default", "thread-id": tag}, "url": url}
    async with _client() as client:
        outcomes = await asyncio.gather(
            *(_deliver(client, device.token, device.environment, payload, tag) for device in devices)
        )
    gone = [device.id for device, outcome in zip(devices, outcomes, strict=True) if outcome == "gone"]
    delivered = [device.id for device, outcome in zip(devices, outcomes, strict=True) if outcome == "delivered"]
    if gone:
        await db.execute(delete(IOSDevice).where(IOSDevice.id.in_(gone)))
    if delivered:
        await db.execute(update(IOSDevice).where(IOSDevice.id.in_(delivered)).values(last_success_at=datetime.now(UTC)))


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(http2=True, timeout=SEND_TIMEOUT_SECONDS)  # Apple only speaks HTTP/2


async def _deliver(client: httpx.AsyncClient, token: str, environment: str, payload: dict, tag: str) -> str:
    """Post one notification. Never raises, and logs no token or payload."""
    try:
        response = await client.post(
            f"{HOSTS[environment]}/3/device/{token}",
            json=payload,
            headers={
                "authorization": f"bearer {_provider_token()}",
                "apns-topic": get_settings().APNS_BUNDLE_ID,
                "apns-push-type": "alert",
                "apns-priority": "10",
                "apns-expiration": str(int(time.time()) + TTL_SECONDS),
                "apns-collapse-id": tag[:64],
            },
        )
    except Exception as exc:  # network trouble or a malformed key: never fail the caller
        logger.warning("apns: sending a notification failed (%s)", type(exc).__name__)
        return "failed"
    if response.status_code == 200:
        return "delivered"
    try:
        reason = str(response.json().get("reason", ""))
    except ValueError:
        reason = ""
    if response.status_code == 410 or reason in _DEAD_REASONS:
        return "gone"
    logger.warning("apns: Apple refused a notification (status %s, %s)", response.status_code, reason[:40])
    return "failed"


def _provider_token() -> str:
    """The JWT that proves we're HealAll, reused for most of its hour."""
    global _signing_token
    now = time.time()
    if _signing_token is None or now - _signing_token[0] > _SIGNING_TOKEN_SECONDS:
        settings = get_settings()
        # A .p8 file is several lines; env files usually hold it with \n written out.
        key = (settings.APNS_PRIVATE_KEY or "").replace("\\n", "\n")
        token = jwt.encode(
            {"iss": settings.APNS_TEAM_ID, "iat": int(now)},
            key,
            algorithm="ES256",
            headers={"kid": settings.APNS_KEY_ID},
        )
        _signing_token = (now, token)
    return _signing_token[1]
