"""Keep a member's answers out of every cache between them and the API.

Members' reads pass through the website's servers and Cloudflare, which may
keep answers that don't say otherwise. An answer to a signed-in request can
hold that member's data, so unless the route set its own rule it says no-store.
"""

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send


class NoSharedCacheMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not any(name.lower() == b"authorization" for name, _ in scope["headers"]):
            await self.app(scope, receive, send)
            return

        async def send_marked(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message).setdefault("Cache-Control", "private, no-store")
            await send(message)

        await self.app(scope, receive, send_marked)
