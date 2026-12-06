from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import quote_plus
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _resolve_env_file() -> str | None:
    """Locate .env in backend/ or repository root without failing if absent."""
    candidates = [
        Path.cwd() / ".env",
        Path(__file__).resolve().parents[2] / ".env",
        Path(__file__).resolve().parents[3] / ".env",
    ]
    for path in candidates:
        if path.is_file():
            return str(path)
    return None


class Settings(BaseSettings):
    """Typed, validated application configuration loaded from environment/.env."""

    model_config = SettingsConfigDict(
        env_file=_resolve_env_file(),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Application
    APP_NAME: str = Field(default="GreenBasket", min_length=1)
    APP_ENV: Literal["development", "staging", "production", "test"] = "development"
    APP_HOST: str = "0.0.0.0"
    APP_PORT: int = Field(default=8000, ge=1, le=65535)
    APP_DEBUG: bool = False
    APP_TIMEZONE: str = "Asia/Kolkata"
    LOG_LEVEL: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"

    # SQL Server
    DB_HOST: str = Field(..., min_length=1)
    DB_PORT: int = Field(default=1433, ge=1, le=65535)
    DB_NAME: str = Field(..., min_length=1)
    DB_USER: str = ""
    DB_PASSWORD: str = ""
    DB_TRUSTED_CONNECTION: bool = False
    DB_DRIVER: str = Field(default="ODBC Driver 18 for SQL Server", min_length=1)
    DB_ENCRYPT: bool = True
    DB_TRUST_SERVER_CERTIFICATE: bool = False
    DB_POOL_SIZE: int = Field(default=10, ge=1, le=100)
    DB_MAX_OVERFLOW: int = Field(default=20, ge=0, le=100)
    DATABASE_URL_OVERRIDE: str | None = None

    # Authentication
    AUTH_SECRET_KEY: str = Field(..., min_length=16)
    AUTH_ALGORITHM: str = "HS256"
    AUTH_ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=15, ge=1, le=1440)
    AUTH_REFRESH_TOKEN_EXPIRE_DAYS: int = Field(default=7, ge=1, le=90)
    AUTH_PASSWORD_MIN_LENGTH: int = Field(default=12, ge=8, le=128)
    AUTH_LOGIN_RATE_LIMIT: int = Field(default=5, ge=1, le=1000)
    AUTH_LOGIN_RATE_WINDOW_SECONDS: int = Field(default=60, ge=10, le=3600)
    AUTH_REQUIRE_TERMS_ACCEPTANCE: bool = True
    AUTH_COOKIE_SECURE: bool = False
    AUTH_COOKIE_SAMESITE: Literal["lax", "strict", "none"] = "lax"
    AUTH_REFRESH_COOKIE_NAME: str = "gm_refresh_token"
    AUTH_CSRF_COOKIE_NAME: str = "gm_csrf_token"

    # Password reset
    PASSWORD_RESET_TOKEN_EXPIRE_MINUTES: int = Field(default=30, ge=5, le=1440)
    PASSWORD_RESET_BASE_URL: str = Field(..., min_length=1)

    # Email
    EMAIL_PROVIDER: Literal["console", "smtp"] = "console"
    EMAIL_HOST: str = ""
    EMAIL_PORT: int = Field(default=587, ge=1, le=65535)
    EMAIL_USERNAME: str = ""
    EMAIL_PASSWORD: str = ""
    EMAIL_FROM_ADDRESS: str = "no-reply@example.com"
    EMAIL_USE_TLS: bool = True

    # Supplier Rate-Chart Email Automation (IMAP)
    IMAP_ENABLED: bool = False
    IMAP_HOST: str = ""
    IMAP_PORT: int = Field(default=993, ge=1, le=65535)
    IMAP_USERNAME: str = ""
    IMAP_PASSWORD: str = ""
    IMAP_USE_SSL: bool = True
    SUPPLIER_RATE_UPDATE_INTERVAL_DAYS: int = Field(default=30, ge=1, le=365)

    # WhatsApp Cloud API (Outbound notifications & Inbound ordering)
    WHATSAPP_ENABLED: bool = False
    WHATSAPP_PHONE_NUMBER_ID: str = ""
    WHATSAPP_ACCESS_TOKEN: str = ""
    WHATSAPP_VERIFY_TOKEN: str = "greenbasket-wa-verify"
    WHATSAPP_APP_SECRET: str = ""
    WHATSAPP_API_VERSION: str = "v21.0"

    # Store & nearby availability
    NEARBY_STORE_SEARCH_ENABLED: bool = True
    NEARBY_STORE_SEARCH_RADIUS_KM: float = Field(default=2.0, gt=0.0, le=500.0)
    NEARBY_STORE_MAX_RESULTS: int = Field(default=5, ge=1, le=50)
    INVENTORY_MIN_AVAILABLE_QUANTITY: int = Field(default=1, ge=1, le=10000)
    INVENTORY_LOW_STOCK_THRESHOLD: int = Field(default=10, ge=1, le=1000)
    INVENTORY_DEFAULT_RESTOCK_QTY: int = Field(default=25, ge=1, le=10000)
    DAILY_REORDER_SCHEDULE_ENABLED: bool = True
    DAILY_REORDER_SCHEDULE_HOUR: int = Field(default=17, ge=0, le=23)
    DAILY_REORDER_SCHEDULE_MINUTE: int = Field(default=0, ge=0, le=59)
    STORE_DISTANCE_UNIT: Literal["km", "m"] = "km"
    NEARBY_DEFAULT_REFERENCE_LAT: float = Field(default=12.9716, ge=-90.0, le=90.0)
    NEARBY_DEFAULT_REFERENCE_LNG: float = Field(default=77.5946, ge=-180.0, le=180.0)

    # Orders & Wallet Rewards
    ORDER_CURRENCY: str = Field(default="INR", min_length=3, max_length=3)
    ORDER_ALLOW_EDIT: bool = True
    ORDER_ALLOW_DELETE: bool = True
    ORDER_DELETE_MODE: Literal["soft", "hard"] = "soft"
    ORDER_TAX_RATE: float = Field(default=0.05, ge=0.0, le=0.5)
    ORDER_EDIT_CUTOFF_HOURS: int = Field(default=3, ge=0, le=168)
    WALLET_PICKUP_MIN_PCT: float = Field(default=0.2, ge=0.0, le=10.0)
    WALLET_PICKUP_MAX_PCT: float = Field(default=1.0, ge=0.2, le=10.0)
    WALLET_PICKUP_DEFAULT_PCT: float = Field(default=1.0, ge=0.2, le=10.0)
    WALLET_GREEN_TRAVEL_BONUS_PCT: float = Field(default=0.3, ge=0.0, le=10.0)

    # CORS
    CORS_ALLOWED_ORIGINS: str = "http://localhost:4200"

    @field_validator("APP_TIMEZONE")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise ValueError(f"Invalid APP_TIMEZONE: '{value}'") from exc
        return value

    @field_validator("AUTH_SECRET_KEY")
    @classmethod
    def validate_secret_key(cls, value: str) -> str:
        if value.startswith("CHANGE_ME"):
            raise ValueError("AUTH_SECRET_KEY must be replaced with a real secret value.")
        return value

    @model_validator(mode="after")
    def validate_cross_field_rules(self) -> "Settings":
        if not self.DATABASE_URL_OVERRIDE and not self.DB_TRUSTED_CONNECTION:
            if not self.DB_USER or not self.DB_PASSWORD or self.DB_PASSWORD == "CHANGE_ME":
                raise ValueError(
                    "DB_USER and DB_PASSWORD must be configured when DB_TRUSTED_CONNECTION is false."
                )
        if self.EMAIL_PROVIDER == "smtp" and not self.EMAIL_HOST:
            raise ValueError("EMAIL_HOST is required when EMAIL_PROVIDER=smtp.")
        if self.APP_ENV == "production" and not self.AUTH_COOKIE_SECURE:
            raise ValueError("AUTH_COOKIE_SECURE must be true in production.")
        return self

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ALLOWED_ORIGINS.split(",") if o.strip()]

    @property
    def sqlalchemy_database_url(self) -> str:
        if self.DATABASE_URL_OVERRIDE:
            return self.DATABASE_URL_OVERRIDE

        encrypt = "yes" if self.DB_ENCRYPT else "no"
        trust_cert = "yes" if self.DB_TRUST_SERVER_CERTIFICATE else "no"
        driver_enc = quote_plus(self.DB_DRIVER)

        # Named instances like localhost\DM should not append :1433
        server = self.DB_HOST if "\\" in self.DB_HOST else f"{self.DB_HOST},{self.DB_PORT}"

        if self.DB_TRUSTED_CONNECTION:
            return (
                f"mssql+pyodbc://@{server}/{self.DB_NAME}"
                f"?driver={driver_enc}&Trusted_Connection=yes"
                f"&Encrypt={encrypt}&TrustServerCertificate={trust_cert}"
            )

        user_enc = quote_plus(self.DB_USER)
        pwd_enc = quote_plus(self.DB_PASSWORD)
        return (
            f"mssql+pyodbc://{user_enc}:{pwd_enc}@{server}/{self.DB_NAME}"
            f"?driver={driver_enc}&Encrypt={encrypt}&TrustServerCertificate={trust_cert}"
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached Settings instance, raising a clear error on invalid config."""
    return Settings()
