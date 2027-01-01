"""Pytest configuration and fixtures."""

import asyncio
from collections.abc import AsyncGenerator, Awaitable, Callable

import asyncpg
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core import cache
from app.core.limiter import limiter
from app.db.session import get_db
from app.main import app
from app.models.base import Base

# Test database URL
TEST_DATABASE_URL = "postgresql+asyncpg://healall:changeme@localhost:5432/healall_test"


async def ensure_test_database_exists(database_url: str) -> None:
    """Create the test database when it does not already exist."""
    url = make_url(database_url)
    db_name = url.database
    if not db_name:
        raise RuntimeError("Test database name is missing in TEST_DATABASE_URL")

    admin_conn = await asyncpg.connect(
        user=url.username,
        password=url.password,
        host=url.host,
        port=url.port or 5432,
        database="postgres",
    )
    try:
        exists = await admin_conn.fetchval(
            "SELECT 1 FROM pg_database WHERE datname = $1",
            db_name,
        )
        if not exists:
            await admin_conn.execute(f'CREATE DATABASE "{db_name}"')
    finally:
        await admin_conn.close()


@pytest.fixture(autouse=True)
def reset_rate_limits():
    """Each test starts with empty rate-limit buckets (all test requests share one IP)."""
    limiter.reset()


@pytest.fixture(autouse=True)
def forget_public_answers():
    """Each test starts without the last one's public answers, kept in memory while Redis can't be used.

    The app's Redis client belongs to the first test's event loop, so later tests often can't use it.
    """
    cache._local.clear()


@pytest.fixture(scope="function")
async def engine():
    """Create a test database engine."""
    await ensure_test_database_exists(TEST_DATABASE_URL)
    test_engine = create_async_engine(TEST_DATABASE_URL, echo=False)

    # Create all tables
    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    yield test_engine

    # Drop all tables
    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)

    await test_engine.dispose()


@pytest.fixture
async def db_session(engine) -> AsyncGenerator[AsyncSession, None]:
    """Create a test database session."""
    async_session = async_sessionmaker(
        engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    async with async_session() as session:
        yield session
        await session.rollback()


@pytest.fixture
def until_blocked(engine) -> Callable[[int, int], Awaitable[None]]:
    """Waits until one database session is stuck on a lock that another holds. Takes their ``pg_backend_pid()``."""

    async def wait(waiting: int, holding: int) -> None:
        async with asyncio.timeout(5), engine.connect() as connection:
            while holding not in await connection.scalar(select(func.pg_blocking_pids(waiting))):
                pass

    return wait


@pytest.fixture
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    """Create a test client."""

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac

    app.dependency_overrides.clear()


@pytest.fixture(autouse=True)
def _email_is_up(monkeypatch: pytest.MonkeyPatch) -> None:
    """One test's refused email must not stop another's codes."""
    from app.services import notification_service

    monkeypatch.setattr(notification_service, "_email_down_until", 0.0)
