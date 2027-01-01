"""The timer that keeps copies of the API awake gets an answer, and the internet can't use its path."""

import pytest
from httpx import ASGITransport, AsyncClient

from app.core import wake_up
from app.core.origin_guard import OriginGuardMiddleware
from app.core.wake_up import WakeUpMiddleware


@pytest.fixture
async def api(monkeypatch):
    monkeypatch.setattr(wake_up, "HOLD_SECONDS", 0)

    async def nothing_else(scope, receive, send):
        raise AssertionError("the timer must not reach the app")

    # As in main.py: the guard refuses whatever skipped Cloudflare, and the timer is answered before it.
    app = WakeUpMiddleware(OriginGuardMiddleware(nothing_else, secret="s3cret-value"))
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client


@pytest.mark.parametrize("headers", [{}, {"x-amzn-request-context": "null"}])
async def test_the_timer_is_answered_without_reaching_the_app(api, headers):
    response = await api.post("/events", json={"source": "healall.keepalive"}, headers=headers)
    assert (response.status_code, response.json()) == (200, {})


@pytest.mark.parametrize("context", ['{"apiId": "abc123"}', "not json"])
async def test_a_request_from_the_internet_is_not(api, context):
    response = await api.post("/events", headers={"x-amzn-request-context": context})
    assert response.status_code == 403
