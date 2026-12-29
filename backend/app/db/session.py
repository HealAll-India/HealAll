"""Database session management."""

import os
from collections.abc import AsyncGenerator

from sqlalchemy import event
from sqlalchemy.engine import ExceptionContext
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.db.url import asyncpg_url

settings = get_settings()

_db_url, _connect_args = asyncpg_url(str(settings.DATABASE_URL))

# A Lambda instance serves one request at a time, so a bigger pool only keeps
# idle connections open against Neon's connection limit while it is frozen.
# AWS_LAMBDA_FUNCTION_NAME is set for every Lambda function.
_ON_LAMBDA = bool(os.environ.get("AWS_LAMBDA_FUNCTION_NAME"))


def create_engine(url: str, connect_args: dict[str, str] | None = None) -> AsyncEngine:
    """The API's engine. Its errors never quote what a member wrote.

    An error ends up in the logs and in Sentry. Without this it lists the
    statement's values, an exact address included.
    """
    new_engine = create_async_engine(
        url,
        echo=settings.APP_DEBUG,
        hide_parameters=True,
        pool_pre_ping=True,
        pool_size=1 if _ON_LAMBDA else 5,
        max_overflow=2 if _ON_LAMBDA else 10,
        connect_args=connect_args or {},
    )
    event.listen(new_engine.sync_engine, "handle_error", _drop_detail)
    return new_engine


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


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Get database session dependency."""
    async with async_session_maker() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()
