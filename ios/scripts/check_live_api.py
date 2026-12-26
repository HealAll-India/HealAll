"""Compares the live API with this repo's code, and checks its signed-out answers.

Read-only: it signs in to nothing and creates nothing. It prints field names,
counts and statuses, never what members wrote.

    PYTHONPATH=backend python ios/scripts/check_live_api.py https://api.healallindia.com
"""

import json
import sys
import time
import urllib.error
import urllib.request
from uuid import uuid4

BASE = sys.argv[1].rstrip("/")
problems: list[str] = []


def call(method: str, path: str, body: dict | None = None, token: str | None = None) -> tuple[int, object, float]:
    headers = {"Accept": "application/json", "Content-Type": "application/json", "User-Agent": "HealAll-iOS-check"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    start = time.monotonic()
    try:
        with urllib.request.urlopen(request, timeout=40) as response:
            status, raw = response.status, response.read()
    except urllib.error.HTTPError as error:
        status, raw = error.code, error.read()
    try:
        return status, json.loads(raw), time.monotonic() - start
    except ValueError:
        return status, None, time.monotonic() - start


def expect(name: str, ok: bool, detail: str) -> None:
    print(f"{'ok  ' if ok else 'FAIL'} {name}: {detail}")
    if not ok:
        problems.append(name)


def check_schema() -> None:
    from app.main import app  # The code in this checkout.

    mine = json.loads(json.dumps(app.openapi()))
    status, live, _ = call("GET", "/openapi.json")
    if status != 200 or not isinstance(live, dict):
        print(f"note schema: the live API doesn't publish one (HTTP {status})")
        return
    for part in ("paths", "components"):
        same = mine.get(part) == live.get(part)
        expect(f"schema {part}", same, "same as this repo's code" if same else "differs from this repo's code")
        if not same:
            a, b = mine.get(part, {}), live.get(part, {})
            if part == "components":
                a, b = a.get("schemas", {}), b.get("schemas", {})
            print("     differs in:", sorted(k for k in a.keys() | b.keys() if a.get(k) != b.get(k))[:40])


def check_public_feed() -> None:
    status, feed, seconds = call("GET", "/v1/public/posts?page=1")
    fields = {"items", "page", "total", "has_next"}
    good = status == 200 and isinstance(feed, dict) and fields <= feed.keys()
    expect("public requests", good, f"HTTP {status} in {seconds:.1f} s")
    if good:
        print(f"     {len(feed['items'])} on the first page, {feed['total']} in all")
        if not feed["items"]:
            print("note fields: no open requests, so there is nothing to check them on")
            print("note the site's public totals:", call("GET", "/v1/public/stats")[1])
            return
        needed = {"id", "title", "description", "category", "urgency", "city", "status", "author", "created_at"}
        author = {"id", "name", "verification_level"}
        whole = all(needed <= post.keys() and author <= post["author"].keys() for post in feed["items"])
        expect("fields the app needs", whole, "present on every request" if whole else "missing on some")
        private = {"address", "pincode", "latitude", "longitude", "email", "phone"}
        leaked = {key for post in feed["items"] for key in private & (post.keys() | post["author"].keys())}
        expect("private fields", not leaked, "none shown to visitors" if not leaked else f"shown: {sorted(leaked)}")


def check_refusals() -> None:
    # Every refusal has to carry the error format the app reads its messages from.
    for name, method, path, body, token, wanted in [
        ("feed without signing in", "GET", "/v1/feed", None, None, {401, 403}),
        ("profile without signing in", "GET", "/v1/users/me", None, None, {401, 403}),
        ("feed with a made-up token", "GET", "/v1/feed", None, "not.a.token", {401}),
        ("renewing with no session", "POST", "/v1/auth/refresh", None, None, {401}),
        ("a request that doesn't exist", "GET", f"/v1/public/posts/{uuid4()}", None, None, {404}),
        ("an empty sign-in form", "POST", "/v1/auth/token", {}, None, {422}),
    ]:
        status, answer, _ = call(method, path, body, token)
        error = answer.get("error") if isinstance(answer, dict) else None
        readable = isinstance(error, dict) and isinstance(error.get("message"), str)
        expect(name, status in wanted and readable, f"HTTP {status}, {'readable' if readable else 'NO readable'} message")


for _ in range(3):
    http, _, took = call("GET", "/health")
    expect("health", http == 200, f"HTTP {http} in {took:.1f} s")
check_schema()
check_public_feed()
check_refusals()
print(f"\n{len(problems)} problem(s): {problems}" if problems else "\nEverything matches.")
sys.exit(bool(problems))
