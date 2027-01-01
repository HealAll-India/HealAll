"""The message people send HealAll on WhatsApp, and reading it from Meta's webhook.

Nothing here touches the database, and nothing here logs: numbers, codes and
message text must never reach the logs.
"""

import hashlib
import hmac
import re
import secrets
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

# No 0, 1, I or O. 32 letters, so 16 of them are 80 random bits.
_CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_CODE = re.compile(r"(?<![A-Z0-9-])[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){3}(?![A-Z0-9-])")
_USER_ID = re.compile(r"[A-Z]{2}\.[A-Za-z0-9.]{1,130}")
_PHONE = re.compile(r"\d{7,15}")

_BROWSERS = (
    ("Edg", "Edge"),
    ("OPR/", "Opera"),
    ("SamsungBrowser", "Samsung Internet"),
    ("Firefox", "Firefox"),
    ("FxiOS", "Firefox"),
    ("CriOS", "Chrome"),
    ("Chrome", "Chrome"),
    ("Safari", "Safari"),
)
_SYSTEMS = (
    ("Android", "Android"),
    ("iPhone", "iPhone"),
    ("iPad", "iPad"),
    ("Windows", "Windows"),
    ("CrOS", "Chromebook"),
    ("Macintosh", "Mac"),
    ("Linux", "Linux"),
)


def new_code() -> str:
    letters = "".join(secrets.choice(_CODE_LETTERS) for _ in range(16))
    return "-".join(letters[i : i + 4] for i in range(0, 16, 4))


def find_code(text: str) -> str | None:
    match = _CODE.search(text)
    return match.group(0) if match else None


def device_name(user_agent: str) -> str:
    """ "Chrome on Android". Only words from our own lists, never the header's text."""
    browser = next((name for mark, name in _BROWSERS if mark in user_agent), "a web browser")
    system = next((name for mark, name in _SYSTEMS if mark in user_agent), None)
    return f"{browser} on {system}" if system else browser


def mask_email(email: str) -> str:
    name, _, domain = email.partition("@")
    return f"{name[:1]}***@{domain}"


def sign_in_text(code: str, device: str) -> str:
    return (
        f"Let me in to HealAll on {device}.\n\n"
        f"Code: {code}\n\n"
        "Send this only if you opened HealAll yourself just now. If somebody asked you to send it, "
        "stop: it would let them into your account."
    )


def link_text(code: str, account_email: str) -> str:
    return (
        f"Let this WhatsApp sign in to the HealAll account {mask_email(account_email)}.\n\n"
        f"Code: {code}\n\n"
        "Send this only if that is your account and you asked for it just now. If somebody asked you "
        "to send it, stop: it is not for you."
    )


def same_text(sent: str, expected: str) -> bool:
    """Word for word, ignoring only spaces and line breaks.

    A link to WhatsApp can carry any text, so a scammer could write "send this
    to win a prize" around a real code. Insisting on our words means nobody can
    pass on a code without the warning in front of them.
    """
    return " ".join(sent.split()) == " ".join(expected.split())


def chat_link(number_digits: str, text: str) -> str:
    return f"https://wa.me/{number_digits}?text={quote(text, safe='')}"


def same_secret(sent: str, expected: str) -> bool:
    return hmac.compare_digest(sent.encode(), expected.encode())


def signed_by_meta(body: bytes, header: str | None, app_secret: str) -> bool:
    """Whether X-Hub-Signature-256 matches the raw body."""
    expected = "sha256=" + hmac.new(app_secret.encode(), body, hashlib.sha256).hexdigest()
    return same_secret(header or "", expected)


@dataclass(frozen=True)
class Incoming:
    """One text message to our number."""

    text: str
    phone: str | None  # "+919876543210"; None when the sender hides it
    user_id: str | None  # Meta's id for this person with our business
    forwarded: bool


def _dict(value: object) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _dicts(value: object) -> list[dict[str, Any]]:
    return [item for item in value if isinstance(item, dict)] if isinstance(value, list) else []


def incoming(payload: object, phone_number_id: str) -> Iterator[Incoming]:
    """Text messages sent straight to ``phone_number_id``; anything else is skipped."""
    for entry in _dicts(_dict(payload).get("entry")):
        for change in _dicts(entry.get("changes")):
            value = _dict(change.get("value"))
            if change.get("field") != "messages":
                continue
            if _dict(value.get("metadata")).get("phone_number_id") != phone_number_id:
                continue
            contacts = _dicts(value.get("contacts"))
            for message in _dicts(value.get("messages")):
                body = _dict(message.get("text")).get("body")
                if message.get("type") != "text" or not isinstance(body, str) or message.get("group_id"):
                    continue
                sender = str(message.get("from") or "")
                user_id = message.get("from_user_id") or (contacts[0].get("user_id") if len(contacts) == 1 else None)
                context = _dict(message.get("context"))
                yield Incoming(
                    text=body,
                    phone=f"+{sender}" if _PHONE.fullmatch(sender) else None,
                    user_id=user_id if isinstance(user_id, str) and _USER_ID.fullmatch(user_id) else None,
                    forwarded=bool(context.get("forwarded") or context.get("frequently_forwarded")),
                )
