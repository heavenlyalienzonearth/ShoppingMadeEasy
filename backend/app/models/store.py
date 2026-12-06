from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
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
    SupplierName: Mapped[str] = mapped_column(String(150), nullable=False, default="GreenBasket Wholesale Supplier")
    SupplierEmail: Mapped[str | None] = mapped_column(String(255), nullable=True)
    WhatsAppNumber: Mapped[str | None] = mapped_column(String(24), nullable=True)
    WhatsAppPhoneNumberId: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    Gstin: Mapped[str | None] = mapped_column(String(20), nullable=True)
    IsActive: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    CreatedAtUtc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    UpdatedAtUtc: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    inventory_items: Mapped[list["StoreInventory"]] = relationship(back_populates="store")
    orders: Mapped[list["Order"]] = relationship(back_populates="store")
    suppliers: Mapped[list["Supplier"]] = relationship(back_populates="store", cascade="all, delete-orphan")


class Supplier(Base):
    __tablename__ = "Suppliers"

    SupplierId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    StoreId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Stores.StoreId", ondelete="CASCADE"), nullable=False, index=True
    )
    SupplierName: Mapped[str] = mapped_column(String(150), nullable=False)
    Email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    ContactNumber: Mapped[str] = mapped_column(String(40), nullable=False)
    LastRateChartUploadedAtUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    PromisedNextEmailDateUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    OwnerComment: Mapped[str | None] = mapped_column(String(500), nullable=True)
    NotificationDismissedAtUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    IsActive: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    CreatedAtUtc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    store: Mapped["Store"] = relationship(back_populates="suppliers")
    rate_chart: Mapped[list["SupplierProductRate"]] = relationship(
        back_populates="supplier", cascade="all, delete-orphan"
    )


class SupplierProductRate(Base):
    __tablename__ = "SupplierProductRates"
    __table_args__ = (UniqueConstraint("SupplierId", "ProductId", name="UQ_SupplierRate_Supplier_Product"),)

    SupplierRateId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    SupplierId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Suppliers.SupplierId", ondelete="CASCADE"), nullable=False, index=True
    )
    ProductId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Products.ProductId", ondelete="CASCADE"), nullable=False, index=True
    )
    SupplierUnitPrice: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    PreviousUnitPrice: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    IsAvailable: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    LastUpdatedAtUtc: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    supplier: Mapped["Supplier"] = relationship(back_populates="rate_chart")
    product: Mapped["Product"] = relationship()
