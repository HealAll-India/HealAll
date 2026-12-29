"""Sign-in by WhatsApp: the person messages HealAll, and HealAll sends nothing.

1. ``/start`` gives this browser a cookie and a ready-written message.
2. The person sends it. Meta calls the webhook, which records who sent it.
3. ``/state`` tells the waiting page, which calls ``/sign-in``.
4. With no account on that WhatsApp yet, they join or sign in the usual way,
   and ``/link`` ties the two together for next time.

See whatsapp_service for the rules that keep accounts apart.
"""

import json
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Cookie, Depends, Header, Query, Request, Response, status
from fastapi.responses import PlainTextResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, get_optional_user
from app.api.v1.auth import _set_refresh_cookie, _user_info
from app.core.after_response import after_response
from app.core.config import get_settings
from app.core.exceptions import ForbiddenException, NotFoundException
from app.core.limiter import limiter
from app.db.session import get_db
from app.models.user import User
from app.schemas.auth import TokenResponse
from app.schemas.whatsapp import (
    WhatsAppConfig,
    WhatsAppLinked,
    WhatsAppNotMeRequest,
    WhatsAppSignInResponse,
    WhatsAppStarted,
    WhatsAppState,
)
from app.services import auth_service, notification_service, whatsapp_message, whatsapp_service

settings = get_settings()
router = APIRouter(prefix="/auth/whatsapp", tags=["auth"])
webhook_router = APIRouter(prefix="/webhooks/whatsapp", tags=["webhooks"])

# Holds this browser's half of a check. Only these routes ever see it.
CHECK_COOKIE = "healall_whatsapp"
CHECK_PATH = "/v1/auth/whatsapp"
# Marks a browser that has used WhatsApp sign-in, so it isn't reported as new.
KNOWN_COOKIE = "healall_whatsapp_known"

CheckCookie = Annotated[str | None, Cookie(alias=CHECK_COOKIE)]
KnownCookie = Annotated[str | None, Cookie(alias=KNOWN_COOKIE)]


def _set_cookie(response: Response, name: str, value: str, max_age: int) -> None:
    response.set_cookie(
        key=name,
        value=value,
        httponly=True,
        secure=not settings.APP_DEBUG,
        samesite="lax",
        max_age=max_age,
        path=CHECK_PATH,
    )


def _remember_browser(response: Response, user: User) -> None:
    _set_cookie(response, KNOWN_COOKIE, whatsapp_service.known_browser_value(user), 400 * 24 * 60 * 60)
    response.delete_cookie(CHECK_COOKIE, path=CHECK_PATH)


@router.get("/config", response_model=WhatsAppConfig)
@limiter.limit("120/minute")
async def whatsapp_config(request: Request) -> WhatsAppConfig:
    """Whether to show the WhatsApp button."""
    return WhatsAppConfig(enabled=settings.whatsapp_sign_in_active)


@router.post("/start", response_model=WhatsAppStarted, status_code=status.HTTP_201_CREATED)
@limiter.limit("20/hour")
async def start(
    request: Request,
    response: Response,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User | None, Depends(get_optional_user)],
    user_agent: Annotated[str, Header()] = "",
) -> WhatsAppStarted:
    """A message for this person to send. Signed in, it links their account; signed out, it signs them in."""
    started = await whatsapp_service.start(db, current_user, user_agent)
    await db.commit()
    lasts = (whatsapp_service.CODE_MINUTES + whatsapp_service.PROVEN_MINUTES) * 60
    _set_cookie(response, CHECK_COOKIE, started.browser_secret, lasts)
    return WhatsAppStarted(text=started.text, link=started.link, expires_in=whatsapp_service.CODE_MINUTES * 60)


@router.get("/state", response_model=WhatsAppState)
@limiter.limit("60/minute")
async def check_state(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    check: CheckCookie = None,
) -> WhatsAppState:
    """Whether the message this browser asked for has arrived."""
    return WhatsAppState.model_validate({"state": await whatsapp_service.state(db, check)})


@router.post("/sign-in", response_model=WhatsAppSignInResponse)
@limiter.limit("10/minute")
async def sign_in(
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    db: Annotated[AsyncSession, Depends(get_db)],
    check: CheckCookie = None,
    known: KnownCookie = None,
) -> WhatsAppSignInResponse:
    """Sign this browser in as the member whose WhatsApp sent its code."""
    found = await whatsapp_service.sign_in(db, check)
    user = found.user
    if user is None:
        return WhatsAppSignInResponse(result="no_account" if found.phone else "number_hidden", phone=found.phone)

    access_token, refresh_token = await auth_service.create_tokens(db, user)
    await db.commit()

    if not whatsapp_service.is_known_browser(user, known):
        await after_response(
            background_tasks,
            notification_service.send_whatsapp_sign_in_email,
            user.email,
            user.name,
            found.device,
            whatsapp_service.not_me_link(user),
        )
    _set_refresh_cookie(response, refresh_token)
    _remember_browser(response, user)
    return WhatsAppSignInResponse(
        result="signed_in",
        session=TokenResponse(
            access_token=access_token,
            expires_in=settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES * 60,
            user=_user_info(user),
        ),
    )


@router.post("/link", response_model=WhatsAppLinked)
@limiter.limit("20/hour")
async def link(
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
    check: CheckCookie = None,
) -> WhatsAppLinked:
    """Let the WhatsApp proven in this browser sign in to the current member's account."""
    await whatsapp_service.link(db, current_user, check)
    await db.commit()
    await after_response(
        background_tasks,
        notification_service.send_whatsapp_linked_email,
        current_user.email,
        current_user.name,
        whatsapp_service.not_me_link(current_user),
    )
    _remember_browser(response, current_user)
    return WhatsAppLinked(whatsapp_phone=current_user.whatsapp_phone)


@router.delete("/link", status_code=status.HTTP_204_NO_CONTENT)
async def unlink(
    db: Annotated[AsyncSession, Depends(get_db)],
    current_user: Annotated[User, Depends(get_current_user)],
) -> None:
    """Stop WhatsApp signing in to the current member's account."""
    whatsapp_service.unlink(current_user)
    await db.commit()


@router.post("/not-me", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("10/hour")
async def not_me(
    request: Request,
    body: WhatsAppNotMeRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """From the link in our emails: unlink WhatsApp and sign the account out everywhere."""
    await whatsapp_service.not_me(db, body.token)
    await db.commit()


@webhook_router.get("", response_class=PlainTextResponse)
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
@webhook_router.post("")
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
