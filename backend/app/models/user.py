from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "Users"

    UserId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    FullName: Mapped[str] = mapped_column(String(150), nullable=False)
    Email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True, index=True)
    PasswordHash: Mapped[str] = mapped_column(String(512), nullable=False)
    Role: Mapped[str] = mapped_column(String(32), nullable=False, default="customer")
    StoreId: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("Stores.StoreId"), nullable=True, index=True
    )
    CoOwnerRelationship: Mapped[str | None] = mapped_column(String(64), nullable=True)
    AgeConfirmed18Plus: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    Timezone: Mapped[str | None] = mapped_column(String(64), nullable=True)
    PhoneNumber: Mapped[str | None] = mapped_column(String(24), nullable=True, index=True)
    WhatsAppOptIn: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    WalletBalance: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    IsActive: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    CreatedAtUtc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    UpdatedAtUtc: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    refresh_tokens: Mapped[list["RefreshToken"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    password_reset_tokens: Mapped[list["PasswordResetToken"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    orders: Mapped[list["Order"]] = relationship(back_populates="user")
    managed_store: Mapped["Store | None"] = relationship(foreign_keys=[StoreId])


class RefreshToken(Base):
    __tablename__ = "RefreshTokens"

    RefreshTokenId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    UserId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Users.UserId", ondelete="CASCADE"), nullable=False, index=True
    )
    TokenHash: Mapped[str] = mapped_column(String(128), nullable=False, unique=True, index=True)
    RememberMe: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    ExpiresAtUtc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    RevokedAtUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    CreatedAtUtc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    user: Mapped["User"] = relationship(back_populates="refresh_tokens")


class PasswordResetToken(Base):
    __tablename__ = "PasswordResetTokens"

    PasswordResetTokenId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    UserId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Users.UserId", ondelete="CASCADE"), nullable=False, index=True
    )
    TokenHash: Mapped[str] = mapped_column(String(128), nullable=False, unique=True, index=True)
    ExpiresAtUtc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    UsedAtUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    CreatedAtUtc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    user: Mapped["User"] = relationship(back_populates="password_reset_tokens")
