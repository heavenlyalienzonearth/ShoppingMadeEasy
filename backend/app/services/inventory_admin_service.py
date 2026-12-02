from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from io import BytesIO
import re
import secrets

from fpdf import FPDF
import openpyxl
from pypdf import PdfReader
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.core.exceptions import AppError, NotFoundError
from app.models import (
    Product,
    ProductCategory,
    Store,
    StoreInventory,
    SupplierPurchaseOrder,
    SupplierPurchaseOrderItem,
)
from app.schemas.store import StoreInventoryItemResponse
from app.services.email_service import EmailService
from app.services.store_service import get_store_inventory


@dataclass
class ParsedInventoryRow:
    product_name: str
    quantity: int
    unit_price: Decimal
    unit_of_measure: str = "1 unit"
    category_name: str = "Seasonal & New"
    description: str | None = None
    is_seasonal: bool = False
    product_type: str | None = None
    brand_name: str | None = None


def _quantize(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def get_store_inventory_summary(
    db: Session,
    store_id: int,
    settings: Settings,
    threshold: int | None = None,
) -> dict:
    effective_threshold = threshold if threshold is not None else settings.INVENTORY_LOW_STOCK_THRESHOLD
    items: list[StoreInventoryItemResponse] = get_store_inventory(db, store_id, settings)
    low_stock = [
        {
            **item.model_dump(),
            "recommended_order_qty": settings.INVENTORY_DEFAULT_RESTOCK_QTY,
        }
        for item in items
        if (not item.is_daily_item)
        and item.available_quantity < (threshold if threshold is not None else item.min_stock_threshold)
    ]
    return {
        "store_id": store_id,
        "low_stock_threshold": effective_threshold,
        "default_restock_quantity": settings.INVENTORY_DEFAULT_RESTOCK_QTY,
        "total_products_count": len(items),
        "low_stock_count": len(low_stock),
        "available_products": [item.model_dump() for item in items],
        "low_stock_products": low_stock,
    }


def generate_supplier_invoice_pdf(
    db: Session,
    store_id: int,
    items: list[dict],
    supplier_name: str,
    settings: Settings,
) -> tuple[bytes, str]:
    store = db.scalar(select(Store).where(Store.StoreId == store_id, Store.IsActive == True))  # noqa: E712
    if not store:
        raise NotFoundError("Store not found.", code="STORE_NOT_FOUND")
    if not items:
        raise AppError("Select at least one product to generate a supplier invoice.", code="EMPTY_INVOICE")

    product_ids = [int(i["product_id"]) for i in items]
    inv_rows = db.scalars(
        select(StoreInventory)
        .options(joinedload(StoreInventory.product))
        .where(StoreInventory.StoreId == store_id, StoreInventory.ProductId.in_(product_ids))
    ).all()
    inv_map = {row.ProductId: row for row in inv_rows}

    invoice_ref = f"SUP-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{secrets.token_hex(2).upper()}"
    pdf = FPDF()
    pdf.add_page()
    pdf.set_auto_page_break(auto=True, margin=15)

    pdf.set_font("Helvetica", "B", 16)
    pdf.cell(0, 10, f"{settings.APP_NAME} - Supplier Restock Invoice", ln=True)
    pdf.set_font("Helvetica", "", 10)
    pdf.cell(0, 6, f"Invoice Ref: {invoice_ref}   |   Date (UTC): {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M')}", ln=True)
    pdf.cell(0, 6, f"Store: {store.StoreName} ({store.Area}, {store.City})", ln=True)
    pdf.cell(0, 6, f"Supplier: {supplier_name}", ln=True)
    pdf.ln(5)

    # Table header
    pdf.set_font("Helvetica", "B", 9)
    pdf.set_fill_color(230, 244, 237)
    pdf.cell(68, 8, "Product / Brand", border=1, fill=True)
    pdf.cell(24, 8, "Unit", border=1, fill=True)
    pdf.cell(22, 8, "In Stock", border=1, align="R", fill=True)
    pdf.cell(22, 8, "Order Qty", border=1, align="R", fill=True)
    pdf.cell(26, 8, "Unit Price", border=1, align="R", fill=True)
    pdf.cell(28, 8, "Line Total", border=1, align="R", fill=True, ln=True)

    # Group items by ProductType
    grouped_rows: dict[str, list[tuple[StoreInventory, int]]] = {}
    for req in items:
        pid = int(req["product_id"])
        qty = int(req["order_quantity"])
        if qty <= 0:
            continue
        inv = inv_map.get(pid)
        if not inv:
            raise AppError(f"Product ID {pid} not found in store inventory.", code="PRODUCT_NOT_FOUND")
        p_type = inv.product.ProductType or inv.product.ProductName
        grouped_rows.setdefault(p_type, []).append((inv, qty))

    grand_total = Decimal("0.00")
    for p_type, entries in grouped_rows.items():
        pdf.set_font("Helvetica", "B", 9)
        pdf.set_fill_color(241, 245, 249)
        pdf.cell(190, 7, f"  {p_type} ({len(entries)} {'variant' if len(entries) == 1 else 'variants'})", border=1, fill=True, ln=True)

        pdf.set_font("Helvetica", "", 9)
        for inv, qty in entries:
            unit_price = _quantize(inv.UnitPrice)
            line_total = _quantize(unit_price * qty)
            grand_total += line_total

            brand = inv.product.BrandName or "Standard"
            name = f"{brand} - {inv.product.ProductName}"[:34]
            unit = inv.product.UnitOfMeasure[:12]
            pdf.cell(68, 7, name, border=1)
            pdf.cell(24, 7, unit, border=1)
            pdf.cell(22, 7, str(inv.AvailableQuantity), border=1, align="R")
            pdf.cell(22, 7, str(qty), border=1, align="R")
            pdf.cell(26, 7, f"{settings.ORDER_CURRENCY} {unit_price:.2f}", border=1, align="R")
            pdf.cell(28, 7, f"{settings.ORDER_CURRENCY} {line_total:.2f}", border=1, align="R", ln=True)

    pdf.ln(3)
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 8, f"Estimated Invoice Total: {settings.ORDER_CURRENCY} {grand_total:.2f}", align="R", ln=True)

    return bytes(pdf.output()), f"{invoice_ref}.pdf"


def generate_excel_template() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "InventoryUpload"
    ws.append([
        "product_name",
        "product_type",
        "brand_name",
        "category_name",
        "unit_of_measure",
        "quantity",
        "unit_price",
        "description",
        "is_seasonal",
    ])
    ws.append(["A2 Farm Fresh Milk", "Milk", "Nandini", "Dairy & Eggs", "500 ml", 25, 28.00, "Refill existing Nandini Milk", "false"])
    ws.append(["Malai Paneer", "Paneer", "Heritage", "Dairy & Eggs", "400 gms", 18, 210.00, "New Heritage Paneer 400g pack", "false"])
    ws.append(["Dragon Fruit", "Dragon Fruit", "ExoticFarms", "Seasonal & New", "500 g", 20, 195.00, "Fresh pink dragon fruit (seasonal)", "true"])
    ws.append(["Kashmiri Saffron Honey", "Honey", "ValleyPure", "Snacks & Pantry", "250 g", 15, 340.00, "Pure saffron-infused honey", "true"])
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _upsert_inventory_rows(
    db: Session,
    store_id: int,
    rows: list[ParsedInventoryRow],
    settings: Settings,
) -> dict:
    if not rows:
        raise AppError("No valid product rows found in the uploaded file.", code="EMPTY_UPLOAD")

    refilled_count = 0
    created_count = 0
    processed_items: list[dict] = []

    try:
        for row in rows:
            clean_name = row.product_name.strip()
            if not clean_name or row.quantity <= 0:
                continue

            clean_unit = (row.unit_of_measure or "1 unit").strip()
            if row.brand_name:
                product = db.scalar(
                    select(Product).where(
                        func.lower(Product.ProductName) == clean_name.lower(),
                        func.lower(Product.BrandName) == row.brand_name.strip().lower(),
                        func.lower(Product.UnitOfMeasure) == clean_unit.lower(),
                    )
                )
            else:
                product = db.scalar(
                    select(Product).where(
                        func.lower(Product.ProductName) == clean_name.lower(),
                        func.lower(Product.UnitOfMeasure) == clean_unit.lower(),
                    )
                )
                if not product:
                    product = db.scalar(
                        select(Product).where(func.lower(Product.ProductName) == clean_name.lower())
                    )
            if product:
                if row.is_seasonal and not product.IsSeasonal:
                    product.IsSeasonal = True
                inv = db.scalar(
                    select(StoreInventory).where(
                        StoreInventory.StoreId == store_id,
                        StoreInventory.ProductId == product.ProductId,
                    )
                )
                if inv:
                    inv.AvailableQuantity += row.quantity
                    if row.unit_price > Decimal("0.00"):
                        inv.UnitPrice = _quantize(row.unit_price)
                else:
                    price = _quantize(row.unit_price) if row.unit_price > Decimal("0.00") else Decimal("50.00")
                    inv = StoreInventory(
                        StoreId=store_id,
                        ProductId=product.ProductId,
                        AvailableQuantity=row.quantity,
                        UnitPrice=price,
                    )
                    db.add(inv)
                refilled_count += 1
                action = "refilled"
            else:
                cat_name = (row.category_name or "Seasonal & New").strip()
                category = db.scalar(
                    select(ProductCategory).where(func.lower(ProductCategory.CategoryName) == cat_name.lower())
                )
                if not category:
                    category = ProductCategory(
                        CategoryName=cat_name,
                        Description="Added via store owner inventory upload",
                        IsActive=True,
                    )
                    db.add(category)
                    db.flush()

                product = Product(
                    ProductName=clean_name,
                    ProductType=(row.product_type or clean_name).strip(),
                    BrandName=(row.brand_name or "Standard").strip(),
                    Description=row.description or f"{clean_name} ({cat_name})",
                    CategoryId=category.CategoryId,
                    UnitOfMeasure=clean_unit,
                    IsSeasonal=row.is_seasonal,
                    IsActive=True,
                )
                db.add(product)
                db.flush()

                price = _quantize(row.unit_price) if row.unit_price > Decimal("0.00") else Decimal("50.00")
                inv = StoreInventory(
                    StoreId=store_id,
                    ProductId=product.ProductId,
                    AvailableQuantity=row.quantity,
                    UnitPrice=price,
                )
                db.add(inv)
                created_count += 1
                action = "created"

            processed_items.append(
                {
                    "product_name": product.ProductName,
                    "quantity_added": row.quantity,
                    "unit_price": float(inv.UnitPrice),
                    "is_seasonal": product.IsSeasonal,
                    "action": action,
                }
            )

        if not processed_items:
            raise AppError("No valid product rows with positive quantity found.", code="EMPTY_UPLOAD")

        db.commit()
    except Exception:
        db.rollback()
        raise

    return {
        "refilled_count": refilled_count,
        "created_count": created_count,
        "total_processed": len(processed_items),
        "currency_code": settings.ORDER_CURRENCY,
        "items": processed_items,
    }


def process_excel_upload(
    db: Session, store_id: int, file_bytes: bytes, settings: Settings
) -> dict:
    try:
        wb = openpyxl.load_workbook(BytesIO(file_bytes), data_only=True)
    except Exception as exc:
        raise AppError("Invalid Excel (.xlsx) file.", code="INVALID_EXCEL") from exc

    ws = wb.active
    raw_rows = list(ws.iter_rows(values_only=True))
    if len(raw_rows) < 2:
        raise AppError("Excel file must contain a header row and at least one data row.", code="EMPTY_UPLOAD")

    headers = [str(h).strip().lower() if h is not None else "" for h in raw_rows[0]]
    col_idx = {name: i for i, name in enumerate(headers) if name}

    if "product_name" not in col_idx or "quantity" not in col_idx:
        raise AppError(
            "Excel header must include 'product_name' and 'quantity' columns.",
            code="INVALID_EXCEL_HEADERS",
        )

    parsed: list[ParsedInventoryRow] = []
    for row in raw_rows[1:]:
        if not row or all(cell is None or str(cell).strip() == "" for cell in row):
            continue
        name_val = row[col_idx["product_name"]]
        qty_val = row[col_idx["quantity"]]
        if name_val is None or qty_val is None:
            continue
        try:
            qty = int(float(qty_val))
        except (ValueError, TypeError):
            continue
        if qty <= 0:
            continue

        price = Decimal("0.00")
        if "unit_price" in col_idx and col_idx["unit_price"] < len(row) and row[col_idx["unit_price"]] is not None:
            try:
                price = Decimal(str(row[col_idx["unit_price"]]))
            except InvalidOperation:
                price = Decimal("0.00")

        cat = "Seasonal & New"
        if "category_name" in col_idx and col_idx["category_name"] < len(row) and row[col_idx["category_name"]]:
            cat = str(row[col_idx["category_name"]]).strip()

        unit = "1 unit"
        if "unit_of_measure" in col_idx and col_idx["unit_of_measure"] < len(row) and row[col_idx["unit_of_measure"]]:
            unit = str(row[col_idx["unit_of_measure"]]).strip()

        desc = None
        if "description" in col_idx and col_idx["description"] < len(row) and row[col_idx["description"]]:
            desc = str(row[col_idx["description"]]).strip()

        is_seasonal = False
        if "is_seasonal" in col_idx and col_idx["is_seasonal"] < len(row) and row[col_idx["is_seasonal"]] is not None:
            is_seasonal = str(row[col_idx["is_seasonal"]]).strip().lower() in {"true", "1", "yes", "y"}

        prod_type = None
        if "product_type" in col_idx and col_idx["product_type"] < len(row) and row[col_idx["product_type"]]:
            prod_type = str(row[col_idx["product_type"]]).strip()

        brand = None
        if "brand_name" in col_idx and col_idx["brand_name"] < len(row) and row[col_idx["brand_name"]]:
            brand = str(row[col_idx["brand_name"]]).strip()

        parsed.append(
            ParsedInventoryRow(
                product_name=str(name_val).strip(),
                quantity=qty,
                unit_price=price,
                unit_of_measure=unit,
                category_name=cat,
                description=desc,
                is_seasonal=is_seasonal,
                product_type=prod_type,
                brand_name=brand,
            )
        )

    return _upsert_inventory_rows(db, store_id, parsed, settings)


def process_pdf_invoice_upload(
    db: Session, store_id: int, file_bytes: bytes, settings: Settings
) -> dict:
    try:
        reader = PdfReader(BytesIO(file_bytes))
        full_text = "\n".join(page.extract_text() or "" for page in reader.pages)
    except Exception as exc:
        raise AppError("Invalid or unreadable PDF file.", code="INVALID_PDF") from exc

    parsed: list[ParsedInventoryRow] = []
    for raw_line in full_text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        lower = line.lower()
        if any(skip in lower for skip in ("invoice ref", "product name", "estimated invoice total", "supplier:", "store:")):
            continue

        # Format 1: Delimited with | or ;  (e.g. "Alphonso Mangoes | Seasonal & New | 1 kg | 20 | 220.00 | seasonal")
        if "|" in line or ";" in line:
            sep = "|" if "|" in line else ";"
            parts = [p.strip() for p in line.split(sep) if p.strip()]
            if len(parts) >= 2:
                name = parts[0]
                nums = []
                is_seasonal = any("seasonal" in p.lower() for p in parts)
                unit = "1 unit"
                cat = "Seasonal & New"
                for p in parts[1:]:
                    # Match pure numbers (e.g. "12", "240.00", "INR 240.00"), not units like "2 pcs" or "250 g"
                    num_match = re.fullmatch(r"(?:[A-Z]{3}\s*)?(\d+(?:\.\d{1,2})?)", p.strip())
                    if num_match:
                        nums.append(Decimal(num_match.group(1)))
                    elif "seasonal" not in p.lower():
                        if cat == "Seasonal & New" and len(parts) >= 4:
                            cat = p
                        else:
                            unit = p
                if nums:
                    qty = int(nums[0])
                    price = nums[1] if len(nums) > 1 else Decimal("0.00")
                    if qty > 0:
                        parsed.append(
                            ParsedInventoryRow(
                                product_name=name,
                                quantity=qty,
                                unit_price=price,
                                unit_of_measure=unit,
                                category_name=cat,
                                is_seasonal=is_seasonal,
                            )
                        )
                        continue

        # Format 2: Generic invoice line ending with "<qty> <price>" (e.g. "Organic Baby Spinach   30   65.00")
        m = re.match(
            r"^(?:\d+\.\s*)?([A-Za-z][A-Za-z0-9\s,&'\-\(\)]+?)\s+(\d+)\s+(?:[A-Z]{3}\s*)?(\d+(?:\.\d{1,2})?)\s*(?:\[(seasonal)\])?$",
            line,
            flags=re.IGNORECASE,
        )
        if m:
            name = m.group(1).strip()
            qty = int(m.group(2))
            price = Decimal(m.group(3))
            is_seasonal = bool(m.group(4)) or ("seasonal" in lower)
            if qty > 0:
                parsed.append(
                    ParsedInventoryRow(
                        product_name=name,
                        quantity=qty,
                        unit_price=price,
                        is_seasonal=is_seasonal,
                    )
                )

    if not parsed:
        raise AppError(
            "Could not extract product line items from the PDF. Ensure lines contain product name, quantity, and unit price.",
            code="PDF_PARSE_EMPTY",
        )

    return _upsert_inventory_rows(db, store_id, parsed, settings)


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _to_po_dict(po: SupplierPurchaseOrder) -> dict:
    return {
        "purchase_order_id": po.PurchaseOrderId,
        "invoice_reference": po.InvoiceReference,
        "store_id": po.StoreId,
        "supplier_name": po.SupplierName,
        "supplier_email": po.SupplierEmail,
        "status": po.Status,
        "currency_code": po.CurrencyCode,
        "total_amount": float(po.TotalAmount),
        "is_auto_generated": po.IsAutoGenerated,
        "email_sent_at_utc": _as_utc(po.EmailSentAtUtc),
        "confirmed_at_utc": _as_utc(po.ConfirmedAtUtc),
        "received_at_utc": _as_utc(po.ReceivedAtUtc),
        "payment_sent_at_utc": _as_utc(po.PaymentSentAtUtc),
        "payment_type": po.PaymentType,
        "payment_transaction_details": po.PaymentTransactionDetails,
        "created_at_utc": _as_utc(po.CreatedAtUtc),
        "items": [
            {
                "product_id": i.ProductId,
                "product_name": i.ProductNameSnapshot,
                "unit_of_measure": i.UnitOfMeasureSnapshot,
                "order_quantity": i.OrderQuantity,
                "unit_price": float(i.UnitPriceSnapshot),
                "line_total": float(i.LineTotal),
            }
            for i in po.items
        ],
    }


def get_pending_daily_reorder_queue(
    db: Session,
    store_id: int,
    settings: Settings,
) -> dict:
    """Return Daily Items currently below their per-product MinStockThreshold awaiting the 5 PM batch."""
    daily_rows = db.scalars(
        select(StoreInventory)
        .options(joinedload(StoreInventory.product).joinedload(Product.category))
        .where(
            StoreInventory.StoreId == store_id,
            StoreInventory.IsDailyItem == True,  # noqa: E712
            StoreInventory.AvailableQuantity < StoreInventory.MinStockThreshold,
        )
        .order_by(StoreInventory.AvailableQuantity.asc())
    ).all()

    open_pos = db.scalars(
        select(SupplierPurchaseOrder)
        .options(joinedload(SupplierPurchaseOrder.items))
        .where(
            SupplierPurchaseOrder.StoreId == store_id,
            SupplierPurchaseOrder.Status.in_(["email_sent", "confirmed"]),
        )
    ).unique().all()
    open_product_ids = {item.ProductId for po in open_pos for item in po.items}

    queued_items = [
        {
            "product_id": inv.ProductId,
            "product_name": inv.product.ProductName,
            "product_type": inv.product.ProductType or inv.product.ProductName,
            "brand_name": inv.product.BrandName,
            "category_name": inv.product.category.CategoryName if inv.product.category else "",
            "unit_of_measure": inv.product.UnitOfMeasure,
            "available_quantity": inv.AvailableQuantity,
            "min_stock_threshold": inv.MinStockThreshold,
            "reorder_quantity": inv.AutoReorderQuantity,
            "unit_price": float(inv.UnitPrice),
            "currency_code": settings.ORDER_CURRENCY,
        }
        for inv in daily_rows
        if inv.ProductId not in open_product_ids
    ]

    return {
        "store_id": store_id,
        "schedule_time": f"{settings.DAILY_REORDER_SCHEDULE_HOUR:02d}:{settings.DAILY_REORDER_SCHEDULE_MINUTE:02d}",
        "timezone": settings.APP_TIMEZONE,
        "schedule_enabled": settings.DAILY_REORDER_SCHEDULE_ENABLED,
        "queued_count": len(queued_items),
        "items": queued_items,
    }


def check_and_trigger_auto_reorder(
    db: Session,
    store_id: int,
    settings: Settings,
) -> dict | None:
    """Generate & email a supplier invoice PDF for all queued Daily Items below their MinStockThreshold."""
    store = db.scalar(select(Store).where(Store.StoreId == store_id, Store.IsActive == True))  # noqa: E712
    if not store or not store.SupplierEmail:
        return None

    reorder_qty = settings.INVENTORY_DEFAULT_RESTOCK_QTY

    low_daily_rows = db.scalars(
        select(StoreInventory)
        .options(joinedload(StoreInventory.product))
        .where(
            StoreInventory.StoreId == store_id,
            StoreInventory.IsDailyItem == True,  # noqa: E712
            StoreInventory.AvailableQuantity < StoreInventory.MinStockThreshold,
        )
    ).all()
    if not low_daily_rows:
        return None

    # Exclude products that already have an open PO (email_sent or confirmed)
    open_pos = db.scalars(
        select(SupplierPurchaseOrder)
        .options(joinedload(SupplierPurchaseOrder.items))
        .where(
            SupplierPurchaseOrder.StoreId == store_id,
            SupplierPurchaseOrder.Status.in_(["email_sent", "confirmed"]),
        )
    ).unique().all()
    open_product_ids = {item.ProductId for po in open_pos for item in po.items}

    to_order = [inv for inv in low_daily_rows if inv.ProductId not in open_product_ids]
    if not to_order:
        return None

    now = datetime.now(timezone.utc)
    invoice_ref = f"AUTO-SUP-{now.strftime('%Y%m%d')}-{secrets.token_hex(2).upper()}"
    email_date_str = now.strftime("%Y-%m-%d %H:%M:%S UTC")

    po_items: list[SupplierPurchaseOrderItem] = []
    total_amount = Decimal("0.00")
    pdf_req_items: list[dict] = []

    for inv in to_order:
        reorder_qty = inv.AutoReorderQuantity
        unit_price = _quantize(inv.UnitPrice)
        line_total = _quantize(unit_price * reorder_qty)
        total_amount += line_total
        po_items.append(
            SupplierPurchaseOrderItem(
                ProductId=inv.ProductId,
                ProductNameSnapshot=inv.product.ProductName,
                UnitOfMeasureSnapshot=inv.product.UnitOfMeasure,
                OrderQuantity=reorder_qty,
                UnitPriceSnapshot=unit_price,
                LineTotal=line_total,
            )
        )
        pdf_req_items.append({"product_id": inv.ProductId, "order_quantity": reorder_qty})

    pdf_bytes, _ = generate_supplier_invoice_pdf(
        db,
        store_id=store_id,
        items=pdf_req_items,
        supplier_name=store.SupplierName,
        settings=settings,
    )

    po = SupplierPurchaseOrder(
        InvoiceReference=invoice_ref,
        StoreId=store_id,
        SupplierName=store.SupplierName,
        SupplierEmail=store.SupplierEmail,
        Status="email_sent",
        CurrencyCode=settings.ORDER_CURRENCY,
        TotalAmount=_quantize(total_amount),
        IsAutoGenerated=True,
        EmailSentAtUtc=now,
        items=po_items,
    )
    db.add(po)
    db.commit()
    db.refresh(po)

    EmailService(settings).send_supplier_invoice_email(
        to_address=store.SupplierEmail,
        store_name=store.StoreName,
        invoice_ref=invoice_ref,
        email_date_str=email_date_str,
        pdf_bytes=pdf_bytes,
        filename=f"{invoice_ref}.pdf",
    )

    return _to_po_dict(po)


def toggle_daily_item(
    db: Session,
    store_id: int,
    product_id: int,
    is_daily_item: bool,
    min_stock_threshold: int | None,
    auto_reorder_quantity: int | None,
    settings: Settings,
) -> dict:
    inv = db.scalar(
        select(StoreInventory).where(
            StoreInventory.StoreId == store_id,
            StoreInventory.ProductId == product_id,
        )
    )
    if not inv:
        raise NotFoundError("Product not found in store inventory.", code="PRODUCT_NOT_FOUND")

    inv.IsDailyItem = is_daily_item
    if min_stock_threshold is not None and min_stock_threshold > 0:
        inv.MinStockThreshold = min_stock_threshold
    elif inv.MinStockThreshold <= 0:
        inv.MinStockThreshold = 1

    if not is_daily_item:
        inv.AutoReorderQuantity = 0
    else:
        inv.AutoReorderQuantity = (
            auto_reorder_quantity
            if auto_reorder_quantity is not None and auto_reorder_quantity > 0
            else (inv.AutoReorderQuantity if inv.AutoReorderQuantity > 0 else 1)
        )
    db.commit()

    is_queued = (
        inv.IsDailyItem and inv.AvailableQuantity < inv.MinStockThreshold
    )
    return {
        "store_id": store_id,
        "product_id": product_id,
        "is_daily_item": inv.IsDailyItem,
        "min_stock_threshold": inv.MinStockThreshold,
        "auto_reorder_quantity": inv.AutoReorderQuantity,
        "queued_for_5pm": is_queued,
    }


def run_scheduled_daily_reorders_for_all_stores(db: Session, settings: Settings) -> int:
    stores = db.scalars(
        select(Store).where(Store.IsActive == True, Store.SupplierEmail.is_not(None))  # noqa: E712
    ).all()
    sent_count = 0
    for s in stores:
        po = check_and_trigger_auto_reorder(db, s.StoreId, settings)
        if po is not None:
            sent_count += 1
    return sent_count


def list_supplier_purchase_orders(db: Session, store_id: int) -> list[dict]:
    pos = db.scalars(
        select(SupplierPurchaseOrder)
        .options(joinedload(SupplierPurchaseOrder.items))
        .where(
            SupplierPurchaseOrder.StoreId == store_id,
            SupplierPurchaseOrder.IsDeleted == False,  # noqa: E712
        )
        .order_by(SupplierPurchaseOrder.CreatedAtUtc.desc())
    ).unique().all()
    return [_to_po_dict(po) for po in pos]


ALLOWED_PO_PAYMENT_TYPES = {"GPay", "Cheque", "Card", "Bank Pay"}


def advance_purchase_order_stage(
    db: Session,
    store_id: int,
    purchase_order_id: int,
    stage: str,
    payment_type: str | None = None,
    payment_transaction_details: str | None = None,
) -> dict:
    po = db.scalar(
        select(SupplierPurchaseOrder)
        .options(joinedload(SupplierPurchaseOrder.items))
        .where(
            SupplierPurchaseOrder.PurchaseOrderId == purchase_order_id,
            SupplierPurchaseOrder.StoreId == store_id,
            SupplierPurchaseOrder.IsDeleted == False,  # noqa: E712
        )
    )
    if not po:
        raise NotFoundError("Supplier purchase order not found.", code="PO_NOT_FOUND")

    now = datetime.now(timezone.utc)
    if stage == "confirmed":
        if po.Status != "email_sent":
            raise AppError(f"Cannot confirm order in '{po.Status}' status.", code="INVALID_PO_STAGE")
        po.Status = "confirmed"
        po.ConfirmedAtUtc = now
    elif stage == "received":
        if po.Status not in {"email_sent", "confirmed"}:
            raise AppError(f"Cannot mark received from '{po.Status}' status.", code="INVALID_PO_STAGE")
        po.Status = "received"
        po.ReceivedAtUtc = now
        # Automatically refill store inventory when items are received
        for item in po.items:
            inv = db.scalar(
                select(StoreInventory).where(
                    StoreInventory.StoreId == store_id,
                    StoreInventory.ProductId == item.ProductId,
                )
            )
            if inv:
                inv.AvailableQuantity += item.OrderQuantity
    elif stage == "paid":
        if po.Status != "received":
            raise AppError("Items must be marked received before marking payment sent.", code="INVALID_PO_STAGE")
        if payment_type is not None:
            cleaned_type = payment_type.strip()
            if cleaned_type not in ALLOWED_PO_PAYMENT_TYPES:
                raise AppError(
                    "Invalid payment type. Allowed: GPay, Cheque, Card, Bank Pay.",
                    code="INVALID_PAYMENT_TYPE",
                )
            po.PaymentType = cleaned_type
        if payment_transaction_details is not None:
            cleaned_details = payment_transaction_details.strip()
            po.PaymentTransactionDetails = cleaned_details or None
        po.Status = "paid"
        po.PaymentSentAtUtc = now
    else:
        raise AppError("Invalid stage. Allowed: confirmed, received, paid.", code="INVALID_PO_STAGE")

    db.commit()
    db.refresh(po)
    return _to_po_dict(po)


def delete_supplier_purchase_order(
    db: Session,
    store_id: int,
    purchase_order_id: int,
    mode: str = "soft",
) -> dict:
    po = db.scalar(
        select(SupplierPurchaseOrder).where(
            SupplierPurchaseOrder.PurchaseOrderId == purchase_order_id,
            SupplierPurchaseOrder.StoreId == store_id,
            SupplierPurchaseOrder.IsDeleted == False,  # noqa: E712
        )
    )
    if not po:
        raise NotFoundError("Supplier purchase order not found.", code="PO_NOT_FOUND")
    if po.Status != "paid":
        raise AppError(
            "Only purchase orders with confirmed payment ('paid') can be deleted.",
            code="INVALID_PO_STAGE",
        )
    if mode == "soft":
        po.IsDeleted = True
        po.DeletedAtUtc = datetime.now(timezone.utc)
    elif mode == "hard":
        db.delete(po)
    else:
        raise AppError("Invalid delete mode. Allowed: soft, hard.", code="INVALID_DELETE_MODE")

    db.commit()
    return {"deleted": True, "mode": mode, "purchase_order_id": purchase_order_id}
