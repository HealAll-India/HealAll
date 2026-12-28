"""What a member wrote must not reach the logs or Sentry when saving it fails."""

import logging
import traceback

import pytest
from sentry_sdk.utils import get_error_message
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app import main
from app.db.session import create_engine
from app.models.post import Post
from app.models.user import User

ADDRESS = "12 Lotus Lane, Kothrud"
EMAIL = "asha@example.com"


def _member(phone: str) -> User:
    return User(name="Asha", phone=phone, email=EMAIL, city="Pune", age_range="25-34", roles=["helper"])


async def test_database_errors_name_the_problem_but_not_the_values(engine: AsyncEngine) -> None:
    ours = create_engine(engine.url.render_as_string(hide_password=False))
    try:
        async with AsyncSession(ours) as db:
            db.add(_member("+919811100001"))
            await db.commit()

            # PostgreSQL's own message quotes the whole row for the first, and the email for the second.
            no_author = Post(title="Help", description="Please help.", category="other", city="Pune", address=ADDRESS)
            for row, column in [(no_author, "author_id"), (_member("+919811100002"), "email")]:
                db.add(row)
                with pytest.raises(DBAPIError) as failed:
                    await db.flush()
                await db.rollback()
                logged = "".join(traceback.format_exception(failed.value))
                assert column in logged
                error: BaseException | None = failed.value
                while error is not None:
                    logged += get_error_message(error)  # what Sentry sends
                    error = error.__cause__
                assert ADDRESS not in logged
                assert EMAIL not in logged
    finally:
        await ours.dispose()


def test_sentry_gets_no_request_bodies_or_variables(monkeypatch: pytest.MonkeyPatch) -> None:
    options: dict[str, object] = {}
    monkeypatch.setattr(main.settings, "SENTRY_DSN", "https://key@sentry.example.com/1")
    monkeypatch.setattr(main.sentry_sdk, "init", lambda **given: options.update(given))

    main.create_app()

    assert options["max_request_body_size"] == "never"
    assert options["include_local_variables"] is False
    assert options["send_default_pii"] is False


def test_web_addresses_we_call_are_not_logged() -> None:
    assert not logging.getLogger("httpx").isEnabledFor(logging.INFO)
