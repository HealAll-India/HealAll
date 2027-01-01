"""The database is in another region: a request must not make exchanges with it that it can do without."""

import time

import pytest
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import create_async_engine

from app.db import session as db_session_module
from app.db.session import create_engine
from tests.conftest import TEST_DATABASE_URL, ensure_test_database_exists


@pytest.fixture
async def pooled():
    await ensure_test_database_exists(TEST_DATABASE_URL)
    engine = create_engine(TEST_DATABASE_URL)
    yield engine
    await engine.dispose()


async def _backend(engine) -> int:
    async with engine.connect() as connection:
        return await connection.scalar(text("SELECT pg_backend_pid()"))


async def _kill(pid: int, engine) -> None:
    other = create_engine(TEST_DATABASE_URL)
    async with other.connect() as connection:
        await connection.execute(text("SELECT pg_terminate_backend(:pid)"), {"pid": pid})
    await other.dispose()


async def test_an_idle_connection_that_was_closed_is_replaced(pooled, monkeypatch):
    first = await _backend(pooled)
    await _kill(first, pooled)
    later = time.time() + 60
    monkeypatch.setattr(db_session_module.time, "time", lambda: later)

    assert await _backend(pooled) != first


async def test_a_connection_used_a_moment_ago_is_not_checked(pooled, monkeypatch):
    checks = []
    monkeypatch.setattr(db_session_module, "DisconnectionError", AssertionError)
    first = await _backend(pooled)

    @event.listens_for(pooled.sync_engine, "checkout")
    def _note(connection, record, _proxy):
        checks.append(time.time() - record.info["used_at"])

    assert await _backend(pooled) == first
    assert checks[0] < 20


async def test_a_get_runs_without_a_transaction_and_other_methods_with_one(monkeypatch):
    from starlette.requests import Request

    await ensure_test_database_exists(TEST_DATABASE_URL)
    engine = create_engine(TEST_DATABASE_URL)
    monkeypatch.setattr(db_session_module, "engine", engine)
    monkeypatch.setattr(db_session_module, "read_engine", engine.execution_options(isolation_level="AUTOCOMMIT"))

    async def same_transaction(method: str) -> bool:
        """Two statements share one transaction id only inside a transaction."""
        sessions = db_session_module.get_db(Request({"type": "http", "method": method}))
        session = await anext(sessions)
        ids = [await session.scalar(text("SELECT txid_current()")) for _ in range(2)]
        with pytest.raises(StopAsyncIteration):
            await anext(sessions)
        return ids[0] == ids[1]

    # In this order: the pool hands the GET's connection to the POST, which must get its transaction back.
    assert await same_transaction("GET") is False
    assert await same_transaction("POST") is True
    await engine.dispose()


async def test_what_we_tell_sqlalchemy_is_what_the_database_answers(pooled):
    asked = create_async_engine(TEST_DATABASE_URL)
    statements = []
    event.listen(pooled.sync_engine, "before_cursor_execute", lambda *args: statements.append(args[2]))
    for engine in (asked, pooled):
        async with engine.connect() as connection:
            await connection.execute(text("SELECT 1"))
    await asked.dispose()

    ours, theirs = pooled.dialect, asked.dialect
    assert ours.server_version_info[:2] == theirs.server_version_info[:2]
    assert ours.default_schema_name == theirs.default_schema_name
    assert ours.default_isolation_level == theirs.default_isolation_level
    assert ours._backslash_escapes == theirs._backslash_escapes
    assert statements == ["SELECT 1"]
