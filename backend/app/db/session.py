"""Database session management."""

import os
import time
from collections.abc import AsyncGenerator
from typing import Any

from fastapi import Request
from sqlalchemy import event
from sqlalchemy.engine import ExceptionContext
from sqlalchemy.exc import DisconnectionError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.db.url import asyncpg_url

settings = get_settings()

_db_url, _connect_args = asyncpg_url(str(settings.DATABASE_URL))

# A Lambda instance serves one request at a time, and one request bundles at
# most four reads side by side (app/api/v1/batch.py). A bigger pool would only
# keep idle connections open against Neon's connection limit.
# AWS_LAMBDA_FUNCTION_NAME is set for every Lambda function.
_ON_LAMBDA = bool(os.environ.get("AWS_LAMBDA_FUNCTION_NAME"))

# The database is in another region, so every exchange with it costs tens of
# milliseconds. SQLAlchemy's pool_pre_ping spends three on each request; a
# connection that answered this recently is used without asking again.
_CHECK_AFTER_IDLE_SECONDS = 20.0


def create_engine(url: str, connect_args: dict[str, str] | None = None) -> AsyncEngine:
    """The API's engine. Its errors never quote what a member wrote.

    An error ends up in the logs and in Sentry. Without this it lists the
    statement's values, an exact address included.
    """
    new_engine = create_async_engine(
        url,
        echo=settings.APP_DEBUG,
        hide_parameters=True,
        pool_size=4 if _ON_LAMBDA else 5,
        max_overflow=2 if _ON_LAMBDA else 10,
        connect_args=connect_args or {},
    )
    _ask_less_at_first(new_engine)
    event.listen(new_engine.sync_engine, "handle_error", _drop_detail)
    event.listen(new_engine.sync_engine, "checkin", _note_use)
    event.listen(new_engine.sync_engine, "checkout", _check_if_idle)
    return new_engine


def _ask_less_at_first(new_engine: AsyncEngine) -> None:
    """Save ten exchanges with the database on an instance's first connection.

    SQLAlchemy asks PostgreSQL four things about itself, over half a second at
    this distance and paid by whoever arrives when no instance is awake. The
    server sent two of them while connecting. The other two are PostgreSQL's
    defaults, which this database keeps.
    """
    dialect: Any = new_engine.sync_engine.dialect

    def sent_on_connect(connection: Any) -> Any:
        return connection.connection.driver_connection

    def note_escapes(connection: Any) -> None:
        dialect._backslash_escapes = sent_on_connect(connection).get_settings().standard_conforming_strings == "off"

    def version(connection: Any) -> tuple[int, int]:
        sent = sent_on_connect(connection).get_server_version()
        return sent.major, sent.micro  # asyncpg calls 16.4 "16.0.4"

    dialect._get_server_version_info = version
    dialect._set_backslash_escapes = note_escapes
    dialect._get_default_schema_name = lambda _connection: "public"
    dialect.get_default_isolation_level = lambda _connection: "READ COMMITTED"


def _note_use(_connection: Any, record: Any) -> None:
    # The wall clock on purpose: Lambda freezes an idle instance, and a
    # monotonic clock may not count the time it spent frozen.
    record.info["used_at"] = time.time()


def _check_if_idle(connection: Any, record: Any, _proxy: Any) -> None:
    """Ask a connection that sat idle whether it still works. If not, the pool opens a new one."""
    used_at = record.info.get("used_at")
    if used_at is None or 0 <= time.time() - used_at < _CHECK_AFTER_IDLE_SECONDS:
        return  # just opened, or used a moment ago
    try:
        # A plain query with nothing in it: one exchange, and safe behind PgBouncer.
        connection.run_async(lambda driver: driver.execute(";"))
    except Exception as error:
        raise DisconnectionError("The idle connection was closed") from error


def _drop_detail(context: ExceptionContext) -> None:
    """Remove PostgreSQL's DETAIL, which quotes the row or key that failed.

    The driver's error and SQLAlchemy's copy of it each have one. Tracebacks
    print the first and Sentry sends the second. SQLAlchemy 2.0 also puts it
    in the messages of its copy and of the error it raises.
    """
    error: BaseException | None = context.original_exception
    while error is not None:
        if getattr(error, "detail", None):
            error.detail = None  # type: ignore[attr-defined]
        _cut_detail(error)
        error = error.__cause__
    if context.sqlalchemy_exception is not None:
        _cut_detail(context.sqlalchemy_exception)


def _cut_detail(error: BaseException) -> None:
    error.args = tuple(arg.partition("\nDETAIL:")[0] if isinstance(arg, str) else arg for arg in error.args)


engine = create_engine(_db_url, _connect_args)

# Create session factory
async_session_maker = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)

# For reads: every statement stands on its own, so there is no BEGIN and no
# COMMIT, two exchanges fewer. Same connections as ``engine``.
read_engine = engine.execution_options(isolation_level="AUTOCOMMIT")


async def get_db(request: Request) -> AsyncGenerator[AsyncSession, None]:
    """Get database session dependency.

    A GET runs without a transaction. PostgreSQL's default already lets each
    statement see the newest data, so reads return the same thing. A GET route
    may write with one statement (it is saved at once); one that needs two
    writes to succeed or fail together must use ``async_session_maker``.
    """
    bind = read_engine if request.method in ("GET", "HEAD") else engine
    async with async_session_maker(bind=bind) as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()
