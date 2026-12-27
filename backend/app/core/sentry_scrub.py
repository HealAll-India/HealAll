"""Keep identity data out of error reports."""

from typing import Any


def drop_identity_data(event: dict[str, Any], _hint: dict[str, Any]) -> dict[str, Any]:
    """Strip the body and local variables from any event raised by an ID route.

    ``send_default_pii=False`` still sends JSON bodies and the variables of
    each stack frame, which there hold a member's ID.
    """
    request = event.get("request") or {}
    if "/identity" not in str(request.get("url", "")):
        return event
    request.pop("data", None)
    for group in ("exception", "threads"):
        for value in (event.get(group) or {}).get("values") or []:
            for frame in (value.get("stacktrace") or {}).get("frames") or []:
                frame.pop("vars", None)
    return event
