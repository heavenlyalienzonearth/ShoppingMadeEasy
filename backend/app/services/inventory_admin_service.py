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
    InventoryBatch,
    Product,
    ProductCategory,
    Store,
    StoreInventory,
    Supplier,
    SupplierProductRate,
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
    action: str = "upsert"
    hsn_code: str = "21069099"
    gst_rate_pct: Decimal = Decimal("5.00")
    buying_price: Decimal | None = None
    is_discontinuing: bool = False
    discount_pct: Decimal = Decimal("0.00")
    batch_number: str | None = None
    expiry_date: datetime | None = None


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
    pdf.cell(0, 10, f"{settings.APP_NAME} - Supplier Restock Tax Invoice (GST)", ln=True)
    pdf.set_font("Helvetica", "", 10)
    pdf.cell(0, 6, f"Invoice Ref: {invoice_ref}   |   Date (UTC): {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M')}", ln=True)
    pdf.cell(0, 6, f"Store: {store.StoreName} ({store.Area}, {store.City})", ln=True)
    pdf.set_font("Helvetica", "B", 10)
    pdf.cell(0, 6, f"Store GSTIN: {store.Gstin or '29AABCG1234F1Z5'}", ln=True)
    pdf.set_font("Helvetica", "", 10)
    pdf.cell(0, 6, f"Supplier: {supplier_name}", ln=True)
    pdf.ln(5)

    # Table header (190mm total)
    pdf.set_font("Helvetica", "B", 8)
    pdf.set_fill_color(230, 244, 237)
    pdf.cell(54, 8, "Product / Brand", border=1, fill=True)
    pdf.cell(18, 8, "HSN", border=1, align="C", fill=True)
    pdf.cell(18, 8, "Unit", border=1, fill=True)
    pdf.cell(14, 8, "Qty", border=1, align="R", fill=True)
    pdf.cell(22, 8, "Rate", border=1, align="R", fill=True)
    pdf.cell(20, 8, "CGST", border=1, align="R", fill=True)
    pdf.cell(20, 8, "SGST", border=1, align="R", fill=True)
    pdf.cell(24, 8, "Line Total", border=1, align="R", fill=True, ln=True)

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

    taxable_subtotal = Decimal("0.00")
    cgst_total = Decimal("0.00")
    sgst_total = Decimal("0.00")
    for p_type, entries in grouped_rows.items():
        pdf.set_font("Helvetica", "B", 8)
        pdf.set_fill_color(241, 245, 249)
        pdf.cell(190, 7, f"  {p_type} ({len(entries)} {'variant' if len(entries) == 1 else 'variants'})", border=1, fill=True, ln=True)

        pdf.set_font("Helvetica", "", 8)
        for inv, qty in entries:
            unit_price = _quantize(inv.UnitPrice)
            taxable_val = _quantize(unit_price * qty)
            gst_pct = inv.product.GstRatePct if inv.product.GstRatePct is not None else Decimal("5.00")
            line_tax = _quantize(taxable_val * (gst_pct / Decimal("100")))
            line_cgst = _quantize(line_tax / Decimal("2"))
            line_sgst = _quantize(line_tax - line_cgst)
            line_total = _quantize(taxable_val + line_cgst + line_sgst)

            taxable_subtotal += taxable_val
            cgst_total += line_cgst
            sgst_total += line_sgst

            brand = inv.product.BrandName or "Standard"
            name = f"{brand} - {inv.product.ProductName}".replace("\u2014", "-").encode("latin-1", "replace").decode("latin-1")[:28]
            hsn = (inv.product.HsnCode or "21069099")[:10]
            unit = inv.product.UnitOfMeasure[:10]
            pdf.cell(54, 7, name, border=1)
            pdf.cell(18, 7, hsn, border=1, align="C")
            pdf.cell(18, 7, unit, border=1)
            pdf.cell(14, 7, str(qty), border=1, align="R")
            pdf.cell(22, 7, f"{unit_price:.2f}", border=1, align="R")
            pdf.cell(20, 7, f"{line_cgst:.2f}", border=1, align="R")
            pdf.cell(20, 7, f"{line_sgst:.2f}", border=1, align="R")
            pdf.cell(24, 7, f"{settings.ORDER_CURRENCY} {line_total:.2f}", border=1, align="R", ln=True)

    grand_total = _quantize(taxable_subtotal + cgst_total + sgst_total)
    pdf.ln(3)
    pdf.set_font("Helvetica", "", 10)
    pdf.cell(0, 6, f"Taxable Subtotal: {settings.ORDER_CURRENCY} {taxable_subtotal:.2f}", align="R", ln=True)
    pdf.cell(0, 6, f"CGST Total: {settings.ORDER_CURRENCY} {cgst_total:.2f}   |   SGST Total: {settings.ORDER_CURRENCY} {sgst_total:.2f}", align="R", ln=True)
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 8, f"Estimated Invoice Total (incl. GST): {settings.ORDER_CURRENCY} {grand_total:.2f}", align="R", ln=True)

    return bytes(pdf.output()), f"{invoice_ref}.pdf"


def generate_excel_template() -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "InventoryUpload"
    ws.append([
        "action",
        "product_name",
        "product_type",
        "brand_name",
        "category_name",
        "unit_of_measure",
        "hsn_code",
        "gst_rate_pct",
        "quantity",
        "unit_price",
        "buying_price",
        "is_seasonal",
        "is_discontinuing",
        "discount_pct",
        "batch_number",
        "expiry_date",
        "description",
    ])
    ws.append([
        "add", "Malai Paneer", "Paneer", "Heritage", "Dairy & Eggs", "400 gms",
        "04061000", 5.00, 18, 210.00, 165.00, "false", "false", 0, "BATCH-PNR-501", "2026-12-20",
        "Add new product with quantity, buying price, selling price & batch",
    ])
    ws.append([
        "add", "Dragon Fruit", "Dragon Fruit", "ExoticFarms", "Seasonal & New", "500 g",
        "08109090", 0.00, 20, 195.00, 145.00, "true", "false", 0, "BATCH-DF-102", "2026-12-18",
        "Add new seasonal product with quantity",
    ])
    ws.append([
        "update", "A2 Farm Fresh Milk", "Milk", "Nandini", "Dairy & Eggs", "500 ml",
        "04012000", 0.00, 25, 26.00, 21.00, "false", "false", 0, "BATCH-MLK-889", "2026-12-14",
        "Update existing product with new price (less or more) & add quantity",
    ])
    ws.append([
        "discontinue", "Classic Salted Chips", "Chips", "Lays", "Snacks & Pantry", "100 g",
        "20052000", 12.00, 0, 20.00, 14.00, "false", "true", 60, "", "",
        "Manufacturer stopped manufacturing — mark for max 60% discount to clear shelf",
    ])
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
    discontinued_count = 0
    processed_items: list[dict] = []

    primary_supplier = db.scalar(
        select(Supplier).where(Supplier.StoreId == store_id, Supplier.IsActive == True).order_by(Supplier.SupplierId.asc())  # noqa: E712
    )

    try:
        for row in rows:
            clean_name = row.product_name.strip()
            is_discontinue_row = row.action == "discontinue" or row.is_discontinuing
            if not clean_name or (row.quantity <= 0 and not is_discontinue_row):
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
                if row.hsn_code:
                    product.HsnCode = row.hsn_code[:16]
                if row.gst_rate_pct is not None:
                    product.GstRatePct = row.gst_rate_pct
                inv = db.scalar(
                    select(StoreInventory).where(
                        StoreInventory.StoreId == store_id,
                        StoreInventory.ProductId == product.ProductId,
                    )
                )
                if inv:
                    if row.quantity > 0:
                        inv.AvailableQuantity += row.quantity
                    if row.unit_price > Decimal("0.00"):
                        inv.UnitPrice = _quantize(row.unit_price)
                else:
                    price = _quantize(row.unit_price) if row.unit_price > Decimal("0.00") else Decimal("50.00")
                    inv = StoreInventory(
                        StoreId=store_id,
                        ProductId=product.ProductId,
                        AvailableQuantity=max(0, row.quantity),
                        UnitPrice=price,
                    )
                    db.add(inv)
                if is_discontinue_row:
                    inv.IsDiscontinuing = True
                    inv.DiscontinueDiscountPct = min(Decimal("95.00"), max(Decimal("0.00"), row.discount_pct or Decimal("50.00")))
                    if not inv.DiscontinuedAtUtc:
                        inv.DiscontinuedAtUtc = datetime.now(timezone.utc)
                    discontinued_count += 1
                    action = "discontinued"
                else:
                    refilled_count += 1
                    action = "refilled"
            else:
                if is_discontinue_row and row.quantity <= 0:
                    continue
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
                    HsnCode=(row.hsn_code or "21069099")[:16],
                    GstRatePct=row.gst_rate_pct if row.gst_rate_pct is not None else Decimal("5.00"),
                    IsSeasonal=row.is_seasonal,
                    IsActive=True,
                )
                db.add(product)
                db.flush()

                price = _quantize(row.unit_price) if row.unit_price > Decimal("0.00") else Decimal("50.00")
                inv = StoreInventory(
                    StoreId=store_id,
                    ProductId=product.ProductId,
                    AvailableQuantity=max(0, row.quantity),
                    UnitPrice=price,
                    IsDiscontinuing=is_discontinue_row,
                    DiscontinueDiscountPct=(
                        min(Decimal("95.00"), max(Decimal("0.00"), row.discount_pct or Decimal("50.00")))
                        if is_discontinue_row
                        else Decimal("0.00")
                    ),
                    DiscontinuedAtUtc=datetime.now(timezone.utc) if is_discontinue_row else None,
                )
                db.add(inv)
                created_count += 1
                action = "discontinued" if is_discontinue_row else "created"

            # Upsert supplier buying price if provided
            if primary_supplier and row.buying_price is not None and row.buying_price > Decimal("0.00"):
                rate = db.scalar(
                    select(SupplierProductRate).where(
                        SupplierProductRate.SupplierId == primary_supplier.SupplierId,
                        SupplierProductRate.ProductId == product.ProductId,
                    )
                )
                if rate:
                    rate.PreviousUnitPrice = rate.SupplierUnitPrice
                    rate.SupplierUnitPrice = _quantize(row.buying_price)
                    rate.IsAvailable = not is_discontinue_row
                else:
                    db.add(
                        SupplierProductRate(
                            SupplierId=primary_supplier.SupplierId,
                            ProductId=product.ProductId,
                            SupplierUnitPrice=_quantize(row.buying_price),
                            IsAvailable=not is_discontinue_row,
                        )
                    )

            # Create batch if batch_number and expiry_date provided
            if row.batch_number and row.expiry_date and row.quantity > 0:
                db.add(
                    InventoryBatch(
                        StoreId=store_id,
                        ProductId=product.ProductId,
                        BatchNumber=row.batch_number[:64],
                        Quantity=row.quantity,
                        RemainingQuantity=row.quantity,
                        ExpiryDateUtc=row.expiry_date,
                        Status="active",
                        DiscountPct=row.discount_pct or Decimal("0.00"),
                    )
                )

            processed_items.append(
                {
                    "product_name": product.ProductName,
                    "quantity_added": row.quantity,
                    "unit_price": float(inv.UnitPrice),
                    "is_seasonal": product.IsSeasonal,
                    "is_discontinuing": inv.IsDiscontinuing,
                    "discount_pct": float(inv.DiscontinueDiscountPct),
                    "action": action,
                }
            )

        if not processed_items:
            raise AppError("No valid product rows found in the uploaded file.", code="EMPTY_UPLOAD")

        db.commit()
    except Exception:
        db.rollback()
        raise

    return {
        "refilled_count": refilled_count,
        "created_count": created_count,
        "discontinued_count": discontinued_count,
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
        if name_val is None:
            continue
        action_val = "upsert"
        if "action" in col_idx and col_idx["action"] < len(row) and row[col_idx["action"]]:
            action_val = str(row[col_idx["action"]]).strip().lower()
        is_disc = action_val == "discontinue"
        if "is_discontinuing" in col_idx and col_idx["is_discontinuing"] < len(row) and row[col_idx["is_discontinuing"]] is not None:
            is_disc = is_disc or (str(row[col_idx["is_discontinuing"]]).strip().lower() in {"true", "1", "yes", "y"})

        if qty_val is None:
            qty = 0 if is_disc else -1
        else:
            try:
                qty = int(float(qty_val))
            except (ValueError, TypeError):
                qty = 0 if is_disc else -1
        if qty < 0 or (qty == 0 and not is_disc):
            continue

        price = Decimal("0.00")
        if "unit_price" in col_idx and col_idx["unit_price"] < len(row) and row[col_idx["unit_price"]] is not None:
            try:
                price = Decimal(str(row[col_idx["unit_price"]]))
            except InvalidOperation:
                price = Decimal("0.00")

        buying_price: Decimal | None = None
        if "buying_price" in col_idx and col_idx["buying_price"] < len(row) and row[col_idx["buying_price"]] is not None:
            try:
                buying_price = Decimal(str(row[col_idx["buying_price"]]))
            except InvalidOperation:
                buying_price = None

        hsn_code = "21069099"
        if "hsn_code" in col_idx and col_idx["hsn_code"] < len(row) and row[col_idx["hsn_code"]]:
            hsn_code = str(row[col_idx["hsn_code"]]).strip()

        gst_rate = Decimal("5.00")
        if "gst_rate_pct" in col_idx and col_idx["gst_rate_pct"] < len(row) and row[col_idx["gst_rate_pct"]] is not None:
            try:
                gst_rate = Decimal(str(row[col_idx["gst_rate_pct"]]))
            except InvalidOperation:
                gst_rate = Decimal("5.00")

        disc_pct = Decimal("0.00")
        if "discount_pct" in col_idx and col_idx["discount_pct"] < len(row) and row[col_idx["discount_pct"]] is not None:
            try:
                disc_pct = Decimal(str(row[col_idx["discount_pct"]]))
            except InvalidOperation:
                disc_pct = Decimal("0.00")

        batch_num = None
        if "batch_number" in col_idx and col_idx["batch_number"] < len(row) and row[col_idx["batch_number"]]:
            batch_num = str(row[col_idx["batch_number"]]).strip()

        exp_dt: datetime | None = None
        if "expiry_date" in col_idx and col_idx["expiry_date"] < len(row) and row[col_idx["expiry_date"]]:
            raw_exp = row[col_idx["expiry_date"]]
            if isinstance(raw_exp, datetime):
                exp_dt = raw_exp if raw_exp.tzinfo else raw_exp.replace(tzinfo=timezone.utc)
            else:
                try:
                    parsed_exp = datetime.fromisoformat(str(raw_exp).strip())
                    exp_dt = parsed_exp if parsed_exp.tzinfo else parsed_exp.replace(tzinfo=timezone.utc)
                except ValueError:
                    exp_dt = None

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
                action=action_val,
                hsn_code=hsn_code,
                gst_rate_pct=gst_rate,
                buying_price=buying_price,
                is_discontinuing=is_disc,
                discount_pct=disc_pct,
                batch_number=batch_num,
                expiry_date=exp_dt,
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
        "store_gstin": po.StoreGstinSnapshot,
        "cgst_total": float(po.CgstTotal),
        "sgst_total": float(po.SgstTotal),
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
                "hsn_code": i.HsnCodeSnapshot,
                "gst_rate_pct": float(i.GstRatePctSnapshot),
                "cgst_amount": float(i.CgstAmount),
                "sgst_amount": float(i.SgstAmount),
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

    cgst_total = Decimal("0.00")
    sgst_total = Decimal("0.00")
    for inv in to_order:
        reorder_qty = inv.AutoReorderQuantity
        unit_price = _quantize(inv.UnitPrice)
        taxable_val = _quantize(unit_price * reorder_qty)
        gst_pct = inv.product.GstRatePct if inv.product.GstRatePct is not None else Decimal("5.00")
        line_tax = _quantize(taxable_val * (gst_pct / Decimal("100")))
        line_cgst = _quantize(line_tax / Decimal("2"))
        line_sgst = _quantize(line_tax - line_cgst)
        line_total = _quantize(taxable_val + line_cgst + line_sgst)
        total_amount += line_total
        cgst_total += line_cgst
        sgst_total += line_sgst
        po_items.append(
            SupplierPurchaseOrderItem(
                ProductId=inv.ProductId,
                ProductNameSnapshot=inv.product.ProductName,
                UnitOfMeasureSnapshot=inv.product.UnitOfMeasure,
                OrderQuantity=reorder_qty,
                UnitPriceSnapshot=unit_price,
                HsnCodeSnapshot=inv.product.HsnCode or "21069099",
                GstRatePctSnapshot=gst_pct,
                CgstAmount=line_cgst,
                SgstAmount=line_sgst,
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
        StoreGstinSnapshot=store.Gstin,
        CgstTotal=_quantize(cgst_total),
        SgstTotal=_quantize(sgst_total),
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


def get_item_sales_report(
    db: Session,
    store_id: int,
    settings: Settings,
    period: str = "all",
) -> dict:
    """Aggregate item-wise product sales sorted highest to lowest by revenue."""
    from datetime import timedelta
    from zoneinfo import ZoneInfo
    from app.models import Order, OrderItem

    store = db.scalar(select(Store).where(Store.StoreId == store_id, Store.IsActive == True))  # noqa: E712
    if not store:
        raise NotFoundError("Store not found.", code="STORE_NOT_FOUND")

    tz = ZoneInfo(settings.APP_TIMEZONE)
    now_local = datetime.now(tz)
    start_utc: datetime | None = None
    period_label = "All Time"

    if period == "today":
        start_local = now_local.replace(hour=0, minute=0, second=0, microsecond=0)
        start_utc = start_local.astimezone(timezone.utc)
        period_label = f"Today ({now_local.strftime('%Y-%m-%d')})"
    elif period == "7d":
        start_utc = (now_local - timedelta(days=7)).astimezone(timezone.utc)
        period_label = "Last 7 Days"
    elif period == "30d":
        start_utc = (now_local - timedelta(days=30)).astimezone(timezone.utc)
        period_label = "Last 30 Days"

    stmt = (
        select(OrderItem, Order)
        .join(Order, OrderItem.OrderId == Order.OrderId)
        .options(joinedload(OrderItem.product))
        .where(
            Order.StoreId == store_id,
            Order.DeletedAtUtc.is_(None),
            Order.Status.not_in(["draft", "cancelled"]),
        )
    )
    if start_utc is not None:
        stmt = stmt.where(Order.CreatedAtUtc >= start_utc)

    rows = db.execute(stmt).all()

    agg: dict[tuple[int, str, str], dict] = {}
    for oi, ord_obj in rows:
        key = (oi.ProductId, oi.ProductNameSnapshot, oi.UnitOfMeasureSnapshot)
        entry = agg.get(key)
        if not entry:
            prod = oi.product
            entry = {
                "product_id": oi.ProductId,
                "product_name": oi.ProductNameSnapshot,
                "product_type": (prod.ProductType or prod.ProductName) if prod else oi.ProductNameSnapshot,
                "brand_name": prod.BrandName if prod else "",
                "unit_of_measure": oi.UnitOfMeasureSnapshot,
                "total_quantity_sold": 0,
                "total_revenue": Decimal("0.00"),
                "order_ids": set(),
            }
            agg[key] = entry
        entry["total_quantity_sold"] += int(oi.Quantity)
        entry["total_revenue"] += Decimal(str(oi.LineTotal))
        entry["order_ids"].add(ord_obj.OrderId)

    sorted_items = sorted(
        agg.values(),
        key=lambda x: (x["total_revenue"], x["total_quantity_sold"]),
        reverse=True,
    )

    grand_revenue = sum((i["total_revenue"] for i in sorted_items), Decimal("0.00"))
    grand_qty = sum(i["total_quantity_sold"] for i in sorted_items)
    total_count = len(sorted_items)

    formatted_items: list[dict] = []
    for idx, item in enumerate(sorted_items, start=1):
        rev = float(_quantize(item["total_revenue"]))
        share = round((float(item["total_revenue"]) / float(grand_revenue)) * 100, 1) if grand_revenue > 0 else 0.0
        if idx <= 3:
            tier = "top"
            tier_label = "Top Seller"
            hex_color = "#16A34A"
        elif idx <= max(4, int(total_count * 0.6)):
            tier = "mid"
            tier_label = "Steady Mover"
            hex_color = "#2563EB"
        else:
            tier = "low"
            tier_label = "Low Mover"
            hex_color = "#D97706"

        formatted_items.append(
            {
                "rank": idx,
                "product_id": item["product_id"],
                "product_name": item["product_name"],
                "product_type": item["product_type"],
                "brand_name": item["brand_name"],
                "unit_of_measure": item["unit_of_measure"],
                "total_quantity_sold": item["total_quantity_sold"],
                "order_count": len(item["order_ids"]),
                "total_revenue": rev,
                "revenue_share_pct": share,
                "color_tier": tier,
                "tier_label": tier_label,
                "hex_color": hex_color,
            }
        )

    return {
        "store_id": store_id,
        "store_name": store.StoreName,
        "period": period,
        "period_label": period_label,
        "currency_code": settings.ORDER_CURRENCY,
        "generated_at_local": now_local.strftime("%Y-%m-%d %H:%M"),
        "total_distinct_items": total_count,
        "total_units_sold": grand_qty,
        "total_revenue": float(_quantize(grand_revenue)),
        "items": formatted_items,
    }


def generate_item_sales_pdf(
    db: Session,
    store_id: int,
    settings: Settings,
    period: str = "all",
) -> tuple[bytes, str]:
    report = get_item_sales_report(db, store_id, settings, period=period)
    pdf = FPDF()
    pdf.add_page()
    pdf.set_auto_page_break(auto=True, margin=15)

    # Executive Color Banner
    pdf.set_fill_color(20, 83, 45)  # #14532D
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "B", 15)
    pdf.cell(0, 12, f"  {settings.APP_NAME} - Item-Wise Product Sales Report (Highest to Lowest)", fill=True, new_x="LMARGIN", new_y="NEXT")

    pdf.set_text_color(30, 41, 59)
    pdf.set_font("Helvetica", "", 10)
    pdf.ln(2)
    pdf.cell(0, 6, f"Store: {report['store_name']}   |   Period: {report['period_label']}   |   Generated: {report['generated_at_local']}", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(3)

    # KPI Summary Strip
    pdf.set_fill_color(236, 253, 245)
    pdf.set_font("Helvetica", "B", 10)
    pdf.cell(63, 9, f"Total Revenue: {report['currency_code']} {report['total_revenue']:,.2f}", border=1, fill=True, align="C")
    pdf.cell(63, 9, f"Total Units Sold: {report['total_units_sold']}", border=1, fill=True, align="C")
    pdf.cell(64, 9, f"Products Sold: {report['total_distinct_items']}", border=1, fill=True, align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(4)

    # Table Header
    pdf.set_fill_color(22, 101, 52)  # #166534
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "B", 9)
    pdf.cell(14, 8, "Rank", border=1, fill=True, align="C")
    pdf.cell(66, 8, "Product & Brand", border=1, fill=True)
    pdf.cell(22, 8, "Unit", border=1, fill=True)
    pdf.cell(18, 8, "Qty Sold", border=1, fill=True, align="R")
    pdf.cell(16, 8, "Orders", border=1, fill=True, align="R")
    pdf.cell(30, 8, "Revenue", border=1, fill=True, align="R")
    pdf.cell(24, 8, "Tier", border=1, fill=True, align="C", new_x="LMARGIN", new_y="NEXT")

    tier_fills = {
        "top": (220, 252, 231),   # Emerald tint
        "mid": (219, 234, 254),   # Blue tint
        "low": (254, 243, 199),   # Amber tint
    }
    tier_text = {
        "top": (21, 128, 61),
        "mid": (29, 78, 216),
        "low": (180, 83, 9),
    }

    if not report["items"]:
        pdf.set_text_color(100, 116, 139)
        pdf.set_font("Helvetica", "I", 10)
        pdf.cell(190, 10, "No sales recorded for the selected period.", border=1, align="C", new_x="LMARGIN", new_y="NEXT")
    else:
        for it in report["items"]:
            r, g, b = tier_fills.get(it["color_tier"], (248, 250, 252))
            tr, tg, tb = tier_text.get(it["color_tier"], (30, 41, 59))
            pdf.set_fill_color(r, g, b)
            pdf.set_text_color(tr, tg, tb)
            pdf.set_font("Helvetica", "B", 9)
            pdf.cell(14, 7, f"#{it['rank']}", border=1, fill=True, align="C")

            pdf.set_text_color(15, 23, 42)
            pdf.set_font("Helvetica", "", 9)
            safe_name = it["product_name"].replace("\u2014", "-").encode("latin-1", "replace").decode("latin-1")[:34]
            safe_unit = it["unit_of_measure"].encode("latin-1", "replace").decode("latin-1")[:11]
            pdf.cell(66, 7, safe_name, border=1, fill=True)
            pdf.cell(22, 7, safe_unit, border=1, fill=True)
            pdf.cell(18, 7, str(it["total_quantity_sold"]), border=1, fill=True, align="R")
            pdf.cell(16, 7, str(it["order_count"]), border=1, fill=True, align="R")
            pdf.set_font("Helvetica", "B", 9)
            pdf.cell(30, 7, f"{report['currency_code']} {it['total_revenue']:,.2f}", border=1, fill=True, align="R")
            pdf.set_text_color(tr, tg, tb)
            pdf.cell(24, 7, f"{it['revenue_share_pct']}%", border=1, fill=True, align="C", new_x="LMARGIN", new_y="NEXT")

    filename = f"item_sales_report_{period}_{datetime.now(timezone.utc).strftime('%Y%m%d')}.pdf"
    return bytes(pdf.output()), filename


def generate_item_sales_excel(
    db: Session,
    store_id: int,
    settings: Settings,
    period: str = "all",
) -> tuple[bytes, str]:
    from openpyxl.styles import Alignment, Font, PatternFill

    report = get_item_sales_report(db, store_id, settings, period=period)
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Item Sales Report"

    # Title Banner
    ws.merge_cells("A1:H1")
    ws["A1"] = f"{settings.APP_NAME} - Item-Wise Product Sales Report (Highest to Lowest)"
    ws["A1"].font = Font(name="Calibri", size=14, bold=True, color="FFFFFF")
    ws["A1"].fill = PatternFill(start_color="14532D", end_color="14532D", fill_type="solid")
    ws["A1"].alignment = Alignment(horizontal="left", vertical="center")
    ws.row_dimensions[1].height = 28

    ws.merge_cells("A2:H2")
    ws["A2"] = f"Store: {report['store_name']}  |  Period: {report['period_label']}  |  Generated: {report['generated_at_local']}"
    ws["A2"].font = Font(name="Calibri", size=10, italic=True, color="334155")
    ws["A2"].fill = PatternFill(start_color="F1F5F9", end_color="F1F5F9", fill_type="solid")

    headers = ["Rank", "Product & Brand", "Product Type", "Unit", "Qty Sold", "Orders", f"Revenue ({report['currency_code']})", "Share % / Tier"]
    ws.append(headers)
    header_fill = PatternFill(start_color="166534", end_color="166534", fill_type="solid")
    header_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
    for col_idx in range(1, 9):
        c = ws.cell(row=3, column=col_idx)
        c.fill = header_fill
        c.font = header_font
        c.alignment = Alignment(horizontal="center" if col_idx in {1, 5, 6, 8} else "left", vertical="center")

    tier_fills = {
        "top": PatternFill(start_color="DCFCE7", end_color="DCFCE7", fill_type="solid"),
        "mid": PatternFill(start_color="DBEAFE", end_color="DBEAFE", fill_type="solid"),
        "low": PatternFill(start_color="FEF3C7", end_color="FEF3C7", fill_type="solid"),
    }
    tier_fonts = {
        "top": Font(name="Calibri", size=10, bold=True, color="15803D"),
        "mid": Font(name="Calibri", size=10, bold=True, color="1D4ED8"),
        "low": Font(name="Calibri", size=10, bold=True, color="B45309"),
    }

    for it in report["items"]:
        row_idx = ws.max_row + 1
        ws.append([
            it["rank"],
            it["product_name"],
            it["product_type"],
            it["unit_of_measure"],
            it["total_quantity_sold"],
            it["order_count"],
            it["total_revenue"],
            f"{it['revenue_share_pct']}% ({it['tier_label']})",
        ])
        fill = tier_fills.get(it["color_tier"])
        for col_idx in range(1, 9):
            cell = ws.cell(row=row_idx, column=col_idx)
            if fill:
                cell.fill = fill
            if col_idx in {1, 8}:
                cell.font = tier_fonts.get(it["color_tier"], Font(bold=True))
                cell.alignment = Alignment(horizontal="center")
            elif col_idx == 7:
                cell.number_format = "#,##0.00"
                cell.font = Font(bold=True)

    # Totals Row
    total_row = ws.max_row + 1
    ws.append(["", "TOTAL", "", "", report["total_units_sold"], "", report["total_revenue"], "100.0%"])
    tot_fill = PatternFill(start_color="E2E8F0", end_color="E2E8F0", fill_type="solid")
    for col_idx in range(1, 9):
        c = ws.cell(row=total_row, column=col_idx)
        c.fill = tot_fill
        c.font = Font(name="Calibri", size=10, bold=True, color="0F172A")
        if col_idx == 7:
            c.number_format = "#,##0.00"

    widths = [8, 34, 18, 12, 12, 10, 18, 22]
    for idx, w in enumerate(widths, start=1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(idx)].width = w

    buf = BytesIO()
    wb.save(buf)
    filename = f"item_sales_report_{period}_{datetime.now(timezone.utc).strftime('%Y%m%d')}.xlsx"
    return buf.getvalue(), filename


def export_purchase_order_excel(
    db: Session, store_id: int, purchase_order_id: int
) -> tuple[bytes, str]:
    po = db.scalar(
        select(SupplierPurchaseOrder)
        .options(
            joinedload(SupplierPurchaseOrder.items)
            .joinedload(SupplierPurchaseOrderItem.product)
            .joinedload(Product.category)
        )
        .where(
            SupplierPurchaseOrder.PurchaseOrderId == purchase_order_id,
            SupplierPurchaseOrder.StoreId == store_id,
            SupplierPurchaseOrder.IsDeleted == False,  # noqa: E712
        )
    )
    if not po:
        raise NotFoundError("Purchase Order not found for your store.", code="PO_NOT_FOUND")
    if po.Status != "paid":
        raise AppError(
            "Refill Excel export is available once the Purchase Order is completed (paid).",
            code="PO_NOT_COMPLETED",
        )

    prod_ids = [it.ProductId for it in po.items]
    inv_map: dict[int, StoreInventory] = {}
    if prod_ids:
        invs = db.scalars(
            select(StoreInventory).where(
                StoreInventory.StoreId == store_id,
                StoreInventory.ProductId.in_(prod_ids),
            )
        ).all()
        inv_map = {inv.ProductId: inv for inv in invs}

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "InventoryUpload"
    ws.append([
        "action",
        "product_name",
        "product_type",
        "brand_name",
        "category_name",
        "unit_of_measure",
        "hsn_code",
        "gst_rate_pct",
        "quantity",
        "unit_price",
        "buying_price",
        "is_seasonal",
        "is_discontinuing",
        "discount_pct",
        "batch_number",
        "expiry_date",
        "description",
    ])
    for it in po.items:
        prod = it.product
        inv = inv_map.get(it.ProductId)
        selling_price = float(inv.UnitPrice) if inv else float(it.UnitPriceSnapshot)
        ws.append([
            "update",
            prod.ProductName if prod else it.ProductNameSnapshot,
            (prod.ProductType or prod.ProductName) if prod else it.ProductNameSnapshot,
            prod.BrandName if prod else "Standard",
            prod.category.CategoryName if (prod and prod.category) else "Pantry",
            it.UnitOfMeasureSnapshot,
            it.HsnCodeSnapshot,
            float(it.GstRatePctSnapshot),
            it.OrderQuantity,
            selling_price,
            float(it.UnitPriceSnapshot),
            "true" if (prod and prod.IsSeasonal) else "false",
            "false",
            0,
            "",
            "",
            f"Refill from completed PO {po.InvoiceReference}",
        ])

    buf = BytesIO()
    wb.save(buf)
    filename = f"{po.InvoiceReference}_refill.xlsx"
    return buf.getvalue(), filename
