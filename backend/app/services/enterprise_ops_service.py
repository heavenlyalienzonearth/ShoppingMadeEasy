from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from io import BytesIO
from zoneinfo import ZoneInfo

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.core.exceptions import AppError, NotFoundError
from app.models import (
    ActivityAuditLog,
    FavoriteProduct,
    InventoryBatch,
    Order,
    OrderItem,
    Product,
    ProductCategory,
    Store,
    StoreInventory,
    Supplier,
    SupplierProductRate,
    SupplierPurchaseOrderItem,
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
    wastage_items: list[dict] = []
    for wb in waste_batches:
        unit_cost = cost_by_product.get(wb.ProductId) or _quantize(inv_price_map.get(wb.ProductId, Decimal("0.00")) * Decimal("0.75"))
        line_waste = _quantize(unit_cost * wb.RemainingQuantity)
        wastage_cost += line_waste
        wastage_units += wb.RemainingQuantity
        wastage_items.append(
            {
                "batch_id": wb.BatchId,
                "product_id": wb.ProductId,
                "product_name": wb.product.ProductName,
                "brand_name": wb.product.BrandName,
                "unit_of_measure": wb.product.UnitOfMeasure,
                "batch_number": wb.BatchNumber,
                "remaining_quantity": wb.RemainingQuantity,
                "unit_cost": float(unit_cost),
                "wastage_cost": float(line_waste),
                "status": wb.Status,
                "expiry_date_utc": _as_utc(wb.ExpiryDateUtc).isoformat(),
            }
        )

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
        "wastage_items": wastage_items,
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


def list_discontinuing_products(db: Session, store_id: int, settings: Settings) -> list[dict]:
    invs = db.scalars(
        select(StoreInventory)
        .join(Product, StoreInventory.ProductId == Product.ProductId)
        .options(joinedload(StoreInventory.product).joinedload(Product.category))
        .where(
            StoreInventory.StoreId == store_id,
            StoreInventory.IsDiscontinuing == True,  # noqa: E712
            Product.IsActive == True,  # noqa: E712
        )
        .order_by(StoreInventory.AvailableQuantity.asc(), Product.ProductName.asc())
    ).all()

    cutoff_7d = datetime.now(timezone.utc) - timedelta(days=7)
    sold_rows = db.execute(
        select(OrderItem.ProductId, func.coalesce(func.sum(OrderItem.Quantity), 0))
        .join(Order, OrderItem.OrderId == Order.OrderId)
        .where(
            Order.StoreId == store_id,
            Order.DeletedAtUtc.is_(None),
            Order.Status != "cancelled",
            Order.CreatedAtUtc >= cutoff_7d,
        )
        .group_by(OrderItem.ProductId)
    ).all()
    sold_map = {pid: int(qty) for pid, qty in sold_rows}

    result: list[dict] = []
    for inv in invs:
        p = inv.product
        disc_pct = Decimal(inv.DiscontinueDiscountPct or 0)
        discounted_price = _quantize(
            Decimal(inv.UnitPrice) * (Decimal("100.00") - disc_pct) / Decimal("100.00")
        )
        units_sold = sold_map.get(p.ProductId, 0)
        result.append(
            {
                "product_id": p.ProductId,
                "product_name": p.ProductName,
                "product_type": p.ProductType or p.ProductName,
                "brand_name": p.BrandName,
                "category_name": p.category.CategoryName,
                "unit_of_measure": p.UnitOfMeasure,
                "available_quantity": inv.AvailableQuantity,
                "unit_price": float(inv.UnitPrice),
                "discontinue_discount_pct": float(disc_pct),
                "discounted_price": float(discounted_price),
                "units_sold_7d": units_sold,
                "is_slow_moving": inv.AvailableQuantity > 0 and units_sold <= 2,
                "is_out_of_shelf": inv.AvailableQuantity <= 0,
                "discontinued_at_utc": _as_utc(inv.DiscontinuedAtUtc).isoformat() if inv.DiscontinuedAtUtc else None,
                "currency_code": settings.ORDER_CURRENCY,
            }
        )
    return result


def update_discontinuing_product(
    db: Session,
    *,
    store_id: int,
    product_id: int,
    user: User,
    is_discontinuing: bool = True,
    discount_pct: Decimal = Decimal("50.00"),
) -> dict:
    inv = db.scalar(
        select(StoreInventory)
        .options(joinedload(StoreInventory.product))
        .where(StoreInventory.StoreId == store_id, StoreInventory.ProductId == product_id)
    )
    if not inv:
        raise NotFoundError("Product not found in your store inventory.", code="PRODUCT_NOT_FOUND")

    clamped = min(Decimal("95.00"), max(Decimal("0.00"), discount_pct))
    inv.IsDiscontinuing = is_discontinuing
    inv.DiscontinueDiscountPct = clamped if is_discontinuing else Decimal("0.00")
    if is_discontinuing and not inv.DiscontinuedAtUtc:
        inv.DiscontinuedAtUtc = datetime.now(timezone.utc)
    elif not is_discontinuing:
        inv.DiscontinuedAtUtc = None

    db.commit()
    record_audit_log(
        db,
        store_id=store_id,
        user=user,
        action_type="update_discontinuing_discount",
        entity_type="StoreInventory",
        entity_id=product_id,
        details=(
            f"Updated {inv.product.ProductName}: is_discontinuing={is_discontinuing}, "
            f"discount={clamped}%"
        ),
    )
    return {
        "product_id": product_id,
        "is_discontinuing": inv.IsDiscontinuing,
        "discontinue_discount_pct": float(inv.DiscontinueDiscountPct),
    }


def purge_discontinued_product(
    db: Session,
    *,
    store_id: int,
    product_id: int,
    user: User,
) -> dict:
    inv = db.scalar(
        select(StoreInventory)
        .options(joinedload(StoreInventory.product))
        .where(StoreInventory.StoreId == store_id, StoreInventory.ProductId == product_id)
    )
    if not inv:
        raise NotFoundError("Product not found in your store inventory.", code="PRODUCT_NOT_FOUND")

    prod = inv.product
    prod_name = prod.ProductName

    # Remove from StoreInventory, InventoryBatches, SupplierProductRates (store suppliers), FavoriteProducts
    db.execute(
        delete(InventoryBatch).where(
            InventoryBatch.StoreId == store_id, InventoryBatch.ProductId == product_id
        )
    )
    supplier_ids = db.scalars(select(Supplier.SupplierId).where(Supplier.StoreId == store_id)).all()
    if supplier_ids:
        db.execute(
            delete(SupplierProductRate).where(
                SupplierProductRate.SupplierId.in_(supplier_ids),
                SupplierProductRate.ProductId == product_id,
            )
        )
    db.execute(delete(FavoriteProduct).where(FavoriteProduct.ProductId == product_id))
    db.delete(inv)
    db.flush()

    other_store_inv = db.scalar(
        select(StoreInventory.StoreInventoryId).where(StoreInventory.ProductId == product_id)
    )
    has_order_items = db.scalar(
        select(OrderItem.OrderItemId).where(OrderItem.ProductId == product_id)
    )
    has_po_items = db.scalar(
        select(SupplierPurchaseOrderItem.PurchaseOrderItemId).where(
            SupplierPurchaseOrderItem.ProductId == product_id
        )
    )
    if not other_store_inv and not has_order_items and not has_po_items:
        db.delete(prod)
        product_deleted = True
    else:
        if not other_store_inv:
            prod.IsActive = False
        product_deleted = False

    db.commit()
    record_audit_log(
        db,
        store_id=store_id,
        user=user,
        action_type="purge_discontinued_product",
        entity_type="Product",
        entity_id=product_id,
        details=f"Removed discontinued product {prod_name} from store tables (product_row_deleted={product_deleted})",
    )
    return {
        "deleted_product_id": product_id,
        "product_name": prod_name,
        "product_row_deleted": product_deleted,
    }


def generate_daily_closing_pnl_excel(
    db: Session,
    *,
    store_id: int,
    settings: Settings,
    report_date: date | None = None,
) -> tuple[bytes, str]:
    """Generate a color-coded Daily Closing Profit & Loss Excel report for today."""
    tz = ZoneInfo(settings.APP_TIMEZONE)
    local_day = report_date or datetime.now(tz).date()
    start_local = datetime(local_day.year, local_day.month, local_day.day, 0, 0, 0, tzinfo=tz)
    end_local = start_local + timedelta(days=1)
    start_utc = start_local.astimezone(timezone.utc)
    end_utc = end_local.astimezone(timezone.utc)

    store = db.scalar(select(Store).where(Store.StoreId == store_id))
    store_name = store.StoreName if store else f"Store #{store_id}"

    # Latest supplier buying cost per product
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

    # Today's qualifying orders
    orders = db.scalars(
        select(Order)
        .options(
            joinedload(Order.items)
            .joinedload(OrderItem.product)
            .joinedload(Product.category)
        )
        .where(
            Order.StoreId == store_id,
            Order.DeletedAtUtc.is_(None),
            Order.Status.not_in(["draft", "cancelled"]),
            Order.CreatedAtUtc >= start_utc,
            Order.CreatedAtUtc < end_utc,
        )
    ).unique().all()

    agg: dict[int, dict] = {}
    total_rewards = Decimal("0.00")
    total_units = 0
    for o in orders:
        total_rewards += Decimal(o.PickupRewardAmount or 0)
        if o.GreenBonusStatus == "verified":
            total_rewards += Decimal(o.GreenBonusAmount or 0)
        for it in o.items:
            p = it.product
            pid = it.ProductId
            total_units += it.Quantity
            selling_unit = _quantize(Decimal(it.UnitPriceSnapshot))
            buying_unit = _quantize(cost_by_product.get(pid, selling_unit * Decimal("0.75")))
            line_rev = _quantize(Decimal(it.LineTotal))
            line_cost = _quantize(buying_unit * it.Quantity)
            if pid not in agg:
                agg[pid] = {
                    "product_name": f"{p.BrandName} — {it.ProductNameSnapshot}" if p else it.ProductNameSnapshot,
                    "category_name": p.category.CategoryName if (p and p.category) else "General",
                    "unit": it.UnitOfMeasureSnapshot,
                    "qty": 0,
                    "buying_unit": buying_unit,
                    "selling_unit": selling_unit,
                    "total_cost": Decimal("0.00"),
                    "total_rev": Decimal("0.00"),
                }
            agg[pid]["qty"] += it.Quantity
            agg[pid]["total_cost"] += line_cost
            agg[pid]["total_rev"] += line_rev

    # Today's wastage / expired or returned batches
    waste_batches = db.scalars(
        select(InventoryBatch)
        .options(joinedload(InventoryBatch.product))
        .where(
            InventoryBatch.StoreId == store_id,
            InventoryBatch.Status.in_(["returned", "expired"]),
            InventoryBatch.ExpiryDateUtc >= start_utc,
            InventoryBatch.ExpiryDateUtc < end_utc,
        )
    ).all()
    wastage_rows: list[dict] = []
    total_wastage = Decimal("0.00")
    for wb in waste_batches:
        unit_cost = cost_by_product.get(wb.ProductId, Decimal("0.00"))
        if unit_cost <= Decimal("0.00"):
            inv = db.scalar(
                select(StoreInventory).where(
                    StoreInventory.StoreId == store_id, StoreInventory.ProductId == wb.ProductId
                )
            )
            if inv:
                unit_cost = _quantize(Decimal(inv.UnitPrice) * Decimal("0.75"))
        w_loss = _quantize(unit_cost * wb.RemainingQuantity)
        total_wastage += w_loss
        wastage_rows.append(
            {
                "name": f"{wb.product.BrandName} — {wb.product.ProductName} (Batch {wb.BatchNumber})",
                "unit": wb.product.UnitOfMeasure,
                "qty": wb.RemainingQuantity,
                "unit_cost": unit_cost,
                "loss": w_loss,
                "status": wb.Status,
            }
        )

    line_items = list(agg.values())
    for row in line_items:
        row["profit"] = _quantize(row["total_rev"] - row["total_cost"])
        row["margin_pct"] = (
            round((float(row["profit"]) / float(row["total_rev"])) * 100, 1)
            if row["total_rev"] > 0
            else 0.0
        )
    line_items.sort(key=lambda x: float(x["profit"]), reverse=True)

    gross_rev = _quantize(sum((r["total_rev"] for r in line_items), Decimal("0.00")))
    gross_cost = _quantize(sum((r["total_cost"] for r in line_items), Decimal("0.00")))
    gross_profit = _quantize(gross_rev - gross_cost)
    total_rewards = _quantize(total_rewards)
    total_wastage = _quantize(total_wastage)
    net_pnl = _quantize(gross_profit - total_wastage - total_rewards)

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Daily Closing P&L"

    # Title banner
    ws.merge_cells("A1:K1")
    ws["A1"] = f"{store_name} — Daily Closing Profit & Loss Report ({local_day.isoformat()})"
    ws["A1"].font = Font(name="Calibri", size=14, bold=True, color="FFFFFF")
    ws["A1"].fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center")
    ws.row_dimensions[1].height = 28

    ws.merge_cells("A2:K2")
    ws["A2"] = (
        f"Generated: {datetime.now(tz).strftime('%Y-%m-%d %H:%M %Z')} | "
        f"Orders: {len(orders)} | Units Sold: {total_units} | Currency: {settings.ORDER_CURRENCY}"
    )
    ws["A2"].font = Font(name="Calibri", size=10, italic=True, color="334155")
    ws["A2"].fill = PatternFill(start_color="F1F5F9", end_color="F1F5F9", fill_type="solid")

    # P&L Executive Summary Block (rows 4..9)
    summary_rows = [
        ("Gross Sales Revenue", float(gross_rev), "DBEAFE", "1E40AF"),
        ("Total Buying Cost (COGS)", float(gross_cost), "F1F5F9", "334155"),
        ("Gross Profit on Sales", float(gross_profit), "DCFCE7" if gross_profit >= 0 else "FEE2E2", "166534" if gross_profit >= 0 else "991B1B"),
        ("Less: Wastage / Expired / Returned Loss", float(-total_wastage), "FEE2E2" if total_wastage > 0 else "F8FAFC", "991B1B" if total_wastage > 0 else "475569"),
        ("Less: Eco Pickup & Green Travel Rewards", float(-total_rewards), "FEF3C7" if total_rewards > 0 else "F8FAFC", "92400E" if total_rewards > 0 else "475569"),
        (
            "NET PROFIT / LOSS FOR TODAY",
            float(net_pnl),
            "DCFCE7" if net_pnl >= 0 else "FEE2E2",
            "166534" if net_pnl >= 0 else "991B1B",
        ),
    ]
    row_num = 4
    for label, val, bg_hex, fg_hex in summary_rows:
        ws.cell(row=row_num, column=1, value=label).font = Font(name="Calibri", size=11, bold=(row_num == 9), color=fg_hex)
        val_cell = ws.cell(row=row_num, column=2, value=val)
        val_cell.number_format = "#,##0.00"
        val_cell.font = Font(name="Calibri", size=11, bold=True, color=fg_hex)
        for c in (1, 2):
            ws.cell(row=row_num, column=c).fill = PatternFill(start_color=bg_hex, end_color=bg_hex, fill_type="solid")
        row_num += 1

    # Table header on row 11
    headers = [
        "Product & Brand",
        "Category",
        "Unit",
        "Qty Sold",
        "Buying Cost / Unit",
        "Selling Price / Unit",
        "Total Buying Cost",
        "Total Sales Revenue",
        "Line Profit / Loss",
        "Margin %",
        "Color Explanation",
    ]
    header_row = 11
    ws.append([])  # row 10 spacer
    ws.append(headers)
    hdr_fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
    hdr_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
    for col_idx in range(1, 12):
        cell = ws.cell(row=header_row, column=col_idx)
        cell.fill = hdr_fill
        cell.font = hdr_font
        cell.alignment = Alignment(horizontal="right" if col_idx in {4, 5, 6, 7, 8, 9, 10} else "left", vertical="center")

    def _tier_style(profit_val: Decimal, margin: float) -> tuple[str, str, str]:
        if profit_val < Decimal("0.00"):
            return "FEE2E2", "991B1B", "LOSS — Sold below buying cost"
        if margin >= 25.0:
            return "DCFCE7", "166534", "High Profit (>= 25% margin)"
        if margin >= 10.0:
            return "DBEAFE", "1E40AF", "Healthy Profit (10% - 24.9%)"
        return "FEF3C7", "92400E", "Low Margin (< 10%)"

    for item in line_items:
        r_idx = ws.max_row + 1
        bg_hex, fg_hex, explanation = _tier_style(item["profit"], item["margin_pct"])
        ws.append([
            item["product_name"],
            item["category_name"],
            item["unit"],
            item["qty"],
            float(item["buying_unit"]),
            float(item["selling_unit"]),
            float(item["total_cost"]),
            float(item["total_rev"]),
            float(item["profit"]),
            f"{item['margin_pct']}%",
            explanation,
        ])
        fill = PatternFill(start_color=bg_hex, end_color=bg_hex, fill_type="solid")
        for col_idx in range(1, 12):
            cell = ws.cell(row=r_idx, column=col_idx)
            cell.fill = fill
            if col_idx in {5, 6, 7, 8, 9}:
                cell.number_format = "#,##0.00"
            if col_idx in {9, 11}:
                cell.font = Font(name="Calibri", size=10, bold=True, color=fg_hex)

    # Wastage lines (if any)
    for w in wastage_rows:
        r_idx = ws.max_row + 1
        ws.append([
            w["name"],
            "Wastage / Write-Off",
            w["unit"],
            w["qty"],
            float(w["unit_cost"]),
            0.0,
            float(w["loss"]),
            0.0,
            float(-w["loss"]),
            "-100.0%",
            f"WASTAGE LOSS — Batch {w['status']}",
        ])
        w_fill = PatternFill(start_color="FEE2E2", end_color="FEE2E2", fill_type="solid")
        for col_idx in range(1, 12):
            cell = ws.cell(row=r_idx, column=col_idx)
            cell.fill = w_fill
            if col_idx in {5, 6, 7, 8, 9}:
                cell.number_format = "#,##0.00"
            if col_idx in {9, 11}:
                cell.font = Font(name="Calibri", size=10, bold=True, color="991B1B")

    # Color Legend at bottom
    ws.append([])
    legend_title_row = ws.max_row + 1
    ws.cell(row=legend_title_row, column=1, value="Color Legend").font = Font(bold=True, size=10)
    for bg_hex, fg_hex, desc in [
        ("DCFCE7", "166534", "Green = High Profit (>= 25% margin) or Net Profit"),
        ("DBEAFE", "1E40AF", "Blue = Healthy Profit (10% - 24.9% margin)"),
        ("FEF3C7", "92400E", "Amber = Low Margin (< 10%) or Eco Rewards Deduction"),
        ("FEE2E2", "991B1B", "Red = Loss (sold below cost) or Wastage Write-Off"),
    ]:
        lr = ws.max_row + 1
        c = ws.cell(row=lr, column=1, value=desc)
        c.fill = PatternFill(start_color=bg_hex, end_color=bg_hex, fill_type="solid")
        c.font = Font(size=9, bold=True, color=fg_hex)

    widths = [36, 18, 12, 10, 18, 18, 18, 20, 18, 12, 32]
    for idx, width in enumerate(widths, start=1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(idx)].width = width

    buf = BytesIO()
    wb.save(buf)
    filename = f"daily_closing_pnl_{local_day.strftime('%Y%m%d')}.xlsx"
    return buf.getvalue(), filename
