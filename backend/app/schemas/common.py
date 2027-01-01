"""Common schemas used across the API."""

from typing import Any

from pydantic import AfterValidator, BaseModel, Field


def _not_null(value: Any) -> Any:
    if value is None:
        raise ValueError("can be left out, but not emptied")
    return value


# For a field of a PATCH body that everyone has: left out it stays as it was, null is refused.
NotNull = AfterValidator(_not_null)


class ErrorDetail(BaseModel):
    """Validation error detail."""

    field: str
    message: str


class ErrorResponse(BaseModel):
    """Standard error response."""

    error: "ErrorInfo"


class ErrorInfo(BaseModel):
    """Error information."""

    code: str
    message: str
    details: list[ErrorDetail] = Field(default_factory=list)


class HealthResponse(BaseModel):
    """Health check response."""

    status: str = "healthy"
    version: str = "0.1.0"
