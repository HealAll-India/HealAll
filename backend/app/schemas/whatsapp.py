"""Sign-in by WhatsApp schemas."""

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.auth import TokenResponse


class WhatsAppConfig(BaseModel):
    """``trial``: on, but only for browsers that opened the test page."""

    enabled: bool
    trial: bool


class WhatsAppStarted(BaseModel):
    """The message to send, and a link that opens WhatsApp with it typed in."""

    text: str
    link: str
    expires_in: int


class WhatsAppState(BaseModel):
    state: Literal["waiting", "proven", "expired", "changed", "forwarded", "too_many"]


class WhatsAppSignInResponse(BaseModel):
    """``session`` comes only with ``signed_in``, ``phone`` only with ``no_account``."""

    result: Literal["signed_in", "no_account", "number_hidden"]
    session: TokenResponse | None = None
    phone: str | None = None


class WhatsAppLinked(BaseModel):
    whatsapp_phone: str | None


class WhatsAppNotMeRequest(BaseModel):
    token: str = Field(..., min_length=20, max_length=1000)
