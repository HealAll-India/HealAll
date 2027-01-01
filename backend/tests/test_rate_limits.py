"""Per-route rate limits run, are keyed on the visitor, and answer in the API's envelope."""

import ast
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import Request

from app.core.limiter import client_ip, limiter
from app.core.security import create_access_token
from app.models.post import Post, PostStatus
from app.models.user import User

ROUTES_DIR = Path(__file__).resolve().parents[1] / "app" / "api" / "v1"


# The site's servers ask for these on behalf of every visitor, from a few addresses.
COUNTED_PER_PAGE = {"get_public_post"}


def _decorator_name(node: ast.expr) -> str:
    return ast.unparse(node.func if isinstance(node, ast.Call) else node)


def test_limits_sit_below_the_route_decorator():
    """With @limiter.limit outermost, FastAPI registers the unlimited function."""
    misplaced = []
    for path in sorted(ROUTES_DIR.glob("*.py")):
        for fn in ast.walk(ast.parse(path.read_text())):
            if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            names = [_decorator_name(d) for d in fn.decorator_list]
            limit = next((i for i, name in enumerate(names) if name in {"limiter.limit", "limiter.shared_limit"}), None)
            if limit is None:
                continue
            route = next((i for i, name in enumerate(names) if name.startswith("router.")), None)
            if route is None or route > limit:
                misplaced.append(f"{path.name}:{fn.lineno} {fn.name}")
    assert misplaced == []


def test_limits_cannot_be_multiplied_by_changing_the_address():
    """A plain limit counts each address apart: 60 a minute on every post is no limit for a spammer."""
    multiplied = []
    for path in sorted(ROUTES_DIR.glob("*.py")):
        for fn in ast.walk(ast.parse(path.read_text())):
            if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)) or fn.name in COUNTED_PER_PAGE:
                continue
            route = next((d for d in fn.decorator_list if _decorator_name(d).startswith("router.")), None)
            if route and "{" in ast.unparse(route) and "limiter.limit" in map(_decorator_name, fn.decorator_list):
                multiplied.append(f"{path.name}:{fn.lineno} {fn.name}")
    assert multiplied == []


async def _member(db: AsyncSession, number: int) -> tuple[User, dict[str, str]]:
    user = User(
        name=f"Member {number}",
        phone=f"+9148888000{number:02}",
        email=f"limits_{number}@example.com",
        city="Pune",
        age_range="25-34",
        roles=["helper", "help_seeker"],
    )
    db.add(user)
    await db.commit()
    token = create_access_token(str(user.id), user.roles, user.verification_level)
    return user, {"Authorization": f"Bearer {token}"}


async def test_comments_are_counted_across_posts(client: AsyncClient, db_session: AsyncSession):
    """Each comment also notifies the post's author."""
    asha, _ = await _member(db_session, 1)
    _, ravis = await _member(db_session, 2)
    _, minas = await _member(db_session, 3)
    words = {"title": "Groceries for a week", "description": "I can't leave the house for a week."}
    posts = [
        Post(**words, author_id=asha.id, category="on_ground", city="Pune", status=PostStatus.ACTIVE.value)
        for _ in range(2)
    ]
    db_session.add_all(posts)
    await db_session.commit()
    urls = [f"/v1/posts/{post.id}/comments" for post in posts]

    for number in range(60):
        answer = await client.post(urls[number % 2], json={"body": "I can help"}, headers=ravis)
        assert answer.status_code == 201
    for url in urls:
        assert (await client.post(url, json={"body": "I can help"}, headers=ravis)).status_code == 429
    assert (await client.post(urls[0], json={"body": "So can I"}, headers=minas)).status_code == 201


async def test_uploads_are_limited(client: AsyncClient, db_session: AsyncSession):
    """Every address handed out is room for a file of 5 or 10 MB that we pay for."""
    asha, ashas = await _member(db_session, 1)
    post = Post(title="Groceries", description="For a week", author_id=asha.id, category="on_ground", city="Pune")
    db_session.add(post)
    await db_session.commit()
    urls = ["/v1/uploads/profile-photo", f"/v1/uploads/post-attachment?post_id={post.id}"]
    picture = {"file_name": "me.png", "content_type": "image/png", "size_bytes": 1000}

    for number in range(30):
        assert (await client.post(urls[number % 2], json=picture, headers=ashas)).status_code == 200
    for url in urls:
        assert (await client.post(url, json=picture, headers=ashas)).status_code == 429


@pytest.mark.asyncio
async def test_sign_in_is_limited_per_visitor(client: AsyncClient):
    body = {"phone_or_email": "nobody@example.com", "otp_code": "123456"}
    visitor = {"cf-connecting-ip": "203.0.113.7"}
    for _ in range(10):
        response = await client.post("/v1/auth/token", json=body, headers=visitor)
        assert response.status_code != 429
    blocked = await client.post("/v1/auth/token", json=body, headers=visitor)
    assert blocked.status_code == 429
    assert blocked.json()["error"]["code"] == "RATE_LIMITED"
    other = await client.post("/v1/auth/token", json=body, headers={"cf-connecting-ip": "198.51.100.9"})
    assert other.status_code != 429


def _request(headers: dict[str, str], peer: str = "10.0.0.1") -> Request:
    raw = [(key.encode(), value.encode()) for key, value in headers.items()]
    return Request({"type": "http", "headers": raw, "client": (peer, 1234)})


def test_client_ip_uses_the_visitor_address_from_the_proxies():
    assert client_ip(_request({"cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1"})) == "203.0.113.7"
    assert client_ip(_request({"x-real-ip": "203.0.113.8"})) == "203.0.113.8"
    assert client_ip(_request({"x-forwarded-for": "203.0.113.9, 10.0.0.2"})) == "203.0.113.9"
    assert client_ip(_request({})) == "10.0.0.1"


def test_members_are_counted_apart_even_from_one_address():
    """Members' reads all come from the website's servers."""
    website = {"cf-connecting-ip": "203.0.113.7"}
    keys = {
        limiter._key_func(_request({**website, "authorization": f"Bearer {create_access_token(member, [], 0)}"}))
        for member in ("one", "two")
    }
    assert keys == {"member:one", "member:two"}
    # A made-up token doesn't buy a fresh count.
    assert limiter._key_func(_request({**website, "authorization": "Bearer made-up"})) == "203.0.113.7"


async def test_answers_to_signed_in_requests_are_kept_by_no_cache(client: AsyncClient):
    signed_in = await client.get("/v1/users/me", headers={"Authorization": "Bearer made-up"})
    assert signed_in.headers["cache-control"] == "private, no-store"
    assert "cache-control" not in (await client.get("/health")).headers
