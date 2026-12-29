"""Answer the timer that keeps a few copies of the API awake on AWS Lambda.

Lambda stops a copy that has been idle for some minutes, and the next visitor
waits about six seconds for a new one. A rule in infra/aws/api/healall-api.yml
invokes the function several times at once every few minutes. The Lambda Web
Adapter posts those events to /events.

Each one is held for a moment, so the calls overlap and land on different
copies instead of all being answered by the first. Nothing here touches the
database (it may go on sleeping), the visitor count or the usage numbers.
"""

import asyncio
import json

from starlette.types import ASGIApp, Receive, Scope, Send

PATH = "/events"
HOLD_SECONDS = 0.5

# The adapter puts what AWS knows about a request here. Everything that came
# through API Gateway names its apiId, so a caller on the internet can't leave
# it out; a timer's event has none.
_REQUEST_CONTEXT = b"x-amzn-request-context"


def _came_through_api_gateway(scope: Scope) -> bool:
    for name, value in scope["headers"]:
        if name.lower() != _REQUEST_CONTEXT:
            continue
        try:
            context = json.loads(value)
        except ValueError:
            return True
        if isinstance(context, dict) and "apiId" in context:
            return True
    return False


class WakeUpMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] != "http"
            or scope["path"] != PATH
            or scope["method"] != "POST"
            or _came_through_api_gateway(scope)
        ):
            await self.app(scope, receive, send)
            return
        await asyncio.sleep(HOLD_SECONDS)
        await send({"type": "http.response.start", "status": 200, "headers": [(b"content-type", b"application/json")]})
        await send({"type": "http.response.body", "body": b"{}"})
