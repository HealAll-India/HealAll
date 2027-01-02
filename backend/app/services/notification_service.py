"""Notification service for SMS and email — pluggable provider pattern."""

from __future__ import annotations

import asyncio
import logging
import smtplib
import ssl
import time
from abc import ABC, abstractmethod
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from enum import Enum

from app.core.config import get_settings
from app.services.triage_masking import mask_pii

settings = get_settings()
logger = logging.getLogger(__name__)


# How long to stop promising codes after Resend says it won't send any more today.
EMAIL_DOWN_SECONDS = 300
_email_down_until = 0.0


def _note_email_is_down() -> None:
    global _email_down_until
    _email_down_until = time.time() + EMAIL_DOWN_SECONDS


def email_is_down() -> bool:
    """Whether Resend refused every email a moment ago: out of its daily or monthly quota, or the key is off.

    Kept in this server's memory. Checked before looking anyone up, so that
    the answer is the same whether or not an address has an account.
    """
    return time.time() < _email_down_until


# ---------------------------------------------------------------------------
# Abstract base
# ---------------------------------------------------------------------------


class SendOutcome(str, Enum):
    """What we know about an email after handing it over."""

    SENT = "sent"
    REFUSED = "refused"  # certainly not sent
    UNKNOWN = "unknown"  # no clear answer, so it may have gone out


class NotificationProvider(ABC):
    """Abstract base for all notification providers."""

    @abstractmethod
    async def send_sms(self, phone: str, message: str) -> bool:
        """Send an SMS message. Returns True on success."""

    @abstractmethod
    async def send_email(self, to: str, subject: str, body: str) -> bool:
        """Send an email. Returns True on success."""

    async def try_email(self, to: str, subject: str, body: str) -> SendOutcome:
        """Send an email, and say whether it certainly didn't go out."""
        return SendOutcome.SENT if await self.send_email(to, subject, body) else SendOutcome.UNKNOWN

    async def send_email_once(self, to: str, subject: str, body: str, key: str) -> SendOutcome:
        """Send an email that must not arrive twice. ``key`` is the same on every try."""
        return SendOutcome.SENT if await self.send_email(to, subject, body) else SendOutcome.UNKNOWN


# ---------------------------------------------------------------------------
# ConsoleProvider — default for development
# ---------------------------------------------------------------------------


class ConsoleProvider(NotificationProvider):
    """Logs notifications to the console instead of sending them.

    Never in production: whoever can read the log could sign in as anyone. There
    it refuses, so that people hear that no code is coming.
    """

    async def send_sms(self, phone: str, message: str) -> bool:
        if settings.APP_ENV == "production":
            logger.error("A text message wasn't sent: HealAll has no SMS provider")
            return False
        logger.info("[CONSOLE SMS] To: %s | Message: %s", phone, message)
        return True

    async def send_email(self, to: str, subject: str, body: str) -> bool:
        if settings.APP_ENV == "production":
            logger.error("An email wasn't sent: RESEND_API_KEY isn't set")
            _note_email_is_down()
            return False
        logger.info("[CONSOLE EMAIL] To: %s | Subject: %s | Body: %s", to, subject, body)
        return True

    async def try_email(self, to: str, subject: str, body: str) -> SendOutcome:
        return SendOutcome.SENT if await self.send_email(to, subject, body) else SendOutcome.REFUSED


# ---------------------------------------------------------------------------
# SMTPProvider — real email via SMTP, console fallback for SMS
# ---------------------------------------------------------------------------


class SMTPProvider(NotificationProvider):
    """Sends email via SMTP; falls back to console for SMS."""

    def __init__(self) -> None:
        self._host = settings.SMTP_HOST or ""
        self._port = settings.SMTP_PORT or 587
        self._user = settings.SMTP_USER or ""
        self._password = settings.SMTP_PASSWORD or ""
        self._from_email = settings.SMTP_FROM_EMAIL or "noreply@healall.in"
        self._from_name = settings.SMTP_FROM_NAME or "HealAll"
        self._console = ConsoleProvider()

    def _build_message(self, to: str, subject: str, body: str) -> MIMEMultipart | MIMEText:
        is_html = body.lstrip().startswith("<!DOCTYPE") or body.lstrip().startswith("<html")
        if is_html:
            msg: MIMEMultipart | MIMEText = MIMEMultipart("alternative")
            msg["Subject"] = subject
            msg["From"] = f"{self._from_name} <{self._from_email}>"
            msg["To"] = to
            msg.attach(MIMEText("Please view this email in an HTML-capable client.", "plain", "utf-8"))
            msg.attach(MIMEText(body, "html", "utf-8"))
        else:
            msg = MIMEText(body, "plain", "utf-8")
            msg["Subject"] = subject
            msg["From"] = f"{self._from_name} <{self._from_email}>"
            msg["To"] = to
        return msg

    def _send_sync(self, to: str, subject: str, body: str) -> bool:
        """Blocking SMTP send — run inside a thread pool."""
        msg = self._build_message(to, subject, body)
        with smtplib.SMTP(self._host, self._port) as smtp:
            smtp.ehlo()
            smtp.starttls(context=ssl.create_default_context())  # without one, Python checks no certificate
            smtp.login(self._user, self._password)
            smtp.sendmail(self._from_email, [to], msg.as_string())
        return True

    async def send_email(self, to: str, subject: str, body: str) -> bool:
        try:
            # Try aiosmtplib first (optional dep); fall back to smtplib in thread
            try:
                import aiosmtplib  # type: ignore[import]

                msg = self._build_message(to, subject, body)
                await aiosmtplib.send(
                    msg,
                    hostname=self._host,
                    port=self._port,
                    username=self._user,
                    password=self._password,
                    start_tls=True,
                )
                logger.info("SMTP email sent via aiosmtplib")
                return True
            except ImportError:
                result: bool = await asyncio.to_thread(self._send_sync, to, subject, body)
                logger.info("SMTP email sent via smtplib thread")
                return result
        except Exception as exc:
            # Not the error itself: when a server refuses the recipient, it quotes their address.
            logger.error("SMTPProvider.send_email failed: %s", type(exc).__name__)
            return False

    async def send_sms(self, phone: str, message: str) -> bool:
        logger.info("SMTPProvider has no SMS capability; using console fallback")
        return await self._console.send_sms(phone, message)


# ---------------------------------------------------------------------------
# ResendProvider — email via Resend HTTPS API (works on Railway, no port block)
# ---------------------------------------------------------------------------


class ResendProvider(NotificationProvider):
    """Sends email via Resend API (HTTPS/443); falls back to console for SMS."""

    def __init__(self) -> None:
        self._api_key = settings.RESEND_API_KEY or ""
        self._from_email = settings.SMTP_FROM_EMAIL or "noreply@healall.in"
        self._from_name = settings.SMTP_FROM_NAME or "HealAll"
        self._console = ConsoleProvider()

    async def send_email(self, to: str, subject: str, body: str) -> bool:
        return await self._send(to, subject, body) is SendOutcome.SENT

    async def try_email(self, to: str, subject: str, body: str) -> SendOutcome:
        return await self._send(to, subject, body)

    async def send_email_once(self, to: str, subject: str, body: str, key: str) -> SendOutcome:
        """Resend sends one email per key for 24 hours, however often it is asked."""
        return await self._send(to, subject, body, key)

    async def _send(self, to: str, subject: str, body: str, key: str | None = None) -> SendOutcome:
        try:
            import httpx

            from app.services.email_templates import get_logo_attachment

            headers = {
                "Authorization": f"Bearer {self._api_key}",
                "Content-Type": "application/json",
            }
            if key:
                headers["Idempotency-Key"] = key
            is_html = body.lstrip().startswith("<!DOCTYPE") or body.lstrip().startswith("<html")
            payload: dict = {
                "from": f"{self._from_name} <{self._from_email}>",
                "to": [to],
                "subject": subject,
            }
            if is_html:
                payload["html"] = body
                payload["text"] = "Please view this email in an HTML-capable client."
                # Attach logo as inline CID so it renders in Gmail without "show images"
                logo = get_logo_attachment()
                if logo:
                    payload["attachments"] = [logo]
            else:
                payload["text"] = body
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post("https://api.resend.com/emails", headers=headers, json=payload)
                if resp.status_code in (200, 201):
                    logger.info("Resend email sent")
                    return SendOutcome.SENT
                # Masked: some refusals quote an address.
                logger.error("Resend email failed: status=%s body=%s", resp.status_code, mask_pii(resp.text)[:500])
                # 409: the key was used before, so an earlier try may have sent it.
                if resp.status_code in (401, 403) or (resp.status_code == 429 and "quota" in resp.text):
                    _note_email_is_down()
                certain = 400 <= resp.status_code < 500 and resp.status_code not in (408, 409)
                return SendOutcome.REFUSED if certain else SendOutcome.UNKNOWN
        except Exception:
            logger.exception("ResendProvider.send_email failed")
            return SendOutcome.UNKNOWN

    async def send_sms(self, phone: str, message: str) -> bool:
        logger.info("ResendProvider has no SMS capability; using console fallback")
        return await self._console.send_sms(phone, message)


# ---------------------------------------------------------------------------
# Provider selection (at module-load time)
# ---------------------------------------------------------------------------


def _select_provider() -> NotificationProvider:
    has_resend = bool(settings.RESEND_API_KEY)
    has_smtp = bool(settings.SMTP_HOST)

    # Resend preferred over SMTP (Railway blocks SMTP ports 25/465/587)
    if has_resend:
        logger.info("NotificationProvider: ResendProvider (Resend email, SMS console)")
        return ResendProvider()
    if has_smtp:
        logger.info("NotificationProvider: SMTPProvider (email real, SMS console)")
        return SMTPProvider()

    logger.info("NotificationProvider: ConsoleProvider (development stub)")
    return ConsoleProvider()


_provider: NotificationProvider = _select_provider()


# ---------------------------------------------------------------------------
# Public interface — unchanged signatures; all callers continue to work
# ---------------------------------------------------------------------------


async def send_sms(phone: str, message: str) -> bool:
    """Send an SMS message via the configured provider."""
    return await _provider.send_sms(phone, message)


async def send_email(to: str, subject: str, body: str) -> bool:
    """Send an email via the configured provider."""
    return await _provider.send_email(to, subject, body)


async def send_email_once(to: str, subject: str, body: str, key: str) -> SendOutcome:
    """Send an email that must not arrive twice, even when asked again with the same ``key``."""
    return await _provider.send_email_once(to, subject, body, key)


async def send_otp_email(email: str, otp_code: str, purpose: str = "verification") -> SendOutcome:
    """Send an OTP via email.

    ``purpose`` defaults to 'verification' so existing 2-arg call sites continue to work.
    """
    from app.services.email_templates import otp_email as build_otp_email

    subject, html_body = build_otp_email(otp_code, purpose)
    return await _provider.try_email(email, subject, html_body)


async def send_signup_help_email(email: str) -> SendOutcome:
    """Tell someone who signed up with a phone number already in use what to do next."""
    from app.services.email_templates import signup_help_email

    subject, html_body = signup_help_email()
    return await _provider.try_email(email, subject, html_body)


async def send_welcome_email(email: str, name: str) -> bool:
    """Send a welcome email after successful signup."""
    from app.services.email_templates import welcome_email as build_welcome_email

    subject, html_body = build_welcome_email(name)
    return await _provider.send_email(email, subject, html_body)


async def send_whatsapp_sign_in_email(email: str, name: str, device: str, not_me_url: str) -> bool:
    """Tell a member that WhatsApp signed in a browser we hadn't seen."""
    from app.services.email_templates import whatsapp_sign_in_email

    subject, html_body = whatsapp_sign_in_email(name, device, not_me_url)
    return await _provider.send_email(email, subject, html_body)


async def send_whatsapp_linked_email(email: str, name: str, not_me_url: str) -> bool:
    """Tell a member that a WhatsApp can now sign in to their account."""
    from app.services.email_templates import whatsapp_linked_email

    subject, html_body = whatsapp_linked_email(name, not_me_url)
    return await _provider.send_email(email, subject, html_body)
