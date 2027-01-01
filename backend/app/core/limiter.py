"""HTTP rate limiter instance shared across the application.

Route limits only apply when ``@router.<method>(...)`` is the OUTER decorator
and ``@limiter.limit(...)`` sits directly above the function. The reverse
order registers the undecorated function with FastAPI, so the limit silently
never runs (tests/test_rate_limits.py guards this).

A plain limit counts each address apart. On a route with an id in its path use
``@limiter.shared_limit(..., scope="...")``, or a member gets a fresh count with
every post, chat or case.
"""

from ipaddress import IPv6Address, ip_address

from fastapi import Request
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.core.config import Settings, get_settings
from app.core.security import decode_access_token

# Set by the proxies in front of the API, most specific first: Cloudflare's
# visitor IP, then the client IP from the hosting edge.
_CLIENT_IP_HEADERS = ("cf-connecting-ip", "x-real-ip", "x-forwarded-for")


def client_ip(request: Request) -> str:
    """Rate-limit key: the visitor's IP, not the proxy's.

    Uvicorn sees the proxy's address, so ``get_remote_address`` alone would
    put every visitor in one shared bucket. A caller who reaches the origin
    directly can forge these headers to pick a fresh bucket, which is no
    weaker than having no limit; serving the API only through the proxy
    closes that.
    """
    for header in _CLIENT_IP_HEADERS:
        value = request.headers.get(header, "")
        first = value.split(",")[0].strip()
        if first:
            return first
    return get_remote_address(request)


def client_network(request: Request) -> str:
    """Like ``client_ip``, but a whole IPv6 /64 counts as one visitor.

    One connection usually holds a /64, so its owner could otherwise use a new
    address for every request.
    """
    ip = client_ip(request)
    try:
        address = ip_address(ip)
    except ValueError:
        return ip
    if isinstance(address, IPv6Address) and address.ipv4_mapped is None:
        return f"{IPv6Address(int(address) >> 64 << 64)}/64"
    return ip


def member_or_network(request: Request) -> str:
    """Rate-limit key: the member when signed in, wherever they connect from.

    Phones on one mobile network share an IP, someone copying data can change
    theirs, and members' reads arrive through the website, whose servers would
    otherwise count as one visitor. Without a valid token it is the visitor.
    """
    token = request.headers.get("authorization", "").removeprefix("Bearer ")
    try:
        return f"member:{decode_access_token(token)['sub']}"
    except (ValueError, KeyError):
        return client_network(request)


def storage_uri(settings: Settings) -> str | None:
    """Where the rate-limit counters live.

    In production they go to Redis, so every API instance shares one count.
    On Lambda each instance is its own process, and in-memory counters would
    let a caller multiply every limit by the number of warm instances.
    Elsewhere (local, tests) they stay in memory.
    """
    if settings.APP_ENV == "production" and settings.REDIS_URL:
        return settings.REDIS_URL
    return None


_STORAGE_URI = storage_uri(get_settings())

limiter = Limiter(
    key_func=member_or_network,
    default_limits=["200/minute"],
    storage_uri=_STORAGE_URI,
    # If Redis is unreachable, keep limiting per instance instead of failing
    # every request; slowapi switches back once Redis answers again.
    in_memory_fallback_enabled=_STORAGE_URI is not None,
    key_prefix="healall-rl",
)
