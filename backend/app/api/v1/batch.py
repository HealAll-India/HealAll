"""Several reads in one call.

A page asks for several things at the same moment. On AWS Lambda each of those
calls needs a copy of the API to itself, and a copy that isn't awake takes about
six seconds to start. Here one copy answers them all, side by side.
"""

import asyncio
import json
import logging
from typing import Annotated, Any
from urllib.parse import unquote

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response
from starlette.types import Message, Scope

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/batch", tags=["batch"])

MAX_READS = 12
# As many as the pool keeps connections open for on Lambda (app/db/session.py).
SIDE_BY_SIDE = 4


def _allowed(path: str) -> bool:
    # Sign-in stays out: it sets cookies, and its limits count each call.
    return path.startswith("/v1/") and not path.startswith(("/v1/batch", "/v1/auth"))


async def _read(request: Request, target: str) -> dict[str, Any] | None:
    """Run one read through the whole app, as if it had come by itself.

    The sign-in, the member's rate limits and the error answers are the ones
    it always has. None means "ask for this one by itself".
    """
    raw_path, _, query = target.partition("?")
    path = unquote(raw_path)
    if not _allowed(path):
        return None
    scope: Scope = {
        **{key: value for key, value in request.scope.items() if key in _KEPT},
        "path": path,
        "raw_path": raw_path.encode(),
        "query_string": query.encode(),
        "state": {},
    }
    status = 500
    is_json = False
    body = bytearray()

    async def receive() -> Message:
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message: Message) -> None:
        nonlocal status, is_json
        if message["type"] == "http.response.start":
            status = message["status"]
            is_json = any(
                name.lower() == b"content-type" and value.startswith(b"application/json")
                for name, value in message.get("headers", [])
            )
        elif message["type"] == "http.response.body":
            body.extend(message.get("body", b""))

    try:
        await request.app(scope, receive, send)
    except Exception:  # already logged by the app; the others still get their answers
        return None
    return {"status": status, "body": json.loads(body)} if is_json else None


# What a request carries besides its address. "app", "router", "endpoint" and
# the like belong to the outer call.
_KEPT = {"type", "asgi", "http_version", "method", "scheme", "headers", "client", "server", "root_path"}


@router.get("")
async def read_several(
    request: Request, read: Annotated[list[str], Query(min_length=1, max_length=MAX_READS)]
) -> Response:
    """Answer each read, in the order asked. Ones that can't be bundled come back as null."""
    turns = asyncio.Semaphore(SIDE_BY_SIDE)

    async def in_turn(target: str) -> dict[str, Any] | None:
        async with turns:
            return await _read(request, target)

    answers = await asyncio.gather(*map(in_turn, read))
    # The access log has one line for the whole call. Never the query: it can hold what a member typed.
    logger.info(
        "bundled: %s",
        ", ".join(
            f"{target.partition('?')[0]!r} {answer and answer['status']}"
            for target, answer in zip(read, answers, strict=True)
        ),
    )
    return Response(json.dumps(answers, ensure_ascii=False, separators=(",", ":")), media_type="application/json")
