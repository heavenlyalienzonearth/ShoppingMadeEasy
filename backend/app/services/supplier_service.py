from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import email
from email.utils import parseaddr
import imaplib
from io import BytesIO

import openpyxl
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.core.exceptions import AppError, NotFoundError
from app.models import (
    Product,
    ProductCategory,
    Store,
    StoreInventory,
    Supplier,
    SupplierProductRate,
)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _quantize(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _compute_overdue_status(supplier: Supplier, settings: Settings) -> tuple[bool, datetime, str | None]:
    now = _utcnow()
    if supplier.PromisedNextEmailDateUtc is not None:
        due = _as_utc(supplier.PromisedNextEmailDateUtc) or now
        if now > due:
            return True, due, f"Promised rate-chart email date ({due.strftime('%Y-%m-%d')}) has passed."
        return False, due, None

    base = _as_utc(supplier.LastRateChartUploadedAtUtc) or _as_utc(supplier.CreatedAtUtc) or now
    due = base + timedelta(days=settings.SUPPLIER_RATE_UPDATE_INTERVAL_DAYS)
    if now > due:
        return (
            True,
            due,
            f"Monthly rate-chart email overdue (last uploaded: {base.strftime('%Y-%m-%d')}).",
        )
    return False, due, None


def _to_supplier_dict(supplier: Supplier, settings: Settings) -> dict:
    is_overdue, next_due, overdue_reason = _compute_overdue_status(supplier, settings)
    rates = []
    for r in supplier.rate_chart:
        pct_change = None
        if r.PreviousUnitPrice and r.PreviousUnitPrice > Decimal("0.00"):
            pct_change = float(
                round(((r.SupplierUnitPrice - r.PreviousUnitPrice) / r.PreviousUnitPrice) * Decimal("100"), 2)
            )
        rates.append(
            {
                "supplier_rate_id": r.SupplierRateId,
                "product_id": r.ProductId,
                "product_name": r.product.ProductName,
                "unit_of_measure": r.product.UnitOfMeasure,
                "supplier_unit_price": float(r.SupplierUnitPrice),
                "previous_unit_price": float(r.PreviousUnitPrice) if r.PreviousUnitPrice is not None else None,
                "price_change_pct": pct_change,
                "is_available": r.IsAvailable,
                "last_updated_at_utc": _as_utc(r.LastUpdatedAtUtc),
            }
        )

    return {
        "supplier_id": supplier.SupplierId,
        "store_id": supplier.StoreId,
        "supplier_name": supplier.SupplierName,
        "email": supplier.Email,
        "contact_number": supplier.ContactNumber,
        "last_rate_chart_uploaded_at_utc": _as_utc(supplier.LastRateChartUploadedAtUtc),
        "promised_next_email_date_utc": _as_utc(supplier.PromisedNextEmailDateUtc),
        "owner_comment": supplier.OwnerComment,
        "next_expected_email_at_utc": next_due,
        "is_overdue": is_overdue,
        "overdue_reason": overdue_reason,
        "currency_code": settings.ORDER_CURRENCY,
        "rate_chart": rates,
    }


def list_suppliers(db: Session, store_id: int, settings: Settings) -> list[dict]:
    suppliers = db.scalars(
        select(Supplier)
        .options(joinedload(Supplier.rate_chart).joinedload(SupplierProductRate.product))
        .where(Supplier.StoreId == store_id, Supplier.IsActive == True)  # noqa: E712
        .order_by(Supplier.SupplierName)
    ).unique().all()
    return [_to_supplier_dict(s, settings) for s in suppliers]


def create_supplier(
    db: Session,
    store_id: int,
    supplier_name: str,
    email_addr: str,
    contact_number: str,
    settings: Settings,
) -> dict:
    store = db.scalar(select(Store).where(Store.StoreId == store_id, Store.IsActive == True))  # noqa: E712
    if not store:
        raise NotFoundError("Store not found.", code="STORE_NOT_FOUND")

    supplier = Supplier(
        StoreId=store_id,
        SupplierName=supplier_name.strip(),
        Email=email_addr.strip().lower(),
        ContactNumber=contact_number.strip(),
        LastRateChartUploadedAtUtc=_utcnow(),
        IsActive=True,
    )
    db.add(supplier)
    db.flush()

    # Initialize rate chart from existing store inventory products
    inv_rows = db.scalars(
        select(StoreInventory).where(StoreInventory.StoreId == store_id)
    ).all()
    for inv in inv_rows:
        db.add(
            SupplierProductRate(
                SupplierId=supplier.SupplierId,
                ProductId=inv.ProductId,
                SupplierUnitPrice=_quantize(inv.UnitPrice),
                PreviousUnitPrice=None,
                IsAvailable=True,
            )
        )

    db.commit()
    loaded = db.scalar(
        select(Supplier)
        .options(joinedload(Supplier.rate_chart).joinedload(SupplierProductRate.product))
        .where(Supplier.SupplierId == supplier.SupplierId)
    )
    return _to_supplier_dict(loaded, settings)


def generate_rate_chart_template() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "SupplierRateChart"
    ws.append([
        "product_name",
        "unit_price",
        "status",
        "category_name",
        "unit_of_measure",
        "is_seasonal",
    ])
    ws.append(["Organic Baby Spinach", 68.00, "available", "Fresh Produce", "250 g", "false"])
    ws.append(["Hass Avocados", 225.00, "discontinued", "Fresh Produce", "2 pcs", "false"])
    ws.append(["Organic Honey", 310.00, "available", "Snacks & Pantry", "500 g", "false"])
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def upload_supplier_rate_chart_excel(
    db: Session,
    store_id: int,
    supplier_id: int,
    file_bytes: bytes,
    settings: Settings,
) -> dict:
    supplier = db.scalar(
        select(Supplier)
        .options(joinedload(Supplier.rate_chart).joinedload(SupplierProductRate.product))
        .where(Supplier.SupplierId == supplier_id, Supplier.StoreId == store_id, Supplier.IsActive == True)  # noqa: E712
    )
    if not supplier:
        raise NotFoundError("Supplier not found for this store.", code="SUPPLIER_NOT_FOUND")

    try:
        wb = openpyxl.load_workbook(BytesIO(file_bytes), data_only=True)
    except Exception as exc:
        raise AppError("Invalid Excel (.xlsx) rate-chart file.", code="INVALID_EXCEL") from exc

    ws = wb.active
    raw_rows = list(ws.iter_rows(values_only=True))
    if len(raw_rows) < 2:
        raise AppError("Rate-chart Excel must include a header row and at least one product.", code="EMPTY_UPLOAD")

    headers = [str(h).strip().lower() if h is not None else "" for h in raw_rows[0]]
    col_idx = {name: i for i, name in enumerate(headers) if name}
    if "product_name" not in col_idx or "unit_price" not in col_idx:
        raise AppError("Header must include 'product_name' and 'unit_price'.", code="INVALID_EXCEL_HEADERS")

    existing_rates_by_pid = {r.ProductId: r for r in supplier.rate_chart}
    seen_product_ids: set[int] = set()

    stats = {
        "price_increased": 0,
        "price_decreased": 0,
        "unchanged": 0,
        "newly_added": 0,
        "discontinued": 0,
    }

    try:
        for row in raw_rows[1:]:
            if not row or all(cell is None or str(cell).strip() == "" for cell in row):
                continue
            raw_name = row[col_idx["product_name"]]
            raw_price = row[col_idx["unit_price"]]
            if not raw_name or raw_price is None:
                continue

            clean_name = str(raw_name).strip()
            try:
                new_price = _quantize(Decimal(str(raw_price)))
            except InvalidOperation:
                continue

            status_val = "available"
            if "status" in col_idx and col_idx["status"] < len(row) and row[col_idx["status"]] is not None:
                status_val = str(row[col_idx["status"]]).strip().lower()
            is_avail = status_val not in {"discontinued", "unavailable", "false", "0", "no"}

            cat_name = "Snacks & Pantry"
            if "category_name" in col_idx and col_idx["category_name"] < len(row) and row[col_idx["category_name"]]:
                cat_name = str(row[col_idx["category_name"]]).strip()

            unit = "1 unit"
            if "unit_of_measure" in col_idx and col_idx["unit_of_measure"] < len(row) and row[col_idx["unit_of_measure"]]:
                unit = str(row[col_idx["unit_of_measure"]]).strip()

            is_seasonal = False
            if "is_seasonal" in col_idx and col_idx["is_seasonal"] < len(row) and row[col_idx["is_seasonal"]] is not None:
                is_seasonal = str(row[col_idx["is_seasonal"]]).strip().lower() in {"true", "1", "yes"}

            product = db.scalar(
                select(Product)
                .where(
                    func.lower(Product.ProductName) == clean_name.lower(),
                    func.lower(Product.UnitOfMeasure) == unit.lower(),
                )
                .order_by(Product.ProductId)
            )
            if not product:
                product = db.scalar(
                    select(Product)
                    .where(func.lower(Product.ProductName) == clean_name.lower())
                    .order_by(Product.ProductId)
                )
            if not product:
                category = db.scalar(
                    select(ProductCategory).where(func.lower(ProductCategory.CategoryName) == cat_name.lower())
                )
                if not category:
                    category = ProductCategory(
                        CategoryName=cat_name,
                        Description="Added from supplier rate chart",
                        IsActive=True,
                    )
                    db.add(category)
                    db.flush()

                product = Product(
                    ProductName=clean_name,
                    ProductType=clean_name,
                    Description=f"{clean_name} ({cat_name})",
                    CategoryId=category.CategoryId,
                    UnitOfMeasure=unit,
                    IsSeasonal=is_seasonal,
                    IsActive=True,
                )
                db.add(product)
                db.flush()

                # Also ensure store inventory entry exists for this newly added product
                inv = db.scalar(
                    select(StoreInventory).where(
                        StoreInventory.StoreId == store_id,
                        StoreInventory.ProductId == product.ProductId,
                    )
                )
                if not inv:
                    db.add(
                        StoreInventory(
                            StoreId=store_id,
                            ProductId=product.ProductId,
                            AvailableQuantity=0,
                            UnitPrice=new_price,
                        )
                    )

            seen_product_ids.add(product.ProductId)
            rate = existing_rates_by_pid.get(product.ProductId)
            if rate:
                old_price = _quantize(rate.SupplierUnitPrice)
                if not is_avail:
                    rate.IsAvailable = False
                    stats["discontinued"] += 1
                else:
                    rate.IsAvailable = True
                    if new_price != old_price:
                        rate.PreviousUnitPrice = old_price
                        rate.SupplierUnitPrice = new_price
                        if new_price > old_price:
                            stats["price_increased"] += 1
                        else:
                            stats["price_decreased"] += 1
                    else:
                        stats["unchanged"] += 1
            else:
                db.add(
                    SupplierProductRate(
                        SupplierId=supplier.SupplierId,
                        ProductId=product.ProductId,
                        SupplierUnitPrice=new_price,
                        PreviousUnitPrice=None,
                        IsAvailable=is_avail,
                    )
                )
                if is_avail:
                    stats["newly_added"] += 1
                else:
                    stats["discontinued"] += 1

        # Any previously available product for this supplier omitted from the new chart is marked discontinued
        for pid, rate in existing_rates_by_pid.items():
            if pid not in seen_product_ids and rate.IsAvailable:
                rate.IsAvailable = False
                stats["discontinued"] += 1

        supplier.LastRateChartUploadedAtUtc = _utcnow()
        supplier.PromisedNextEmailDateUtc = None
        supplier.OwnerComment = None
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {
        "supplier_id": supplier.SupplierId,
        "supplier_name": supplier.SupplierName,
        "uploaded_at_utc": supplier.LastRateChartUploadedAtUtc,
        **stats,
    }


def set_supplier_promised_date(
    db: Session,
    store_id: int,
    supplier_id: int,
    promised_date_utc: datetime,
    comment: str,
    settings: Settings,
) -> dict:
    supplier = db.scalar(
        select(Supplier)
        .options(joinedload(Supplier.rate_chart).joinedload(SupplierProductRate.product))
        .where(Supplier.SupplierId == supplier_id, Supplier.StoreId == store_id, Supplier.IsActive == True)  # noqa: E712
    )
    if not supplier:
        raise NotFoundError("Supplier not found for this store.", code="SUPPLIER_NOT_FOUND")

    now = _utcnow()
    supplier.PromisedNextEmailDateUtc = _as_utc(promised_date_utc)
    supplier.OwnerComment = comment.strip()
    supplier.NotificationDismissedAtUtc = now
    db.commit()
    db.refresh(supplier)
    return _to_supplier_dict(supplier, settings)


def sync_supplier_emails_from_imap(db: Session, store_id: int, settings: Settings) -> dict:
    """Read monthly Excel rate-chart emails from IMAP for each supplier since last read/promised date."""
    if not settings.IMAP_ENABLED or not settings.IMAP_HOST:
        return {
            "imap_enabled": False,
            "synced_suppliers": 0,
            "message": "IMAP email automation is disabled in .env (set IMAP_ENABLED=true and IMAP_HOST to enable).",
        }

    suppliers = db.scalars(
        select(Supplier).where(Supplier.StoreId == store_id, Supplier.IsActive == True)  # noqa: E712
    ).all()
    if not suppliers:
        return {"imap_enabled": True, "synced_suppliers": 0, "details": []}

    supplier_by_email = {s.Email.lower(): s for s in suppliers}
    synced_details: list[dict] = []

    client = (
        imaplib.IMAP4_SSL(settings.IMAP_HOST, settings.IMAP_PORT)
        if settings.IMAP_USE_SSL
        else imaplib.IMAP4(settings.IMAP_HOST, settings.IMAP_PORT)
    )
    try:
        client.login(settings.IMAP_USERNAME, settings.IMAP_PASSWORD)
        client.select("INBOX")

        for s_email, supplier in supplier_by_email.items():
            since_dt = (
                _as_utc(supplier.PromisedNextEmailDateUtc)
                or _as_utc(supplier.LastRateChartUploadedAtUtc)
                or (_utcnow() - timedelta(days=settings.SUPPLIER_RATE_UPDATE_INTERVAL_DAYS))
            )
            since_str = since_dt.strftime("%d-%b-%Y")
            typ, msg_nums = client.search(None, f'(FROM "{s_email}" SINCE "{since_str}")')
            if typ != "OK" or not msg_nums or not msg_nums[0]:
                continue

            for num in reversed(msg_nums[0].split()):
                _, msg_data = client.fetch(num, "(RFC822)")
                if not msg_data or not isinstance(msg_data[0], tuple):
                    continue
                msg = email.message_from_bytes(msg_data[0][1])
                sender = parseaddr(msg.get("From", ""))[1].lower()
                if sender != s_email:
                    continue

                uploaded = False
                for part in msg.walk():
                    fname = part.get_filename()
                    if fname and fname.lower().endswith((".xlsx", ".xlsm")):
                        payload = part.get_payload(decode=True)
                        if payload:
                            res = upload_supplier_rate_chart_excel(
                                db, store_id, supplier.SupplierId, payload, settings
                            )
                            synced_details.append(res)
                            uploaded = True
                            break
                if uploaded:
                    break
    finally:
        try:
            client.logout()
        except Exception:
            pass

    return {
        "imap_enabled": True,
        "synced_suppliers": len(synced_details),
        "details": synced_details,
    }
