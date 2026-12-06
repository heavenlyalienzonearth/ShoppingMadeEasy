from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.core.exceptions import AppError, NotFoundError
from app.models import (
    ActivityAuditLog,
    InventoryBatch,
    Order,
    OrderItem,
    Product,
    ProductCategory,
    Store,
    StoreInventory,
    Supplier,
    SupplierProductRate,
    User,
)


def _quantize(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def record_audit_log(
    db: Session,
    *,
    store_id: int,
    user: User | None,
    action_type: str,
    entity_type: str,
    entity_id: str | int | None,
    details: str,
) -> None:
    log = ActivityAuditLog(
        StoreId=store_id,
        UserId=user.UserId if user else None,
        UserName=user.FullName if user else "System",
        UserEmail=user.Email if user else "system@greenbasket.local",
        ActionType=action_type,
        EntityType=entity_type,
        EntityId=str(entity_id) if entity_id is not None else None,
        Details=details[:990],
    )
    db.add(log)
    db.commit()


def list_audit_logs(
    db: Session,
    store_id: int,
    page: int = 1,
    page_size: int = 20,
) -> dict:
    total = db.scalar(
        select(func.count(ActivityAuditLog.AuditLogId)).where(ActivityAuditLog.StoreId == store_id)
    ) or 0
    rows = db.scalars(
        select(ActivityAuditLog)
        .where(ActivityAuditLog.StoreId == store_id)
        .order_by(ActivityAuditLog.CreatedAtUtc.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "has_more": (page * page_size) < total,
        "items": [
            {
                "audit_log_id": r.AuditLogId,
                "user_name": r.UserName,
                "user_email": r.UserEmail,
                "action_type": r.ActionType,
                "entity_type": r.EntityType,
                "entity_id": r.EntityId,
                "details": r.Details,
                "created_at_utc": _as_utc(r.CreatedAtUtc).isoformat(),
            }
            for r in rows
        ],
    }


def _to_batch_dict(b: InventoryBatch, now: datetime) -> dict:
    exp = _as_utc(b.ExpiryDateUtc)
    days_left = (exp.date() - now.date()).days
    return {
        "batch_id": b.BatchId,
        "store_id": b.StoreId,
        "product_id": b.ProductId,
        "product_name": b.product.ProductName if b.product else "",
        "product_type": (b.product.ProductType or b.product.ProductName) if b.product else "",
        "brand_name": b.product.BrandName if b.product else "",
        "unit_of_measure": b.product.UnitOfMeasure if b.product else "",
        "batch_number": b.BatchNumber,
        "quantity": b.Quantity,
        "remaining_quantity": b.RemainingQuantity,
        "expiry_date_utc": exp.isoformat(),
        "days_until_expiry": days_left,
        "is_expired": days_left < 0,
        "status": b.Status,
        "discount_pct": float(b.DiscountPct),
        "created_at_utc": _as_utc(b.CreatedAtUtc).isoformat(),
    }


def list_expiring_batches(
    db: Session,
    store_id: int,
    days: int = 5,
) -> list[dict]:
    now = datetime.now(timezone.utc)
    cutoff = now + timedelta(days=days)
    rows = db.scalars(
        select(InventoryBatch)
        .options(joinedload(InventoryBatch.product))
        .where(
            InventoryBatch.StoreId == store_id,
            InventoryBatch.Status.in_(["active", "discounted"]),
            InventoryBatch.RemainingQuantity > 0,
            InventoryBatch.ExpiryDateUtc <= cutoff,
        )
        .order_by(InventoryBatch.ExpiryDateUtc.asc())
    ).all()
    return [_to_batch_dict(b, now) for b in rows]


def create_batch(
    db: Session,
    store_id: int,
    product_id: int,
    batch_number: str,
    quantity: int,
    expiry_date_utc: datetime,
    user: User,
) -> dict:
    inv = db.scalar(
        select(StoreInventory)
        .options(joinedload(StoreInventory.product))
        .where(StoreInventory.StoreId == store_id, StoreInventory.ProductId == product_id)
    )
    if not inv:
        raise NotFoundError("Product not found in store inventory.", code="PRODUCT_NOT_FOUND")

    batch = InventoryBatch(
        StoreId=store_id,
        ProductId=product_id,
        BatchNumber=batch_number.strip(),
        Quantity=quantity,
        RemainingQuantity=quantity,
        ExpiryDateUtc=_as_utc(expiry_date_utc),
        Status="active",
    )
    db.add(batch)
    db.commit()
    db.refresh(batch)
    record_audit_log(
        db,
        store_id=store_id,
        user=user,
        action_type="batch_created",
        entity_type="InventoryBatch",
        entity_id=batch.BatchId,
        details=f"Added batch {batch.BatchNumber} ({inv.product.BrandName} {inv.product.ProductName}, qty={quantity}, exp={batch.ExpiryDateUtc.date()})",
    )
    return _to_batch_dict(batch, datetime.now(timezone.utc))


def discount_batch(
    db: Session,
    store_id: int,
    batch_id: int,
    discount_pct: Decimal,
    user: User,
) -> dict:
    batch = db.scalar(
        select(InventoryBatch)
        .options(joinedload(InventoryBatch.product))
        .where(InventoryBatch.BatchId == batch_id, InventoryBatch.StoreId == store_id)
    )
    if not batch:
        raise NotFoundError("Batch not found.", code="BATCH_NOT_FOUND")
    if batch.Status not in {"active", "discounted"}:
        raise AppError(f"Cannot discount batch in '{batch.Status}' status.", code="INVALID_BATCH_STATUS")

    inv = db.scalar(
        select(StoreInventory).where(
            StoreInventory.StoreId == store_id, StoreInventory.ProductId == batch.ProductId
        )
    )
    if inv:
        old_price = inv.UnitPrice
        factor = Decimal("1.00") - (_quantize(discount_pct) / Decimal("100"))
        inv.UnitPrice = max(Decimal("1.00"), _quantize(old_price * factor))
        price_note = f"Price reduced {old_price} -> {inv.UnitPrice}"
    else:
        price_note = "Inventory row missing"

    batch.Status = "discounted"
    batch.DiscountPct = _quantize(discount_pct)
    db.commit()
    db.refresh(batch)
    record_audit_log(
        db,
        store_id=store_id,
        user=user,
        action_type="batch_discounted",
        entity_type="InventoryBatch",
        entity_id=batch.BatchId,
        details=f"Applied {discount_pct}% expiry clearance discount on {batch.product.BrandName} {batch.product.ProductName} (batch {batch.BatchNumber}). {price_note}",
    )
    return _to_batch_dict(batch, datetime.now(timezone.utc))


def return_batch(
    db: Session,
    store_id: int,
    batch_id: int,
    user: User,
) -> dict:
    batch = db.scalar(
        select(InventoryBatch)
        .options(joinedload(InventoryBatch.product))
        .where(InventoryBatch.BatchId == batch_id, InventoryBatch.StoreId == store_id)
    )
    if not batch:
        raise NotFoundError("Batch not found.", code="BATCH_NOT_FOUND")
    if batch.Status == "returned":
        raise AppError("Batch has already been returned/written off.", code="INVALID_BATCH_STATUS")

    inv = db.scalar(
        select(StoreInventory).where(
            StoreInventory.StoreId == store_id, StoreInventory.ProductId == batch.ProductId
        )
    )
    if inv and batch.RemainingQuantity > 0:
        inv.AvailableQuantity = max(0, inv.AvailableQuantity - batch.RemainingQuantity)

    batch.Status = "returned"
    db.commit()
    db.refresh(batch)
    record_audit_log(
        db,
        store_id=store_id,
        user=user,
        action_type="batch_returned",
        entity_type="InventoryBatch",
        entity_id=batch.BatchId,
        details=f"Returned/wrote off {batch.RemainingQuantity} units of {batch.product.BrandName} {batch.product.ProductName} (batch {batch.BatchNumber}).",
    )
    return _to_batch_dict(batch, datetime.now(timezone.utc))


def get_profit_and_dead_stock_report(
    db: Session,
    store_id: int,
    settings: Settings,
    days: int = 30,
) -> dict:
    since_utc = datetime.now(timezone.utc) - timedelta(days=days)

    inv_rows = db.scalars(
        select(StoreInventory)
        .options(joinedload(StoreInventory.product).joinedload(Product.category))
        .join(Product, StoreInventory.ProductId == Product.ProductId)
        .where(StoreInventory.StoreId == store_id, Product.IsActive == True)  # noqa: E712
    ).all()

    # Latest supplier cost per product (minimum available supplier rate for this store)
    rate_rows = db.scalars(
        select(SupplierProductRate)
        .join(Supplier, SupplierProductRate.SupplierId == Supplier.SupplierId)
        .where(Supplier.StoreId == store_id, SupplierProductRate.IsAvailable == True)  # noqa: E712
    ).all()
    cost_by_product: dict[int, Decimal] = {}
    for r in rate_rows:
        cur = cost_by_product.get(r.ProductId)
        if cur is None or r.SupplierUnitPrice < cur:
            cost_by_product[r.ProductId] = r.SupplierUnitPrice

    # Units sold & revenue in window
    sales_rows = db.execute(
        select(OrderItem.ProductId, func.sum(OrderItem.Quantity), func.sum(OrderItem.LineTotal))
        .join(Order, OrderItem.OrderId == Order.OrderId)
        .where(
            Order.StoreId == store_id,
            Order.DeletedAtUtc.is_(None),
            Order.Status.not_in(["draft", "cancelled"]),
            Order.CreatedAtUtc >= since_utc,
        )
        .group_by(OrderItem.ProductId)
    ).all()
    sold_map = {pid: (int(qty or 0), Decimal(str(rev or "0.00"))) for pid, qty, rev in sales_rows}

    # Wastage cost from returned/expired batches
    waste_batches = db.scalars(
        select(InventoryBatch)
        .options(joinedload(InventoryBatch.product))
        .where(
            InventoryBatch.StoreId == store_id,
            InventoryBatch.Status.in_(["returned", "expired"]),
        )
    ).all()
    inv_price_map = {inv.ProductId: inv.UnitPrice for inv in inv_rows}
    wastage_cost = Decimal("0.00")
    wastage_units = 0
    for wb in waste_batches:
        unit_cost = cost_by_product.get(wb.ProductId) or _quantize(inv_price_map.get(wb.ProductId, Decimal("0.00")) * Decimal("0.75"))
        wastage_cost += _quantize(unit_cost * wb.RemainingQuantity)
        wastage_units += wb.RemainingQuantity

    margin_items: list[dict] = []
    dead_stock_items: list[dict] = []
    total_realized_profit = Decimal("0.00")
    total_dead_stock_capital = Decimal("0.00")

    for inv in inv_rows:
        selling = _quantize(inv.UnitPrice)
        # Fallback estimate 75% of selling price if no supplier rate chart has been uploaded yet
        supplier_cost = _quantize(cost_by_product.get(inv.ProductId, selling * Decimal("0.75")))
        unit_profit = _quantize(selling - supplier_cost)
        margin_pct = round((float(unit_profit) / float(selling)) * 100, 1) if selling > 0 else 0.0
        units_sold, rev = sold_map.get(inv.ProductId, (0, Decimal("0.00")))
        realized_profit = _quantize(unit_profit * units_sold)
        total_realized_profit += realized_profit

        entry = {
            "product_id": inv.ProductId,
            "product_name": inv.product.ProductName,
            "product_type": inv.product.ProductType or inv.product.ProductName,
            "brand_name": inv.product.BrandName,
            "unit_of_measure": inv.product.UnitOfMeasure,
            "selling_price": float(selling),
            "supplier_cost": float(supplier_cost),
            "unit_profit": float(unit_profit),
            "margin_pct": margin_pct,
            "units_sold": units_sold,
            "realized_profit": float(realized_profit),
            "available_quantity": inv.AvailableQuantity,
        }
        margin_items.append(entry)

        if inv.AvailableQuantity > 0 and units_sold <= 1:
            tied_capital = _quantize(supplier_cost * inv.AvailableQuantity)
            total_dead_stock_capital += tied_capital
            dead_stock_items.append({**entry, "tied_up_capital": float(tied_capital)})

    margin_items.sort(key=lambda x: (x["realized_profit"], x["margin_pct"]), reverse=True)
    dead_stock_items.sort(key=lambda x: x["tied_up_capital"], reverse=True)

    return {
        "store_id": store_id,
        "days": days,
        "currency_code": settings.ORDER_CURRENCY,
        "total_realized_profit": float(_quantize(total_realized_profit)),
        "dead_stock_count": len(dead_stock_items),
        "dead_stock_capital": float(_quantize(total_dead_stock_capital)),
        "wastage_units": wastage_units,
        "wastage_cost": float(_quantize(wastage_cost)),
        "margin_items": margin_items,
        "dead_stock_items": dead_stock_items,
    }


def get_paged_store_inventory(
    db: Session,
    store_id: int,
    settings: Settings,
    *,
    page: int = 1,
    page_size: int = 25,
    search: str | None = None,
    category_id: int | None = None,
    filter_mode: str = "all",
) -> dict:
    base_stmt = (
        select(StoreInventory)
        .join(Product, StoreInventory.ProductId == Product.ProductId)
        .join(ProductCategory, Product.CategoryId == ProductCategory.CategoryId)
        .options(joinedload(StoreInventory.product).joinedload(Product.category))
        .where(StoreInventory.StoreId == store_id, Product.IsActive == True)  # noqa: E712
    )
    if search and search.strip():
        pat = f"%{search.strip()}%"
        base_stmt = base_stmt.where(
            or_(
                Product.ProductName.ilike(pat),
                Product.ProductType.ilike(pat),
                Product.BrandName.ilike(pat),
                Product.UnitOfMeasure.ilike(pat),
                ProductCategory.CategoryName.ilike(pat),
            )
        )
    if category_id is not None:
        base_stmt = base_stmt.where(Product.CategoryId == category_id)
    if filter_mode == "daily":
        base_stmt = base_stmt.where(StoreInventory.IsDailyItem == True)  # noqa: E712
    elif filter_mode == "low":
        base_stmt = base_stmt.where(StoreInventory.AvailableQuantity < StoreInventory.MinStockThreshold)

    total = db.scalar(select(func.count()).select_from(base_stmt.subquery())) or 0
    rows = db.scalars(
        base_stmt.order_by(Product.ProductType, Product.ProductName, Product.BrandName, Product.ProductId)
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    min_qty = settings.INVENTORY_MIN_AVAILABLE_QUANTITY
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "has_more": (page * page_size) < total,
        "items": [
            {
                "store_inventory_id": inv.StoreInventoryId,
                "store_id": inv.StoreId,
                "product_id": inv.ProductId,
                "product_name": inv.product.ProductName,
                "product_type": inv.product.ProductType or inv.product.ProductName,
                "brand_name": inv.product.BrandName,
                "description": inv.product.Description,
                "category_id": inv.product.CategoryId,
                "category_name": inv.product.category.CategoryName,
                "unit_of_measure": inv.product.UnitOfMeasure,
                "image_reference": inv.product.ImageReference,
                "available_quantity": inv.AvailableQuantity,
                "unit_price": float(inv.UnitPrice),
                "is_available": inv.AvailableQuantity >= min_qty,
                "is_seasonal": inv.product.IsSeasonal,
                "is_daily_item": inv.IsDailyItem,
                "min_stock_threshold": inv.MinStockThreshold,
                "auto_reorder_quantity": inv.AutoReorderQuantity,
                "currency_code": settings.ORDER_CURRENCY,
            }
            for inv in rows
        ],
    }
