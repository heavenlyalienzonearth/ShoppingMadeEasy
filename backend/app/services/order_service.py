from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.core.exceptions import AppError, ForbiddenError, NotFoundError
from app.models import Order, OrderItem, Product, Store, StoreInventory, User, WalletTransaction
from app.services import inventory_admin_service
from app.schemas.order import (
    OrderCreateRequest,
    OrderItemInput,
    OrderItemResponse,
    OrderResponse,
    OrderSummaryResponse,
    OrderUpdateRequest,
)

EDITABLE_STATUSES = {"draft", "placed"}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _quantize(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _generate_order_reference() -> str:
    stamp = _utcnow().strftime("%Y%m%d")
    suffix = secrets.token_hex(3).upper()
    return f"ORD-{stamp}-{suffix}"


def _is_order_editable_now(order: Order, cutoff_hours: int = 3) -> bool:
    if order.Status not in EDITABLE_STATUSES:
        return False
    if order.FulfillmentType == "delivery" and order.ScheduledDeliveryAtUtc is not None:
        cutoff_time = _as_utc(order.ScheduledDeliveryAtUtc) - timedelta(hours=cutoff_hours)
        if _utcnow() >= cutoff_time:
            return False
    return True


def _to_order_response(order: Order, cutoff_hours: int = 3) -> OrderResponse:
    items = [
        OrderItemResponse(
            order_item_id=item.OrderItemId,
            product_id=item.ProductId,
            product_name_snapshot=item.ProductNameSnapshot,
            unit_of_measure_snapshot=item.UnitOfMeasureSnapshot,
            quantity=item.Quantity,
            unit_price_snapshot=item.UnitPriceSnapshot,
            line_total=item.LineTotal,
            notes=item.Notes,
        )
        for item in order.items
    ]
    return OrderResponse(
        order_id=order.OrderId,
        order_reference=order.OrderReference,
        user_id=order.UserId,
        store_id=order.StoreId,
        store_name=order.store.StoreName,
        status=order.Status,
        currency_code=order.CurrencyCode,
        subtotal=order.Subtotal,
        discount_total=order.DiscountTotal,
        tax_total=order.TaxTotal,
        grand_total=order.GrandTotal,
        fulfillment_type=order.FulfillmentType,
        travel_mode=order.TravelMode,
        pickup_reward_pct_snapshot=order.PickupRewardPctSnapshot,
        pickup_reward_amount=order.PickupRewardAmount,
        green_bonus_pct_snapshot=order.GreenBonusPctSnapshot,
        green_bonus_amount=order.GreenBonusAmount,
        green_bonus_status=order.GreenBonusStatus,
        wallet_amount_used=order.WalletAmountUsed,
        scheduled_delivery_at_utc=_as_utc(order.ScheduledDeliveryAtUtc) if order.ScheduledDeliveryAtUtc else None,
        is_editable_now=_is_order_editable_now(order, cutoff_hours),
        store_pickup_reward_pct=order.store.PickupRewardPct if order.store else Decimal("1.00"),
        item_count=sum(i.quantity for i in items),
        created_at_utc=_as_utc(order.CreatedAtUtc),
        updated_at_utc=_as_utc(order.UpdatedAtUtc),
        items=items,
    )


def _to_order_summary(order: Order, cutoff_hours: int = 3) -> OrderSummaryResponse:
    return OrderSummaryResponse(
        order_id=order.OrderId,
        order_reference=order.OrderReference,
        store_id=order.StoreId,
        store_name=order.store.StoreName,
        status=order.Status,
        currency_code=order.CurrencyCode,
        grand_total=order.GrandTotal,
        fulfillment_type=order.FulfillmentType,
        travel_mode=order.TravelMode,
        pickup_reward_amount=order.PickupRewardAmount,
        green_bonus_amount=order.GreenBonusAmount,
        green_bonus_status=order.GreenBonusStatus,
        wallet_amount_used=order.WalletAmountUsed,
        scheduled_delivery_at_utc=_as_utc(order.ScheduledDeliveryAtUtc) if order.ScheduledDeliveryAtUtc else None,
        is_editable_now=_is_order_editable_now(order, cutoff_hours),
        store_pickup_reward_pct=order.store.PickupRewardPct if order.store else Decimal("1.00"),
        item_count=sum(i.Quantity for i in order.items),
        created_at_utc=_as_utc(order.CreatedAtUtc),
        updated_at_utc=_as_utc(order.UpdatedAtUtc),
    )


def _get_owned_order(db: Session, order_id: int, user: User) -> Order:
    order = db.scalar(
        select(Order)
        .options(joinedload(Order.store), joinedload(Order.items))
        .where(Order.OrderId == order_id, Order.DeletedAtUtc.is_(None))
    )
    if not order:
        raise NotFoundError("Order not found.", code="ORDER_NOT_FOUND")
    if order.UserId != user.UserId and user.Role != "admin":
        raise ForbiddenError("You do not have permission to access this order.")
    return order


def _build_validated_items(
    db: Session,
    store_id: int,
    item_inputs: list[OrderItemInput],
    settings: Settings,
    *,
    require_stock: bool = True,
) -> tuple[list[OrderItem], Decimal, Decimal, Decimal]:
    # Merge duplicate product IDs if any
    merged: dict[int, tuple[int, str | None]] = {}
    for inp in item_inputs:
        if inp.product_id in merged:
            prev_qty, prev_notes = merged[inp.product_id]
            merged[inp.product_id] = (prev_qty + inp.quantity, inp.notes or prev_notes)
        else:
            merged[inp.product_id] = (inp.quantity, inp.notes)

    product_ids = list(merged.keys())
    inv_rows = db.scalars(
        select(StoreInventory)
        .options(joinedload(StoreInventory.product))
        .where(StoreInventory.StoreId == store_id, StoreInventory.ProductId.in_(product_ids))
    ).all()
    inv_by_product = {row.ProductId: row for row in inv_rows}

    order_items: list[OrderItem] = []
    subtotal = Decimal("0.00")

    for pid, (qty, notes) in merged.items():
        inv = inv_by_product.get(pid)
        if not inv or not inv.product.IsActive:
            raise AppError(
                f"Product ID {pid} is not offered at the selected store.",
                code="PRODUCT_NOT_AT_STORE",
            )
        if require_stock and (
            inv.AvailableQuantity < settings.INVENTORY_MIN_AVAILABLE_QUANTITY
            or inv.AvailableQuantity < qty
        ):
            raise AppError(
                f"'{inv.product.ProductName}' does not have enough stock at this store "
                f"(available: {inv.AvailableQuantity}, requested: {qty}).",
                code="INSUFFICIENT_STOCK",
            )
        if require_stock:
            inv.AvailableQuantity = max(0, inv.AvailableQuantity - qty)

        unit_price = _quantize(inv.UnitPrice)
        line_total = _quantize(unit_price * qty)
        subtotal += line_total
        order_items.append(
            OrderItem(
                ProductId=pid,
                ProductNameSnapshot=inv.product.ProductName,
                UnitOfMeasureSnapshot=inv.product.UnitOfMeasure,
                Quantity=qty,
                UnitPriceSnapshot=unit_price,
                LineTotal=line_total,
                Notes=notes.strip() if notes else None,
            )
        )

    subtotal = _quantize(subtotal)
    tax_rate = Decimal(str(settings.ORDER_TAX_RATE))
    tax_total = _quantize(subtotal * tax_rate)
    grand_total = _quantize(subtotal + tax_total)
    return order_items, subtotal, tax_total, grand_total


def list_user_orders(db: Session, user: User) -> list[OrderSummaryResponse]:
    orders = db.scalars(
        select(Order)
        .options(joinedload(Order.store), joinedload(Order.items))
        .where(Order.UserId == user.UserId, Order.DeletedAtUtc.is_(None))
        .order_by(Order.CreatedAtUtc.desc())
    ).unique().all()
    return [_to_order_summary(o) for o in orders]


def get_order_detail(db: Session, order_id: int, user: User) -> OrderResponse:
    order = _get_owned_order(db, order_id, user)
    return _to_order_response(order)


def create_order(
    db: Session, user: User, payload: OrderCreateRequest, settings: Settings
) -> OrderResponse:
    store = db.scalar(select(Store).where(Store.StoreId == payload.store_id, Store.IsActive == True))  # noqa: E712
    if not store:
        raise NotFoundError("Selected store not found or inactive.", code="STORE_NOT_FOUND")

    try:
        items, subtotal, tax_total, total_before_wallet = _build_validated_items(
            db, store.StoreId, payload.items, settings, require_stock=True
        )

        # Wallet redemption (server-validated)
        wallet_used = Decimal("0.00")
        if payload.use_wallet and user.WalletBalance > Decimal("0.00"):
            wallet_used = _quantize(min(user.WalletBalance, total_before_wallet))
            user.WalletBalance = _quantize(user.WalletBalance - wallet_used)

        grand_total = _quantize(total_before_wallet - wallet_used)

        # Healthy lifestyle pickup & green-travel wallet rewards
        fulfillment_type = payload.fulfillment_type
        travel_mode = payload.travel_mode if fulfillment_type == "pickup" else "standard"

        scheduled_delivery = None
        if fulfillment_type == "delivery" and payload.scheduled_delivery_at_utc is not None:
            scheduled_delivery = _as_utc(payload.scheduled_delivery_at_utc)
            if scheduled_delivery < _utcnow() - timedelta(minutes=5):
                raise AppError(
                    "Scheduled delivery date and time cannot be in the past.",
                    code="INVALID_DELIVERY_TIME",
                )

        pickup_pct = Decimal("0.00")
        pickup_reward = Decimal("0.00")
        green_pct = Decimal("0.00")
        green_bonus = Decimal("0.00")
        green_status = "none"

        if fulfillment_type == "pickup":
            pickup_pct = _quantize(store.PickupRewardPct)
            pickup_reward = _quantize((total_before_wallet * pickup_pct) / Decimal("100"))
            user.WalletBalance = _quantize(user.WalletBalance + pickup_reward)

            if travel_mode == "walk_or_cycle":
                green_pct = _quantize(Decimal(str(settings.WALLET_GREEN_TRAVEL_BONUS_PCT)))
                green_bonus = _quantize((total_before_wallet * green_pct) / Decimal("100"))
                green_status = "pending_verification"

        order = Order(
            OrderReference=_generate_order_reference(),
            UserId=user.UserId,
            StoreId=store.StoreId,
            Status="placed",
            CurrencyCode=settings.ORDER_CURRENCY,
            Subtotal=subtotal,
            DiscountTotal=wallet_used,
            TaxTotal=tax_total,
            GrandTotal=grand_total,
            FulfillmentType=fulfillment_type,
            TravelMode=travel_mode,
            PickupRewardPctSnapshot=pickup_pct,
            PickupRewardAmount=pickup_reward,
            GreenBonusPctSnapshot=green_pct,
            GreenBonusAmount=green_bonus,
            GreenBonusStatus=green_status,
            WalletAmountUsed=wallet_used,
            ScheduledDeliveryAtUtc=scheduled_delivery,
            items=items,
        )
        db.add(order)
        db.flush()

        if wallet_used > Decimal("0.00"):
            db.add(
                WalletTransaction(
                    UserId=user.UserId,
                    OrderId=order.OrderId,
                    TransactionType="redemption",
                    Amount=-wallet_used,
                    Description=f"Wallet redeemed on order {order.OrderReference}",
                )
            )
        if pickup_reward > Decimal("0.00"):
            db.add(
                WalletTransaction(
                    UserId=user.UserId,
                    OrderId=order.OrderId,
                    TransactionType="pickup_reward",
                    Amount=pickup_reward,
                    Description=f"Self-pickup {pickup_pct}% reward on order {order.OrderReference}",
                )
            )

        db.commit()
    except Exception:
        db.rollback()
        raise

    # Trigger automated supplier reorder if any Daily Item dropped below threshold
    inventory_admin_service.check_and_trigger_auto_reorder(db, store.StoreId, settings)

    return get_order_detail(db, order.OrderId, user)


def update_order(
    db: Session, order_id: int, user: User, payload: OrderUpdateRequest, settings: Settings
) -> OrderResponse:
    if not settings.ORDER_ALLOW_EDIT:
        raise ForbiddenError("Order editing is disabled by configuration.")

    order = _get_owned_order(db, order_id, user)
    if order.Status not in EDITABLE_STATUSES:
        raise AppError(
            f"Orders with status '{order.Status}' cannot be edited.",
            code="ORDER_NOT_EDITABLE",
        )

    if order.FulfillmentType == "delivery" and order.ScheduledDeliveryAtUtc is not None:
        cutoff_time = _as_utc(order.ScheduledDeliveryAtUtc) - timedelta(
            hours=settings.ORDER_EDIT_CUTOFF_HOURS
        )
        if _utcnow() >= cutoff_time:
            raise AppError(
                f"Orders cannot be modified within {settings.ORDER_EDIT_CUTOFF_HOURS} hours of scheduled delivery.",
                code="ORDER_EDIT_CUTOFF_PASSED",
            )

    target_store_id = payload.store_id if payload.store_id is not None else order.StoreId
    store = db.scalar(select(Store).where(Store.StoreId == target_store_id, Store.IsActive == True))  # noqa: E712
    if not store:
        raise NotFoundError("Selected store not found or inactive.", code="STORE_NOT_FOUND")

    target_status = payload.status or order.Status
    if target_status not in {"draft", "placed"}:
        raise AppError("Invalid order status transition.", code="INVALID_ORDER_STATUS")

    require_stock = target_status == "placed"

    try:
        new_items, subtotal, tax_total, grand_total = _build_validated_items(
            db, target_store_id, payload.items, settings, require_stock=require_stock
        )
        order.StoreId = target_store_id
        order.Status = target_status
        order.Subtotal = subtotal
        order.TaxTotal = tax_total
        order.GrandTotal = grand_total
        order.UpdatedAtUtc = _utcnow()
        order.items.clear()
        db.flush()
        order.items.extend(new_items)
        db.commit()
    except Exception:
        db.rollback()
        raise

    # Trigger automated supplier reorder if any Daily Item dropped below threshold
    inventory_admin_service.check_and_trigger_auto_reorder(db, store.StoreId, settings)

    return get_order_detail(db, order.OrderId, user)


def delete_order(db: Session, order_id: int, user: User, settings: Settings) -> None:
    if not settings.ORDER_ALLOW_DELETE:
        raise ForbiddenError("Order deletion/cancellation is disabled by configuration.")

    order = _get_owned_order(db, order_id, user)
    try:
        if settings.ORDER_DELETE_MODE == "soft":
            order.Status = "cancelled"
            order.DeletedAtUtc = _utcnow()
            order.UpdatedAtUtc = _utcnow()
        else:
            db.delete(order)
        db.commit()
    except Exception:
        db.rollback()
        raise


def duplicate_order(db: Session, order_id: int, user: User, settings: Settings) -> OrderResponse:
    original = _get_owned_order(db, order_id, user)
    store = db.scalar(select(Store).where(Store.StoreId == original.StoreId, Store.IsActive == True))  # noqa: E712
    if not store:
        raise AppError("The store for this order is no longer active.", code="STORE_NOT_FOUND")

    item_inputs = [
        OrderItemInput(product_id=item.ProductId, quantity=item.Quantity, notes=item.Notes)
        for item in original.items
    ]
    if not item_inputs:
        raise AppError("Cannot duplicate an empty order.", code="EMPTY_ORDER")

    try:
        # Duplicate as a new draft with current store pricing; stock is revalidated upon submission
        new_items, subtotal, tax_total, grand_total = _build_validated_items(
            db, original.StoreId, item_inputs, settings, require_stock=False
        )
        new_order = Order(
            OrderReference=_generate_order_reference(),
            UserId=user.UserId,
            StoreId=original.StoreId,
            Status="draft",
            CurrencyCode=settings.ORDER_CURRENCY,
            Subtotal=subtotal,
            DiscountTotal=Decimal("0.00"),
            TaxTotal=tax_total,
            GrandTotal=grand_total,
            items=new_items,
        )
        db.add(new_order)
        db.commit()
    except Exception:
        db.rollback()
        raise

    return get_order_detail(db, new_order.OrderId, user)
