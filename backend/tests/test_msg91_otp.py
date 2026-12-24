"""MSG91 gets the bare one-time code, never the whole sentence."""

from typing import Any

import pytest

from app.services import notification_service as ns


class _FakeResponse:
    def __init__(self, status_code: int, body: dict[str, Any]) -> None:
        self.status_code = status_code
        self._body = body
        self.text = str(body)

    def json(self) -> dict[str, Any]:
        return self._body


class _FakeClient:
    calls: list[dict[str, Any]] = []
    response = _FakeResponse(200, {"type": "success"})

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        pass

    async def __aenter__(self) -> "_FakeClient":
        return self

    async def __aexit__(self, *exc: Any) -> None:
        return None

    async def post(self, url: str, params: dict[str, Any], headers: dict[str, str]) -> _FakeResponse:
        _FakeClient.calls.append({"url": url, "params": params, "headers": headers})
        return _FakeClient.response


@pytest.fixture
def msg91(monkeypatch: pytest.MonkeyPatch) -> ns.MSG91Provider:
    import httpx

    _FakeClient.calls = []
    _FakeClient.response = _FakeResponse(200, {"type": "success"})
    monkeypatch.setattr(httpx, "AsyncClient", _FakeClient)
    provider = ns.MSG91Provider()
    provider._api_key = "test-key"
    provider._template_id = "tmpl-123"
    return provider


async def test_sends_only_the_digits(msg91: ns.MSG91Provider) -> None:
    ok = await msg91.send_otp("+919876543210", "482913", "Your HealAll OTP for login is: 482913.")
    assert ok is True
    params = _FakeClient.calls[0]["params"]
    assert params["otp"] == "482913"
    assert params["template_id"] == "tmpl-123"
    assert params["mobile"] == "919876543210"
    # The key travels in a header, not the query string.
    assert "authkey" not in params
    assert _FakeClient.calls[0]["headers"]["authkey"] == "test-key"


async def test_no_template_means_no_send(msg91: ns.MSG91Provider) -> None:
    msg91._template_id = ""
    assert await msg91.send_otp("+919876543210", "482913", "msg") is False
    assert _FakeClient.calls == []


async def test_rejects_non_numeric_codes(msg91: ns.MSG91Provider) -> None:
    assert await msg91.send_otp("+919876543210", "Your code is 1", "msg") is False
    assert _FakeClient.calls == []


async def test_200_with_error_body_is_a_failure(msg91: ns.MSG91Provider) -> None:
    _FakeClient.response = _FakeResponse(200, {"type": "error", "message": "invalid template"})
    assert await msg91.send_otp("+919876543210", "482913", "msg") is False


async def test_combined_provider_routes_otp_to_msg91(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[tuple[str, str]] = []

    async def fake_send_otp(self: ns.MSG91Provider, phone: str, otp_code: str, message: str) -> bool:
        seen.append((phone, otp_code))
        return True

    monkeypatch.setattr(ns.MSG91Provider, "send_otp", fake_send_otp)
    monkeypatch.setattr(ns, "_provider", ns.MSG91ResendProvider())
    await ns.send_otp_sms("+919876543210", "482913", "login")
    assert seen == [("+919876543210", "482913")]


async def test_other_providers_still_get_the_sentence(monkeypatch: pytest.MonkeyPatch) -> None:
    sent: list[str] = []

    async def fake_send_sms(self: ns.ConsoleProvider, phone: str, message: str) -> bool:
        sent.append(message)
        return True

    monkeypatch.setattr(ns.ConsoleProvider, "send_sms", fake_send_sms)
    monkeypatch.setattr(ns, "_provider", ns.ConsoleProvider())
    await ns.send_otp_sms("+919876543210", "482913", "login")
    assert sent and "482913" in sent[0] and "Valid for 10 minutes" in sent[0]
