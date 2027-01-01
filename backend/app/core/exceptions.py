"""Custom exception classes."""


class HealAllException(Exception):
    """Base exception for HealAll application."""

    def __init__(self, code: str, message: str, details: list[dict[str, str]] | None = None):
        self.code = code
        self.message = message
        self.details = details or []
        super().__init__(message)


class ValidationException(HealAllException):
    """Validation error."""

    def __init__(self, message: str, details: list[dict[str, str]] | None = None):
        super().__init__("VALIDATION_ERROR", message, details)


class InvalidOTPException(ValidationException):
    """A wrong OTP guess. The route must commit before re-raising it, so the
    guess still counts towards OTP_MAX_ATTEMPTS when get_db rolls back."""


class UnauthenticatedException(HealAllException):
    """Authentication required."""

    def __init__(self, message: str = "Authentication required"):
        super().__init__("UNAUTHENTICATED", message)


class ForbiddenException(HealAllException):
    """Insufficient permissions."""

    def __init__(self, message: str = "Insufficient permissions"):
        super().__init__("FORBIDDEN", message)


class NotFoundException(HealAllException):
    """Resource not found."""

    def __init__(self, message: str = "Resource not found"):
        super().__init__("NOT_FOUND", message)


class DuplicateException(HealAllException):
    """Duplicate resource."""

    def __init__(self, message: str):
        super().__init__("DUPLICATE", message)


class ExpiredException(HealAllException):
    """Resource expired."""

    def __init__(self, message: str):
        super().__init__("EXPIRED", message)


class RateLimitException(HealAllException):
    """Rate limit exceeded."""

    def __init__(self, message: str = "Too many requests"):
        super().__init__("RATE_LIMITED", message)


class EmailNotSentException(HealAllException):
    """A sign-in code certainly didn't go out."""

    def __init__(self) -> None:
        super().__init__(
            "EMAIL_NOT_SENT",
            "We can't send codes by email right now, so yours wasn't sent. Use Google instead, or try again later.",
        )


class InvalidStateException(HealAllException):
    """Invalid state transition."""

    def __init__(self, message: str):
        super().__init__("INVALID_STATE_TRANSITION", message)
