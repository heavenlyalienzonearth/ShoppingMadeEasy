from __future__ import annotations

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.exceptions import AppError, ConflictError, RateLimitError, UnauthorizedError
from app.core.security import (
    create_access_token,
    generate_secure_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.models import PasswordResetToken, RefreshToken, User
from app.schemas.auth import (
    AuthTokenResponse,
    ForgotPasswordRequest,
    LoginRequest,
    RegisterRequest,
    ResetPasswordRequest,
    UpdateProfileRequest,
    UserResponse,
)
from app.services.email_service import EmailService
from app.services.rate_limiter import login_rate_limiter


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _validate_password_policy(password: str, settings: Settings) -> None:
    min_len = settings.AUTH_PASSWORD_MIN_LENGTH
    if len(password) < min_len:
        raise AppError(f"Password must be at least {min_len} characters long.", code="WEAK_PASSWORD")
    has_upper = any(c.isupper() for c in password)
    has_lower = any(c.islower() for c in password)
    has_digit = any(c.isdigit() for c in password)
    if not (has_upper and has_lower and has_digit):
        raise AppError(
            "Password must include uppercase, lowercase, and numeric characters.",
            code="WEAK_PASSWORD",
        )


def _validate_timezone(tz: str | None, default_tz: str) -> str:
    if not tz:
        return default_tz
    try:
        ZoneInfo(tz)
        return tz
    except ZoneInfoNotFoundError as exc:
        raise AppError(f"Invalid timezone '{tz}'.", code="INVALID_TIMEZONE") from exc


def to_user_response(user: User, settings: Settings) -> UserResponse:
    store_name = user.managed_store.StoreName if user.managed_store else None
    store_pickup_pct = user.managed_store.PickupRewardPct if user.managed_store else None
    store_supplier_name = user.managed_store.SupplierName if user.managed_store else None
    store_supplier_email = user.managed_store.SupplierEmail if user.managed_store else None
    return UserResponse(
        user_id=user.UserId,
        full_name=user.FullName,
        email=user.Email,
        role=user.Role,
        store_id=user.StoreId,
        co_owner_relationship=user.CoOwnerRelationship,
        age_confirmed_18_plus=user.AgeConfirmed18Plus,
        store_name=store_name,
        store_pickup_reward_pct=store_pickup_pct,
        store_supplier_name=store_supplier_name,
        store_supplier_email=store_supplier_email,
        phone_number=user.PhoneNumber,
        whatsapp_opt_in=user.WhatsAppOptIn,
        wallet_balance=user.WalletBalance,
        timezone=user.Timezone or settings.APP_TIMEZONE,
        is_active=user.IsActive,
        created_at_utc=_as_utc(user.CreatedAtUtc),
    )


def register_user(db: Session, payload: RegisterRequest, settings: Settings) -> UserResponse:
    if settings.AUTH_REQUIRE_TERMS_ACCEPTANCE and not payload.accept_terms:
        raise AppError("You must accept the terms of service to register.", code="TERMS_REQUIRED")
    if payload.password != payload.confirm_password:
        raise AppError("Password and confirmation do not match.", code="PASSWORD_MISMATCH")

    _validate_password_policy(payload.password, settings)
    normalized_email = payload.email.strip().lower()
    tz = _validate_timezone(payload.timezone, settings.APP_TIMEZONE)

    existing = db.scalar(select(User).where(User.Email == normalized_email))
    if existing:
        raise ConflictError("An account with this email address already exists.", code="EMAIL_EXISTS")

    user = User(
        FullName=payload.full_name.strip(),
        Email=normalized_email,
        PasswordHash=hash_password(payload.password),
        Role="customer",  # Always assign customer role; ignore client attempts
        Timezone=tz,
        IsActive=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return to_user_response(user, settings)


def authenticate_user(
    db: Session, payload: LoginRequest, client_ip: str, settings: Settings
) -> tuple[AuthTokenResponse, str]:
    normalized_email = payload.email.strip().lower()
    rate_key = f"login:{client_ip}:{normalized_email}"
    if not login_rate_limiter.check_and_record(
        rate_key,
        max_requests=settings.AUTH_LOGIN_RATE_LIMIT,
        window_seconds=settings.AUTH_LOGIN_RATE_WINDOW_SECONDS,
    ):
        raise RateLimitError("Too many login attempts. Please wait before trying again.")

    user = db.scalar(select(User).where(User.Email == normalized_email))
    if not user or not user.IsActive or not verify_password(payload.password, user.PasswordHash):
        # Generic message to avoid account enumeration
        raise UnauthorizedError("Invalid email or password.", code="INVALID_CREDENTIALS")

    raw_refresh = generate_secure_token(48)
    expire_days = settings.AUTH_REFRESH_TOKEN_EXPIRE_DAYS if payload.remember_me else 1
    refresh_row = RefreshToken(
        UserId=user.UserId,
        TokenHash=hash_token(raw_refresh),
        RememberMe=payload.remember_me,
        ExpiresAtUtc=_utcnow() + timedelta(days=expire_days),
    )
    db.add(refresh_row)
    db.commit()

    access_token = create_access_token(user.UserId, user.Role, settings)
    response = AuthTokenResponse(
        access_token=access_token,
        expires_in_seconds=settings.AUTH_ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=to_user_response(user, settings),
    )
    return response, raw_refresh


def refresh_session(db: Session, raw_refresh_token: str, settings: Settings) -> tuple[AuthTokenResponse, str]:
    if not raw_refresh_token:
        raise UnauthorizedError("Refresh token missing.", code="INVALID_REFRESH_TOKEN")

    token_hash = hash_token(raw_refresh_token)
    now = _utcnow()
    token_row = db.scalar(select(RefreshToken).where(RefreshToken.TokenHash == token_hash))
    if not token_row or token_row.RevokedAtUtc is not None or _as_utc(token_row.ExpiresAtUtc) <= now:
        raise UnauthorizedError("Session expired or invalid.", code="INVALID_REFRESH_TOKEN")

    user = db.scalar(select(User).where(User.UserId == token_row.UserId))
    if not user or not user.IsActive:
        raise UnauthorizedError("Account is unavailable.", code="INVALID_REFRESH_TOKEN")

    # Rotate refresh token
    token_row.RevokedAtUtc = now
    new_raw_refresh = generate_secure_token(48)
    expire_days = settings.AUTH_REFRESH_TOKEN_EXPIRE_DAYS if token_row.RememberMe else 1
    new_row = RefreshToken(
        UserId=user.UserId,
        TokenHash=hash_token(new_raw_refresh),
        RememberMe=token_row.RememberMe,
        ExpiresAtUtc=now + timedelta(days=expire_days),
    )
    db.add(new_row)
    db.commit()

    access_token = create_access_token(user.UserId, user.Role, settings)
    response = AuthTokenResponse(
        access_token=access_token,
        expires_in_seconds=settings.AUTH_ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=to_user_response(user, settings),
    )
    return response, new_raw_refresh


def logout_session(db: Session, raw_refresh_token: str | None) -> None:
    if not raw_refresh_token:
        return
    token_hash = hash_token(raw_refresh_token)
    now = _utcnow()
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.TokenHash == token_hash, RefreshToken.RevokedAtUtc.is_(None))
        .values(RevokedAtUtc=now)
    )
    db.commit()


def request_password_reset(db: Session, payload: ForgotPasswordRequest, settings: Settings) -> None:
    normalized_email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.Email == normalized_email, User.IsActive == True))  # noqa: E712
    if not user:
        return  # Non-enumerating

    now = _utcnow()
    raw_token = generate_secure_token(32)
    reset_row = PasswordResetToken(
        UserId=user.UserId,
        TokenHash=hash_token(raw_token),
        ExpiresAtUtc=now + timedelta(minutes=settings.PASSWORD_RESET_TOKEN_EXPIRE_MINUTES),
    )
    db.add(reset_row)
    db.commit()

    separator = "&" if "?" in settings.PASSWORD_RESET_BASE_URL else "?"
    reset_url = f"{settings.PASSWORD_RESET_BASE_URL}{separator}token={raw_token}"
    EmailService(settings).send_password_reset_email(user.Email, reset_url)


def reset_password(db: Session, payload: ResetPasswordRequest, settings: Settings) -> None:
    if payload.new_password != payload.confirm_password:
        raise AppError("Password and confirmation do not match.", code="PASSWORD_MISMATCH")
    _validate_password_policy(payload.new_password, settings)

    token_hash = hash_token(payload.token)
    now = _utcnow()
    reset_row = db.scalar(
        select(PasswordResetToken).where(PasswordResetToken.TokenHash == token_hash)
    )
    if (
        not reset_row
        or reset_row.UsedAtUtc is not None
        or _as_utc(reset_row.ExpiresAtUtc) <= now
    ):
        raise AppError("Password reset token is invalid or has expired.", code="INVALID_RESET_TOKEN")

    user = db.scalar(select(User).where(User.UserId == reset_row.UserId, User.IsActive == True))  # noqa: E712
    if not user:
        raise AppError("Account is unavailable.", code="INVALID_RESET_TOKEN")

    user.PasswordHash = hash_password(payload.new_password)
    reset_row.UsedAtUtc = now
    # Revoke all active refresh tokens on password reset
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.UserId == user.UserId, RefreshToken.RevokedAtUtc.is_(None))
        .values(RevokedAtUtc=now)
    )
    db.commit()


def update_profile(
    db: Session, user: User, payload: UpdateProfileRequest, settings: Settings
) -> UserResponse:
    user.FullName = payload.full_name.strip()
    if payload.timezone is not None:
        user.Timezone = _validate_timezone(payload.timezone, settings.APP_TIMEZONE)
    if payload.phone_number is not None:
        cleaned_phone = payload.phone_number.strip()
        user.PhoneNumber = cleaned_phone or None
    if payload.whatsapp_opt_in is not None:
        user.WhatsAppOptIn = payload.whatsapp_opt_in
    db.commit()
    db.refresh(user)
    return to_user_response(user, settings)
