from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class ProductCategory(Base):
    __tablename__ = "ProductCategories"

    CategoryId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    CategoryName: Mapped[str] = mapped_column(String(100), nullable=False, unique=True, index=True)
    Description: Mapped[str | None] = mapped_column(String(300), nullable=True)
    IsActive: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    products: Mapped[list["Product"]] = relationship(back_populates="category")


class Product(Base):
    __tablename__ = "Products"

    ProductId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ProductName: Mapped[str] = mapped_column(String(180), nullable=False, index=True)
    ProductType: Mapped[str] = mapped_column(String(120), nullable=False, default="", index=True)
    BrandName: Mapped[str] = mapped_column(String(120), nullable=False, default="Standard", index=True)
    Description: Mapped[str | None] = mapped_column(Text, nullable=True)
    CategoryId: Mapped[int] = mapped_column(
        Integer, ForeignKey("ProductCategories.CategoryId"), nullable=False, index=True
    )
    UnitOfMeasure: Mapped[str] = mapped_column(String(40), nullable=False)
    HsnCode: Mapped[str] = mapped_column(String(16), nullable=False, default="21069099")
    GstRatePct: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("5.00"))
    ImageReference: Mapped[str | None] = mapped_column(String(500), nullable=True)
    IsSeasonal: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    IsActive: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    category: Mapped["ProductCategory"] = relationship(back_populates="products")
    store_inventories: Mapped[list["StoreInventory"]] = relationship(back_populates="product")


class StoreInventory(Base):
    __tablename__ = "StoreInventory"
    __table_args__ = (UniqueConstraint("StoreId", "ProductId", name="UQ_StoreInventory_Store_Product"),)

    StoreInventoryId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    StoreId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Stores.StoreId", ondelete="CASCADE"), nullable=False, index=True
    )
    ProductId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Products.ProductId", ondelete="CASCADE"), nullable=False, index=True
    )
    AvailableQuantity: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    UnitPrice: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    IsDailyItem: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    MinStockThreshold: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    AutoReorderQuantity: Mapped[int] = mapped_column(Integer, nullable=False, default=25)
    LastUpdatedAtUtc: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    store: Mapped["Store"] = relationship(back_populates="inventory_items")
    product: Mapped["Product"] = relationship(back_populates="store_inventories")


class FavoriteProduct(Base):
    __tablename__ = "FavoriteProducts"
    __table_args__ = (UniqueConstraint("UserId", "ProductId", name="UQ_FavoriteProducts_User_Product"),)

    FavoriteId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    UserId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Users.UserId", ondelete="CASCADE"), nullable=False, index=True
    )
    ProductId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Products.ProductId", ondelete="CASCADE"), nullable=False, index=True
    )
    CreatedAtUtc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    product: Mapped["Product"] = relationship()
