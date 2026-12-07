from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=150)
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)
    confirm_password: str = Field(..., min_length=1, max_length=128)
    accept_terms: bool = False
    timezone: str | None = Field(default=None, max_length=64)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)
    remember_me: bool = False


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=10, max_length=256)
    new_password: str = Field(..., min_length=1, max_length=128)
    confirm_password: str = Field(..., min_length=1, max_length=128)


class UpdateProfileRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=150)
    timezone: str | None = Field(default=None, max_length=64)
    phone_number: str | None = Field(default=None, max_length=24)
    whatsapp_opt_in: bool | None = None


class UserResponse(BaseModel):
    user_id: int
    full_name: str
    email: str
    role: str
    store_id: int | None = None
    co_owner_relationship: str | None = None
    age_confirmed_18_plus: bool = False
    store_name: str | None = None
    store_pickup_reward_pct: Decimal | None = None
    store_supplier_name: str | None = None
    store_supplier_email: str | None = None
    phone_number: str | None = None
    whatsapp_opt_in: bool = True
    wallet_balance: Decimal = Decimal("0.00")
    timezone: str
    is_active: bool
    created_at_utc: datetime


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in_seconds: int
    user: UserResponse


class GenericMessageResponse(BaseModel):
    message: str
