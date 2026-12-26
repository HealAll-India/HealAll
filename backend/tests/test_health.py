"""Test health check endpoint and app start-up."""

import os
import pathlib
import subprocess
import sys

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_health_check(client: AsyncClient):
    """Test the health check endpoint."""
    response = await client.get("/health")

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "healthy"
    assert "version" in data


def test_app_starts_with_error_reporting_on():
    """Production sets SENTRY_DSN and CI doesn't, so only this test runs the Sentry set-up.

    A separate process, so the Sentry client doesn't leak into other tests.
    """
    code = (
        "import sentry_sdk, app.main; "
        "options = sentry_sdk.get_client().options; "
        "assert options['dsn'] and options['send_default_pii'] is False"
    )
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=pathlib.Path(__file__).parent.parent,
        env={**os.environ, "SENTRY_DSN": "https://public@sentry.invalid/1"},
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert result.returncode == 0, result.stderr[-2000:]
