"""The home page's report form: what becomes a public GitHub issue, and what the person is told."""

import json

import httpx
import pytest
from httpx import AsyncClient

from app.core.config import get_settings
from app.services import issue_report_service

REPORT = {
    "description": "Call me on 98765 43210 or asha@example.com, I can't open my request.\nIt says try again.",
    "contact_email": "asha@example.com",
    "page_url": "https://healallindia.com/signup?invite=HEAL-SECRET#token=abc",
}
PRIVATE = ("98765", "43210", "asha@example.com", "HEAL-SECRET", "abc")


@pytest.fixture(autouse=True)
def nobody_listens(monkeypatch: pytest.MonkeyPatch) -> None:
    """Whatever the shell running the tests has set, a report goes nowhere unless a test says so."""
    monkeypatch.setattr(get_settings(), "GITHUB_TOKEN", None)
    monkeypatch.setattr(get_settings(), "ISSUE_REPORT_EMAIL_TO", None)


@pytest.fixture
def github(monkeypatch: pytest.MonkeyPatch) -> list[dict]:
    """The issues GitHub was asked to open, in production."""
    opened: list[dict] = []

    async def answer(_self: object, request: httpx.Request) -> httpx.Response:
        opened.append(json.loads(request.content))
        return httpx.Response(201, json={"html_url": "https://github.com/HealAll-India/HealAll/issues/1"})

    monkeypatch.setattr(get_settings(), "APP_ENV", "production")
    monkeypatch.setattr(get_settings(), "GITHUB_TOKEN", "token")
    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", answer)
    return opened


@pytest.fixture
def inbox(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, str]]:
    """Subject and text of each email to the team."""
    sent: list[tuple[str, str]] = []

    async def send(_to: str, subject: str, body: str) -> bool:
        sent.append((subject, body))
        return True

    monkeypatch.setattr(get_settings(), "ISSUE_REPORT_EMAIL_TO", "team@example.com")
    monkeypatch.setattr(issue_report_service, "send_email", send)
    return sent


async def test_the_public_issue_shows_nothing_private(client: AsyncClient, github: list[dict]):
    answer = await client.post("/v1/issue-reports", json=REPORT)
    assert answer.status_code == 201
    assert answer.json() == {
        "ok": True,
        "partial": True,
        "issue_url": "https://github.com/HealAll-India/HealAll/issues/1",
    }
    [issue] = github
    for private in PRIVATE:
        assert private not in issue["title"] + issue["body"]
    assert issue["title"].startswith("[HealAll Issue Report] Call me on [PHONE]")
    assert "I can't open my request." in issue["body"]
    assert "`healallindia.com/signup`" in issue["body"]


async def test_a_number_cut_off_by_the_title_is_hidden_too(client: AsyncClient, github: list[dict]):
    description = "The page for my request does not open, my number is +91 98765 43210"
    assert description[:60].endswith("+91 9876")
    await client.post("/v1/issue-reports", json={"description": description})
    assert "9876" not in github[0]["title"]


async def test_the_team_gets_the_whole_report_but_no_network_address(client: AsyncClient, inbox: list[tuple[str, str]]):
    await client.post("/v1/issue-reports", json=REPORT, headers={"cf-connecting-ip": "203.0.113.9"})
    [(subject, body)] = inbox
    assert "98765 43210" in subject
    assert "asha@example.com" in body
    assert "healallindia.com/signup" in body
    for left_out in ("HEAL-SECRET", "abc", "203.0.113.9", "Client IP"):
        assert left_out not in body


async def test_only_production_opens_issues(client: AsyncClient, github: list[dict], monkeypatch: pytest.MonkeyPatch):
    """A local server whose shell has a GITHUB_TOKEN must not post to the real repository."""
    monkeypatch.setattr(get_settings(), "APP_ENV", "development")
    await client.post("/v1/issue-reports", json=REPORT)
    assert github == []


async def test_a_report_that_reached_nobody_is_not_called_sent(client: AsyncClient):
    answer = await client.post("/v1/issue-reports", json=REPORT)
    assert (answer.status_code, answer.json()["ok"]) == (201, False)


async def test_a_bot_is_told_all_went_well(client: AsyncClient, github: list[dict], inbox: list[tuple[str, str]]):
    answer = await client.post("/v1/issue-reports", json={**REPORT, "website": "https://spam.example"})
    assert answer.json()["ok"] is True
    assert (github, inbox) == ([], [])
