"""Meta's calls about messages to our WhatsApp number. See whatsapp_auth."""

import json
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import PlainTextResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import ForbiddenException, NotFoundException
from app.core.limiter import limiter
from app.db.session import get_db
from app.services import whatsapp_message, whatsapp_service

settings = get_settings()
router = APIRouter(prefix="/webhooks/whatsapp", tags=["webhooks"])


@router.get("", response_class=PlainTextResponse)
@limiter.limit("30/minute")
async def confirm_webhook(
    request: Request,
    mode: Annotated[str, Query(alias="hub.mode")] = "",
    token: Annotated[str, Query(alias="hub.verify_token")] = "",
    challenge: Annotated[str, Query(alias="hub.challenge", max_length=200)] = "",
) -> str:
    """Meta calls this once, when the address is saved in its settings."""
    if not settings.WHATSAPP_VERIFY_TOKEN:
        raise NotFoundException("Not found")
    if mode != "subscribe" or not whatsapp_message.same_secret(token, settings.WHATSAPP_VERIFY_TOKEN):
        raise ForbiddenException("Forbidden")
    return challenge


# No per-address limit: Meta calls from a few shared addresses, and a refused
# call only comes back later. Unsigned calls stop before the database.
@router.post("")
@limiter.exempt
async def receive_webhook(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    signature: Annotated[str | None, Header(alias="X-Hub-Signature-256")] = None,
) -> dict[str, str]:
    """Messages to our number. Always 200 once signed, or Meta would resend for days."""
    if not settings.WHATSAPP_APP_SECRET:
        raise NotFoundException("Not found")
    body = await request.body()
    if not whatsapp_message.signed_by_meta(body, signature, settings.WHATSAPP_APP_SECRET):
        raise ForbiddenException("Forbidden")
    if settings.whatsapp_sign_in_active:
        try:
            payload = json.loads(body)
        except ValueError:
            payload = None
        for message in whatsapp_message.incoming(payload, settings.WHATSAPP_PHONE_NUMBER_ID or ""):
            await whatsapp_service.receive(db, message)
        await db.commit()
    return {"status": "ok"}
