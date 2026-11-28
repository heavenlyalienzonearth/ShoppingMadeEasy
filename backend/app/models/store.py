from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import Boolean, DateTime, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Store(Base):
    __tablename__ = "Stores"

    StoreId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    StoreName: Mapped[str] = mapped_column(String(150), nullable=False, index=True)
    Address: Mapped[str] = mapped_column(String(300), nullable=False)
    Area: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    City: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    OpeningHours: Mapped[str | None] = mapped_column(String(120), nullable=True)
    Description: Mapped[str | None] = mapped_column(Text, nullable=True)
    Latitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6), nullable=True)
    Longitude: Mapped[Decimal | None] = mapped_column(Numeric(9, 6), nullable=True)
    PickupRewardPct: Mapped[Decimal] = mapped_column(Numeric(4, 2), nullable=False, default=Decimal("1.00"))
    IsActive: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    CreatedAtUtc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    UpdatedAtUtc: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    inventory_items: Mapped[list["StoreInventory"]] = relationship(back_populates="store")
    orders: Mapped[list["Order"]] = relationship(back_populates="store")
