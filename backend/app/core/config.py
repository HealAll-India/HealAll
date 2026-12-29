"""Application configuration using Pydantic Settings."""

import json
import os
import re
from functools import lru_cache
from typing import Literal

from pydantic import Field, PostgresDsn, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # App
    APP_ENV: Literal["development", "staging", "production"] = "development"
    APP_DEBUG: bool = True
    APP_SECRET_KEY: str

    # Comma-separated string kept as str so pydantic-settings does not try to
    # JSON-decode values like "http://localhost:3000" from environment vars.
    APP_ALLOWED_ORIGINS: str = "http://localhost:3000"

    # Optional regex matched against the Origin header. Useful for Vercel
    # preview deploys (frontend-git-*-*.vercel.app) which have a dynamic
    # hostname per branch. Empty string = no regex match (only the explicit
    # APP_ALLOWED_ORIGINS list is honored).
    APP_ALLOWED_ORIGIN_REGEX: str = ""

    # Whether people who aren't signed in can read announcements. The website has
    # its own switch for showing them the button (lib/data/announcements.ts).
    ANNOUNCEMENTS_PUBLIC: bool = True

    # Database
    DATABASE_URL: PostgresDsn

    # Redis
    REDIS_URL: str = "redis://localhost:6379/0"

    # JWT
    JWT_SECRET_KEY: str
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    JWT_REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    # S3
    S3_ENDPOINT_URL: str = "http://localhost:9000"
    S3_ACCESS_KEY: str = "minioadmin"
    S3_SECRET_KEY: str = "minioadmin"
    S3_BUCKET_MEDIA: str = "healall-media"
    S3_BUCKET_IDENTITY: str = "healall-identity-ephemeral"
    S3_REGION: str = "us-east-1"

    # SMS
    SMS_PROVIDER: str = "stub"
    SMS_API_KEY: str = ""
    SMS_SENDER_ID: str = "HEALAL"

    # Email
    EMAIL_PROVIDER: str = "stub"
    EMAIL_SMTP_HOST: str = ""
    EMAIL_SMTP_PORT: int = 587
    EMAIL_SMTP_USER: str = ""
    EMAIL_SMTP_PASSWORD: str = ""
    EMAIL_FROM: str = "noreply@healall.in"

    # SMTP
    SMTP_HOST: str | None = None
    SMTP_PORT: int = 587
    SMTP_USER: str | None = None
    SMTP_PASSWORD: str | None = None
    SMTP_FROM_EMAIL: str | None = "noreply@healall.in"
    SMTP_FROM_NAME: str | None = "HealAll"

    # Sign-in by WhatsApp: people message us, and Meta's webhook tells us who
    # they are. We send nothing, so there is no access token here. Off until the
    # switch is on AND all four are set.
    WHATSAPP_SIGN_IN_ENABLED: bool = False
    # Until this is true too, only a browser that opened /whatsapp-test shows the
    # button. That lets the team try it, with Meta's free test number if need be.
    WHATSAPP_SIGN_IN_PUBLIC: bool = False
    # Meta's id for our number, then the number itself, with country code.
    WHATSAPP_PHONE_NUMBER_ID: str | None = None
    WHATSAPP_NUMBER: str | None = None
    # Meta signs every webhook call with the app secret.
    WHATSAPP_APP_SECRET: str | None = None
    # Any random string; typed into Meta's webhook form so it can check the address.
    WHATSAPP_VERIFY_TOKEN: str | None = None

    # ID verification (optional for members). Off unless explicitly enabled.
    # The Aadhaar option also needs UIDAI's certificates in app/certs/uidai.
    ID_VERIFICATION_ENABLED: bool = False

    # Resend
    RESEND_API_KEY: str | None = None

    # Issue-report fan-out (landing-page feedback form)
    # GITHUB_TOKEN is a fine-grained PAT with Issues: read-and-write
    GITHUB_TOKEN: str | None = None
    GITHUB_REPO: str = "HealAll-India/HealAll"
    ISSUE_REPORT_EMAIL_TO: str | None = None

    # Google OAuth
    GOOGLE_CLIENT_ID: str | None = None

    # Sentry
    SENTRY_DSN: str = ""

    # Metrics
    METRICS_ENABLED: bool = True
    # Bearer token Prometheus must send to read /metrics. In production
    # /metrics answers 404 unless this is set.
    METRICS_TOKEN: str | None = None

    # Shared secret Cloudflare sends as X-Origin-Verify. When set, requests
    # without it get 403, so nobody can skip Cloudflare by calling API
    # Gateway directly. Unset (local dev, Railway): no check.
    ORIGIN_VERIFY_SECRET: str | None = None

    # Accounts a day that can be made without an invite code once a head admin
    # opens sign-up. Each one costs an email (Resend's free plan sends 100 a
    # day, sign-in codes included) and may need a moderator.
    OPEN_SIGNUP_DAILY_LIMIT: int = Field(default=50, ge=0)

    # Cloudflare Turnstile, for sign-ups without an invite code. The site key is
    # public. The check is off, and production sign-up can't be opened, until
    # the secret is set.
    TURNSTILE_SITE_KEY: str = "0x4AAAAAAHEADnfme9wOfkzS"
    TURNSTILE_SECRET_KEY: str | None = None

    # Sign-in for app store reviewers, who can't read the account's inbox. A
    # code requested for this one address is always REVIEW_LOGIN_CODE instead
    # of a random one. Off unless both are set; set them only while an app is
    # in review. See auth_service.review_code_for for its limits.
    REVIEW_LOGIN_EMAIL: str | None = None
    REVIEW_LOGIN_CODE: str | None = Field(default=None, pattern=r"^\d{6}$")

    # Community verification
    COMMUNITY_VERIFY_THRESHOLD: int = Field(default=3, ge=1)

    # AI report triage (moderator assist, human decides). Off unless explicitly
    # enabled AND at least one provider key is set.
    AI_TRIAGE_ENABLED: bool = False
    GROQ_API_KEY: str | None = None
    GROQ_MODEL: str = "openai/gpt-oss-20b"
    GEMINI_API_KEY: str | None = None
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"
    AI_TRIAGE_TIMEOUT_SECONDS: float = Field(default=8.0, gt=0, le=30)
    AI_TRIAGE_RATE_LIMIT_PER_HOUR: int = Field(default=60, ge=1)

    # Web push (browser and Android notifications). Off, and every send a
    # no-op, until both VAPID keys are set. Generate the pair once and keep
    # the private key secret: rotating it invalidates every subscription.
    VAPID_PUBLIC_KEY: str | None = None
    VAPID_PRIVATE_KEY: str | None = None
    VAPID_SUBJECT: str = "mailto:hello@healallindia.com"

    @property
    def ai_triage_active(self) -> bool:
        """True only when the flag is on and a provider key is configured."""
        return self.AI_TRIAGE_ENABLED and bool(self.GROQ_API_KEY or self.GEMINI_API_KEY)

    @property
    def push_enabled(self) -> bool:
        """True only when both VAPID keys are configured."""
        return bool(self.VAPID_PUBLIC_KEY and self.VAPID_PRIVATE_KEY)

    @property
    def whatsapp_sign_in_active(self) -> bool:
        """True only when the switch is on and every Meta setting is there."""
        return self.WHATSAPP_SIGN_IN_ENABLED and all(
            (
                self.whatsapp_number_digits,
                self.WHATSAPP_PHONE_NUMBER_ID,
                self.WHATSAPP_APP_SECRET,
                self.WHATSAPP_VERIFY_TOKEN,
            )
        )

    @property
    def whatsapp_number_digits(self) -> str:
        """Our WhatsApp number the way wa.me links want it: country code first, digits only."""
        return re.sub(r"\D", "", self.WHATSAPP_NUMBER or "")

    @property
    def allowed_origins(self) -> list[str]:
        """Parse comma-separated APP_ALLOWED_ORIGINS into a list."""
        return [o.strip() for o in self.APP_ALLOWED_ORIGINS.split(",") if o.strip()]

    @field_validator("APP_ALLOWED_ORIGIN_REGEX")
    @classmethod
    def validate_origin_regex(cls, v: str) -> str:
        """Validate regex pattern for allowed origins."""
        if not v:
            return v
        try:
            re.compile(v)
        except re.error as exc:
            raise ValueError(f"Invalid APP_ALLOWED_ORIGIN_REGEX: {exc}") from exc
        return v

    @model_validator(mode="after")
    def no_debug_in_production(self) -> "Settings":
        """Production never runs in debug, even if APP_DEBUG is left unset.

        APP_DEBUG defaults to True for local work. In production it would
        publish /docs, put exception text in 500 responses, log every SQL
        statement with its parameters, and drop the Secure flag on the
        refresh cookie.
        """
        if self.APP_ENV == "production":
            self.APP_DEBUG = False
        return self


def _fill_env(raw: str) -> None:
    """Set each setting in a JSON object, unless the environment already has it."""
    values = json.loads(raw)
    if not isinstance(values, dict):
        raise ValueError("The app's secrets must be a JSON object of setting names to values")
    for name, value in values.items():
        if value is None or value == "":
            continue
        os.environ.setdefault(str(name), str(value))


def load_aws_parameter_into_env() -> bool:
    """Copy the app's secrets from AWS Parameter Store into the environment.

    On Lambda, APP_SECRETS_PARAMETER names one encrypted parameter whose value
    is a JSON object of setting names to values (APP_SECRET_KEY, DATABASE_URL,
    ...). Keeping them there instead of in the function's environment means
    nobody who can only read the function's configuration can read the
    secrets. Variables already set in the environment win, so a local override
    still works. Without APP_SECRETS_PARAMETER this returns False.
    """
    name = os.environ.get("APP_SECRETS_PARAMETER", "").strip()
    if not name:
        return False
    import boto3  # only needed on AWS

    client = boto3.client("ssm", region_name=os.environ.get("AWS_REGION"))
    _fill_env(client.get_parameter(Name=name, WithDecryption=True)["Parameter"]["Value"])
    return True


def load_aws_secret_into_env() -> None:
    """The same from Secrets Manager, where the secrets used to live (APP_SECRETS_ARN)."""
    secret_id = os.environ.get("APP_SECRETS_ARN", "").strip()
    if not secret_id:
        return
    import boto3  # only needed on AWS

    client = boto3.client("secretsmanager", region_name=os.environ.get("AWS_REGION"))
    raw = client.get_secret_value(SecretId=secret_id)["SecretString"]
    _fill_env(raw)


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings."""
    if not load_aws_parameter_into_env():
        load_aws_secret_into_env()
    return Settings()
