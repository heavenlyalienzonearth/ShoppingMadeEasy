from __future__ import annotations

from fastapi import APIRouter, Cookie, Depends, Header, Request, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import Settings, get_settings
from app.core.exceptions import ForbiddenError
from app.core.security import generate_secure_token
from app.db.session import get_db
from app.models import User
from app.schemas.auth import (
    AuthTokenResponse,
    ForgotPasswordRequest,
    GenericMessageResponse,
    LoginRequest,
    RegisterRequest,
    ResetPasswordRequest,
    UpdateProfileRequest,
    UserResponse,
)
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _set_auth_cookies(
    response: Response, refresh_token: str, remember_me: bool, settings: Settings
) -> None:
    max_age = (settings.AUTH_REFRESH_TOKEN_EXPIRE_DAYS if remember_me else 1) * 86400
    response.set_cookie(
        key=settings.AUTH_REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=settings.AUTH_COOKIE_SECURE,
        samesite=settings.AUTH_COOKIE_SAMESITE,
        max_age=max_age,
        path="/api/v1/auth",
    )
    csrf_token = generate_secure_token(24)
    response.set_cookie(
        key=settings.AUTH_CSRF_COOKIE_NAME,
        value=csrf_token,
        httponly=False,
        secure=settings.AUTH_COOKIE_SECURE,
        samesite=settings.AUTH_COOKIE_SAMESITE,
        max_age=max_age,
        path="/",
    )


def _clear_auth_cookies(response: Response, settings: Settings) -> None:
    response.delete_cookie(key=settings.AUTH_REFRESH_COOKIE_NAME, path="/api/v1/auth")
    response.delete_cookie(key=settings.AUTH_CSRF_COOKIE_NAME, path="/")


@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> UserResponse:
    return auth_service.register_user(db, payload, settings)


@router.post("/login", response_model=AuthTokenResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthTokenResponse:
    client_ip = request.client.host if request.client else "unknown"
    token_response, raw_refresh = auth_service.authenticate_user(db, payload, client_ip, settings)
    _set_auth_cookies(response, raw_refresh, payload.remember_me, settings)
    return token_response


@router.post("/refresh", response_model=AuthTokenResponse)
def refresh(
    request: Request,
    response: Response,
    x_csrf_token: str | None = Header(default=None, alias="X-CSRF-Token"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthTokenResponse:
    raw_refresh = request.cookies.get(settings.AUTH_REFRESH_COOKIE_NAME)
    csrf_cookie = request.cookies.get(settings.AUTH_CSRF_COOKIE_NAME)
    if csrf_cookie and x_csrf_token != csrf_cookie:
        raise ForbiddenError("CSRF token validation failed.", code="CSRF_FAILED")

    token_response, new_refresh = auth_service.refresh_session(db, raw_refresh or "", settings)
    _set_auth_cookies(response, new_refresh, remember_me=True, settings=settings)
    return token_response


@router.post("/logout", response_model=GenericMessageResponse)
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> GenericMessageResponse:
    raw_refresh = request.cookies.get(settings.AUTH_REFRESH_COOKIE_NAME)
    auth_service.logout_session(db, raw_refresh)
    _clear_auth_cookies(response, settings)
    return GenericMessageResponse(message="Logged out successfully.")


@router.post("/forgot-password", response_model=GenericMessageResponse)
def forgot_password(
    payload: ForgotPasswordRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> GenericMessageResponse:
    auth_service.request_password_reset(db, payload, settings)
    return GenericMessageResponse(
        message="If an account with that email exists, a password reset link has been sent."
    )


@router.post("/reset-password", response_model=GenericMessageResponse)
def reset_password(
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> GenericMessageResponse:
    auth_service.reset_password(db, payload, settings)
    return GenericMessageResponse(message="Your password has been reset successfully.")


@router.get("/me", response_model=UserResponse)
def me(
    current_user: User = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> UserResponse:
    return auth_service.to_user_response(current_user, settings)


@router.put("/me", response_model=UserResponse)
def update_me(
    payload: UpdateProfileRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> UserResponse:
    return auth_service.update_profile(db, current_user, payload, settings)
