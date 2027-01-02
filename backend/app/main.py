"""FastAPI application factory and configuration."""

import hmac
import logging

import sentry_sdk
from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from prometheus_fastapi_instrumentator import Instrumentator
from sentry_sdk.integrations.httpx import HttpxIntegration
from sentry_sdk.types import Event, Hint
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from sqlalchemy.exc import DataError

from app.api.v1.router import router as v1_router
from app.core.after_response import FinishFirstMiddleware, runs_on_lambda
from app.core.config import get_settings
from app.core.exceptions import (
    DuplicateException,
    EmailNotSentException,
    ExpiredException,
    ForbiddenException,
    HealAllException,
    InvalidStateException,
    NotFoundException,
    RateLimitException,
    UnauthenticatedException,
    ValidationException,
)
from app.core.limiter import limiter
from app.core.no_shared_cache import NoSharedCacheMiddleware
from app.core.origin_guard import OriginGuardMiddleware
from app.core.wake_up import WakeUpMiddleware
from app.schemas.common import ErrorInfo, ErrorResponse, HealthResponse

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
# At INFO it logs whole addresses, which can hold a member's details, a code or a key.
logging.getLogger("httpx").setLevel(logging.WARNING)


def _drop_query(record: logging.LogRecord) -> bool:
    """Log the path that was asked for, not what follows the "?": that can be a member's search."""
    if isinstance(record.args, tuple) and len(record.args) == 5:  # client, method, path, version, status
        client, method, path, *rest = record.args
        record.args = (client, method, str(path).partition("?")[0], *rest)
    return True


logging.getLogger("uvicorn.access").addFilter(_drop_query)

settings = get_settings()


def _drop_member_data(event: Event, _hint: Hint) -> Event:
    """Send Sentry the error and the route only.

    send_default_pii=False isn't enough: the rest of a request holds what a
    member wrote and their network address, and the log lines sent along with
    an error hold emails and phone numbers.
    """
    request = event.get("request") or {}
    event["request"] = {key: request[key] for key in ("method", "url") if key in request}
    event.pop("breadcrumbs", None)
    return event


def require_metrics_token(request: Request) -> None:
    """Gate /metrics: a bearer token when METRICS_TOKEN is set, else dev only."""
    settings = get_settings()
    token = settings.METRICS_TOKEN
    if not token:
        if settings.APP_ENV == "production":
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
        return
    sent = request.headers.get("authorization", "")
    if not hmac.compare_digest(sent.encode(), f"Bearer {token}".encode()):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")


def create_app() -> FastAPI:
    """Create and configure FastAPI application."""
    if settings.SENTRY_DSN:
        sentry_sdk.init(
            dsn=settings.SENTRY_DSN,
            environment=settings.APP_ENV,
            traces_sample_rate=0.1,
            send_default_pii=False,
            include_local_variables=False,
            before_send=_drop_member_data,
            before_send_transaction=_drop_member_data,
            # It records the addresses we call: see the httpx logger above.
            disabled_integrations=[HttpxIntegration()],
        )

    app = FastAPI(
        title="HealAll API",
        description="Backend API for the HealAll mutual-aid platform",
        version="0.1.0",
        docs_url="/docs" if settings.APP_DEBUG else None,
        redoc_url="/redoc" if settings.APP_DEBUG else None,
    )

    # Rate limiter state and middleware
    app.state.limiter = limiter
    app.add_middleware(SlowAPIMiddleware)

    @app.exception_handler(RateLimitExceeded)
    def rate_limit_exceeded_handler(request: Request, exc: RateLimitExceeded) -> JSONResponse:
        """Answer 429 in the API's error envelope, so the app can show the message."""
        return JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            content=ErrorResponse(
                error=ErrorInfo(
                    code="RATE_LIMITED",
                    message="Too many attempts. Please wait a few minutes and try again.",
                )
            ).model_dump(),
        )

    # CORS middleware
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_origin_regex=settings.APP_ALLOWED_ORIGIN_REGEX or None,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.add_middleware(NoSharedCacheMiddleware)

    if runs_on_lambda():
        app.add_middleware(FinishFirstMiddleware)

    # Runs before all of the above: refuse traffic that skipped Cloudflare.
    if settings.ORIGIN_VERIFY_SECRET:
        app.add_middleware(OriginGuardMiddleware, secret=settings.ORIGIN_VERIFY_SECRET)
    if runs_on_lambda():
        app.add_middleware(WakeUpMiddleware)  # the timer comes from AWS itself, not through Cloudflare

    # Include routers
    app.include_router(v1_router)

    # Prometheus metrics — /metrics (scrape endpoint for Prometheus)
    if settings.METRICS_ENABLED:
        Instrumentator(
            should_group_status_codes=False,
            should_ignore_untemplated=True,
            excluded_handlers=["/health", "/metrics"],
        ).instrument(app).expose(app, include_in_schema=False, dependencies=[Depends(require_metrics_token)])

    # Health check endpoint
    @app.get("/health", response_model=HealthResponse, tags=["health"])
    async def health_check() -> HealthResponse:
        """Health check endpoint."""
        return HealthResponse(status="healthy", version="0.1.0")

    # Exception handlers
    @app.exception_handler(HealAllException)
    async def healall_exception_handler(request: Request, exc: HealAllException) -> JSONResponse:
        """Handle custom HealAll exceptions."""
        if isinstance(exc, NotFoundException):
            status_code = status.HTTP_404_NOT_FOUND
        elif isinstance(exc, ForbiddenException):
            status_code = status.HTTP_403_FORBIDDEN
        elif isinstance(exc, UnauthenticatedException):
            status_code = status.HTTP_401_UNAUTHORIZED
        elif isinstance(exc, (DuplicateException,)):
            status_code = status.HTTP_409_CONFLICT
        elif isinstance(exc, ExpiredException):
            status_code = status.HTTP_410_GONE
        elif isinstance(exc, RateLimitException):
            status_code = status.HTTP_429_TOO_MANY_REQUESTS
        elif isinstance(exc, EmailNotSentException):
            status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        elif isinstance(exc, InvalidStateException):
            status_code = status.HTTP_409_CONFLICT
        elif isinstance(exc, ValidationException):
            status_code = status.HTTP_422_UNPROCESSABLE_ENTITY
        else:
            status_code = status.HTTP_400_BAD_REQUEST

        return JSONResponse(
            status_code=status_code,
            content=ErrorResponse(
                error=ErrorInfo(
                    code=exc.code,
                    message=exc.message,
                    details=exc.details,
                )
            ).model_dump(),
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
        """Handle Pydantic validation errors."""
        details = [{"field": ".".join(str(loc) for loc in err["loc"]), "message": err["msg"]} for err in exc.errors()]

        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content=ErrorResponse(
                error=ErrorInfo(
                    code="VALIDATION_ERROR",
                    message="Request validation failed",
                    details=details,
                )
            ).model_dump(),
        )

    @app.exception_handler(DataError)
    async def unstorable_value_handler(request: Request, exc: DataError) -> JSONResponse:
        """A value PostgreSQL can't take, such as a NUL character or a number past its largest.

        Logged because it could be one of ours, without the value: it can be something private.
        """
        route = getattr(request.scope.get("route"), "path", "an unknown route")
        logging.warning("The database refused a value on %s: %s", route, type(exc.orig).__name__)

        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content=ErrorResponse(
                error=ErrorInfo(
                    code="VALIDATION_ERROR",
                    message="Something you entered can't be used. Please check it and try again.",
                )
            ).model_dump(),
        )

    @app.exception_handler(HTTPException)
    async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
        """Handle FastAPI HTTP exceptions."""
        return JSONResponse(
            status_code=exc.status_code,
            content=ErrorResponse(
                error=ErrorInfo(
                    code="HTTP_ERROR",
                    message=exc.detail,
                )
            ).model_dump(),
        )

    @app.exception_handler(Exception)
    async def general_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        """Handle unexpected exceptions."""
        logging.error(f"Unexpected error: {exc}", exc_info=True)

        # Don't expose internal errors in production
        message = str(exc) if settings.APP_DEBUG else "An unexpected error occurred"

        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content=ErrorResponse(
                error=ErrorInfo(
                    code="INTERNAL_ERROR",
                    message=message,
                )
            ).model_dump(),
        )

    return app


app = create_app()
