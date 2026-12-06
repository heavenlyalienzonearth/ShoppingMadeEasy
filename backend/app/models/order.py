from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Order(Base):
    __tablename__ = "Orders"

    OrderId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    OrderReference: Mapped[str] = mapped_column(String(32), nullable=False, unique=True, index=True)
    UserId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Users.UserId"), nullable=False, index=True
    )
    StoreId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Stores.StoreId"), nullable=False, index=True
    )
    Status: Mapped[str] = mapped_column(String(32), nullable=False, default="placed", index=True)
    CurrencyCode: Mapped[str] = mapped_column(String(3), nullable=False, default="INR")
    Subtotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    DiscountTotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    TaxTotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    CgstTotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    SgstTotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    GrandTotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    FulfillmentType: Mapped[str] = mapped_column(String(20), nullable=False, default="delivery")
    TravelMode: Mapped[str] = mapped_column(String(24), nullable=False, default="standard")
    PickupRewardPctSnapshot: Mapped[Decimal] = mapped_column(Numeric(4, 2), nullable=False, default=Decimal("0.00"))
    PickupRewardAmount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    GreenBonusPctSnapshot: Mapped[Decimal] = mapped_column(Numeric(4, 2), nullable=False, default=Decimal("0.00"))
    GreenBonusAmount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    GreenBonusStatus: Mapped[str] = mapped_column(String(24), nullable=False, default="none")
    WalletAmountUsed: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    ScheduledDeliveryAtUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    CreatedAtUtc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow, index=True)
    UpdatedAtUtc: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )
    DeletedAtUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped["User"] = relationship(back_populates="orders")
    store: Mapped["Store"] = relationship(back_populates="orders")
    items: Mapped[list["OrderItem"]] = relationship(
        back_populates="order", cascade="all, delete-orphan"
    )


class OrderItem(Base):
    __tablename__ = "OrderItems"

    OrderItemId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    OrderId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Orders.OrderId", ondelete="CASCADE"), nullable=False, index=True
    )
    ProductId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Products.ProductId"), nullable=False, index=True
    )
    ProductNameSnapshot: Mapped[str] = mapped_column(String(180), nullable=False)
    UnitOfMeasureSnapshot: Mapped[str] = mapped_column(String(40), nullable=False)
    Quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    UnitPriceSnapshot: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    HsnCodeSnapshot: Mapped[str] = mapped_column(String(16), nullable=False, default="21069099")
    GstRatePctSnapshot: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("5.00"))
    CgstAmount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    SgstAmount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    LineTotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    Notes: Mapped[str | None] = mapped_column(String(300), nullable=True)

    order: Mapped["Order"] = relationship(back_populates="items")
    product: Mapped["Product"] = relationship()


class WalletTransaction(Base):
    __tablename__ = "WalletTransactions"

    WalletTransactionId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    UserId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Users.UserId", ondelete="CASCADE"), nullable=False, index=True
    )
    OrderId: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("Orders.OrderId"), nullable=True, index=True
    )
    TransactionType: Mapped[str] = mapped_column(String(32), nullable=False)
    Amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    Description: Mapped[str] = mapped_column(String(255), nullable=False)
    CreatedAtUtc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class SupplierPurchaseOrder(Base):
    __tablename__ = "SupplierPurchaseOrders"

    PurchaseOrderId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    InvoiceReference: Mapped[str] = mapped_column(String(40), nullable=False, unique=True, index=True)
    StoreId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Stores.StoreId", ondelete="CASCADE"), nullable=False, index=True
    )
    SupplierName: Mapped[str] = mapped_column(String(150), nullable=False)
    SupplierEmail: Mapped[str] = mapped_column(String(255), nullable=False)
    Status: Mapped[str] = mapped_column(String(32), nullable=False, default="email_sent", index=True)
    CurrencyCode: Mapped[str] = mapped_column(String(3), nullable=False, default="INR")
    StoreGstinSnapshot: Mapped[str | None] = mapped_column(String(20), nullable=True)
    CgstTotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    SgstTotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    TotalAmount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    IsAutoGenerated: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    EmailSentAtUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ConfirmedAtUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ReceivedAtUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    PaymentSentAtUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    PaymentType: Mapped[str | None] = mapped_column(String(32), nullable=True)
    PaymentTransactionDetails: Mapped[str | None] = mapped_column(String(255), nullable=True)
    IsDeleted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    DeletedAtUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    CreatedAtUtc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    store: Mapped["Store"] = relationship()
    items: Mapped[list["SupplierPurchaseOrderItem"]] = relationship(
        back_populates="purchase_order", cascade="all, delete-orphan"
    )


class SupplierPurchaseOrderItem(Base):
    __tablename__ = "SupplierPurchaseOrderItems"

    PurchaseOrderItemId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    PurchaseOrderId: Mapped[int] = mapped_column(
        Integer, ForeignKey("SupplierPurchaseOrders.PurchaseOrderId", ondelete="CASCADE"), nullable=False, index=True
    )
    ProductId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Products.ProductId"), nullable=False, index=True
    )
    ProductNameSnapshot: Mapped[str] = mapped_column(String(180), nullable=False)
    UnitOfMeasureSnapshot: Mapped[str] = mapped_column(String(40), nullable=False)
    OrderQuantity: Mapped[int] = mapped_column(Integer, nullable=False)
    UnitPriceSnapshot: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    HsnCodeSnapshot: Mapped[str] = mapped_column(String(16), nullable=False, default="21069099")
    GstRatePctSnapshot: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("5.00"))
    CgstAmount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    SgstAmount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    LineTotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)

    purchase_order: Mapped["SupplierPurchaseOrder"] = relationship(back_populates="items")
    product: Mapped["Product"] = relationship()


class WhatsAppOrderRequest(Base):
    __tablename__ = "WhatsAppOrderRequests"

    WhatsAppRequestId: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    RequestReference: Mapped[str] = mapped_column(String(40), nullable=False, unique=True, index=True)
    StoreId: Mapped[int] = mapped_column(
        Integer, ForeignKey("Stores.StoreId", ondelete="CASCADE"), nullable=False, index=True
    )
    UserId: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("Users.UserId"), nullable=True, index=True
    )
    OrderId: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("Orders.OrderId"), nullable=True, index=True
    )
    SenderName: Mapped[str | None] = mapped_column(String(150), nullable=True)
    SenderPhone: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    SenderAddress: Mapped[str | None] = mapped_column(String(500), nullable=True)
    StoreWhatsAppNumber: Mapped[str | None] = mapped_column(String(32), nullable=True)
    WhatsAppMessageId: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)
    RawMessageText: Mapped[str] = mapped_column(Text, nullable=False)
    ParsedItemsJson: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    AllItemsAvailable: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    UnavailableItemsCount: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    Status: Mapped[str] = mapped_column(String(32), nullable=False, default="received", index=True)
    CancellationReason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    CancelledBy: Mapped[str | None] = mapped_column(String(64), nullable=True)
    CancelledAtUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ReceivedAtUtc: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    AcceptedAtUtc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    UpdatedAtUtc: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    store: Mapped["Store"] = relationship()
    user: Mapped["User | None"] = relationship()
    order: Mapped["Order | None"] = relationship()
