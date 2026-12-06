from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from difflib import SequenceMatcher
import json
import re
import secrets

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.core.exceptions import AppError, NotFoundError
from app.models import Order, OrderItem, Product, Store, StoreInventory, User, WhatsAppOrderRequest
from app.services.whatsapp_service import WhatsAppService

FILLER_PREFIX_RE = re.compile(
    r"^(?:please\s+)?(?:send\s+me|send|give\s+me|i\s+need|need|order|want|get\s+me)\s+",
    re.IGNORECASE,
)
QTY_UNIT_RE = re.compile(
    r"(?:[-–:]\s*)?(-?\d+(?:\.\d+)?)\s*(kg|kgs|gm|gms|g|l|ltr|ml|pcs|pc|pack|packs|unit|units)?\s*$",
    re.IGNORECASE,
)
ADDRESS_LINE_RE = re.compile(r"^(?:address|addr|deliver\s*to|delivery\s*address)\s*[:\-]\s*(.+)$", re.IGNORECASE)


def _quantize(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _normalize_phone(phone: str) -> str:
    return re.sub(r"[^\d+]", "", phone or "")


def _normalize_unit(unit: str | None) -> str:
    if not unit:
        return ""
    u = unit.strip().lower()
    if u in {"gm", "gms"}:
        return "g"
    if u in {"kgs"}:
        return "kg"
    if u in {"ltr"}:
        return "l"
    if u in {"pc", "packs", "pack", "units", "unit"}:
        return u.rstrip("s")
    return u


def _match_inventory_item(
    item_name: str,
    requested_unit: str,
    inv_rows: list[StoreInventory],
) -> StoreInventory | None:
    query = item_name.strip().lower()
    if not query or not inv_rows:
        return None

    req_norm_unit = _normalize_unit(requested_unit)
    best_score = 0.0
    best_inv: StoreInventory | None = None

    for inv in inv_rows:
        prod = inv.product
        candidates = [
            (prod.ProductName or "").lower(),
            (prod.ProductType or "").lower(),
            f"{prod.BrandName or ''} {prod.ProductName or ''}".strip().lower(),
        ]
        max_sim = 0.0
        for cand in candidates:
            if not cand:
                continue
            if query == cand:
                sim = 1.0
            elif query in cand or cand in query:
                sim = 0.88
            else:
                sim = SequenceMatcher(None, query, cand).ratio()
            if sim > max_sim:
                max_sim = sim

        if max_sim < 0.62:
            continue

        # Boost score if unit matches and if item is currently in stock
        inv_norm_unit = _normalize_unit(re.sub(r"[\d.\s]+", "", prod.UnitOfMeasure or ""))
        score = max_sim
        if req_norm_unit and inv_norm_unit == req_norm_unit:
            score += 0.12
        if inv.AvailableQuantity > 0:
            score += 0.05

        if score > best_score:
            best_score = score
            best_inv = inv

    return best_inv


def parse_whatsapp_order_text(
    raw_text: str,
    inv_rows: list[StoreInventory],
) -> tuple[str | None, list[dict], bool, int]:
    """Parse free-text WhatsApp lines into structured items, preserving unavailable/unmatched lines."""
    extracted_address: str | None = None
    parsed_items: list[dict] = []
    unavailable_count = 0

    for raw_line in (raw_text or "").splitlines():
        line = raw_line.strip()
        if not line:
            continue

        addr_match = ADDRESS_LINE_RE.match(line)
        if addr_match:
            extracted_address = addr_match.group(1).strip()
            continue

        cleaned = FILLER_PREFIX_RE.sub("", line).strip()
        qty = 1
        unit = ""
        item_name = cleaned

        m = QTY_UNIT_RE.search(cleaned)
        if m:
            raw_qty = abs(float(m.group(1)))
            qty = max(1, int(round(raw_qty)))
            unit = (m.group(2) or "").strip()
            item_name = cleaned[: m.start()].strip(" -–:,")

        if not item_name:
            item_name = cleaned

        matched = _match_inventory_item(item_name, unit, inv_rows)
        if matched:
            is_avail = matched.AvailableQuantity >= qty and matched.AvailableQuantity > 0
            if not is_avail:
                unavailable_count += 1
            unit_price = float(matched.UnitPrice)
            parsed_items.append(
                {
                    "raw_line": line,
                    "item_name": item_name,
                    "quantity": qty,
                    "unit": unit or matched.product.UnitOfMeasure,
                    "matched_product_id": matched.ProductId,
                    "matched_product_name": matched.product.ProductName,
                    "matched_brand": matched.product.BrandName,
                    "matched_unit": matched.product.UnitOfMeasure,
                    "unit_price": unit_price,
                    "available_quantity": matched.AvailableQuantity,
                    "is_available": is_avail,
                    "match_status": "available" if is_avail else "out_of_stock",
                    "line_total": round(unit_price * qty, 2),
                }
            )
        else:
            unavailable_count += 1
            parsed_items.append(
                {
                    "raw_line": line,
                    "item_name": item_name,
                    "quantity": qty,
                    "unit": unit,
                    "matched_product_id": None,
                    "matched_product_name": None,
                    "matched_brand": None,
                    "matched_unit": None,
                    "unit_price": None,
                    "available_quantity": 0,
                    "is_available": False,
                    "match_status": "not_in_catalog",
                    "line_total": 0.0,
                }
            )

    all_available = len(parsed_items) > 0 and unavailable_count == 0
    return extracted_address, parsed_items, all_available, unavailable_count


def _to_wa_request_dict(req: WhatsAppOrderRequest) -> dict:
    try:
        parsed_items = json.loads(req.ParsedItemsJson or "[]")
    except json.JSONDecodeError:
        parsed_items = []
    return {
        "whatsapp_request_id": req.WhatsAppRequestId,
        "request_reference": req.RequestReference,
        "store_id": req.StoreId,
        "user_id": req.UserId,
        "order_id": req.OrderId,
        "sender_name": req.SenderName,
        "sender_phone": req.SenderPhone,
        "sender_address": req.SenderAddress,
        "store_whatsapp_number": req.StoreWhatsAppNumber,
        "whatsapp_message_id": req.WhatsAppMessageId,
        "raw_message_text": req.RawMessageText,
        "parsed_items": parsed_items,
        "all_items_available": req.AllItemsAvailable,
        "unavailable_items_count": req.UnavailableItemsCount,
        "status": req.Status,
        "cancellation_reason": req.CancellationReason,
        "cancelled_by": req.CancelledBy,
        "cancelled_at_utc": req.CancelledAtUtc.isoformat() if req.CancelledAtUtc else None,
        "received_at_utc": req.ReceivedAtUtc.isoformat() if req.ReceivedAtUtc else None,
        "accepted_at_utc": req.AcceptedAtUtc.isoformat() if req.AcceptedAtUtc else None,
    }


def create_whatsapp_order_request(
    db: Session,
    *,
    store_id: int,
    sender_phone: str,
    raw_text: str,
    settings: Settings,
    sender_name: str | None = None,
    sender_address: str | None = None,
    whatsapp_message_id: str | None = None,
    store_whatsapp_number: str | None = None,
) -> dict:
    store = db.scalar(select(Store).where(Store.StoreId == store_id, Store.IsActive == True))  # noqa: E712
    if not store:
        raise NotFoundError("Store not found.", code="STORE_NOT_FOUND")

    if whatsapp_message_id:
        existing = db.scalar(
            select(WhatsAppOrderRequest).where(
                WhatsAppOrderRequest.WhatsAppMessageId == whatsapp_message_id
            )
        )
        if existing:
            return _to_wa_request_dict(existing)

    norm_phone = _normalize_phone(sender_phone)
    user = None
    if norm_phone:
        users = db.scalars(select(User).where(User.PhoneNumber.is_not(None))).all()
        for u in users:
            if _normalize_phone(u.PhoneNumber or "") == norm_phone:
                user = u
                break

    inv_rows = db.scalars(
        select(StoreInventory)
        .options(joinedload(StoreInventory.product))
        .join(Product, StoreInventory.ProductId == Product.ProductId)
        .where(StoreInventory.StoreId == store_id, Product.IsActive == True)  # noqa: E712
    ).all()

    extracted_addr, parsed_items, all_avail, unavail_count = parse_whatsapp_order_text(raw_text, inv_rows)
    final_address = (sender_address or extracted_addr or "").strip() or None
    final_name = (sender_name or (user.FullName if user else None) or "WhatsApp Customer").strip()

    req_ref = f"WA-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{secrets.token_hex(3).upper()}"
    wa_req = WhatsAppOrderRequest(
        RequestReference=req_ref,
        StoreId=store_id,
        UserId=user.UserId if user else None,
        SenderName=final_name,
        SenderPhone=sender_phone.strip(),
        SenderAddress=final_address,
        StoreWhatsAppNumber=store_whatsapp_number or store.WhatsAppNumber,
        WhatsAppMessageId=whatsapp_message_id,
        RawMessageText=raw_text.strip(),
        ParsedItemsJson=json.dumps(parsed_items),
        AllItemsAvailable=all_avail,
        UnavailableItemsCount=unavail_count,
        Status="received",
    )
    db.add(wa_req)
    db.commit()
    db.refresh(wa_req)

    WhatsAppService.send_text_message(
        to_phone=wa_req.SenderPhone,
        text=(
            f"Hi {final_name}, we received your WhatsApp request {req_ref} at {store.StoreName}. "
            f"Items parsed: {len(parsed_items)} ({unavail_count} unavailable/unmatched). "
            "The store owner will review and confirm shortly."
        ),
        settings=settings,
        phone_number_id=store.WhatsAppPhoneNumberId,
    )
    return _to_wa_request_dict(wa_req)


def list_whatsapp_requests(db: Session, store_id: int) -> list[dict]:
    rows = db.scalars(
        select(WhatsAppOrderRequest)
        .where(WhatsAppOrderRequest.StoreId == store_id)
        .order_by(WhatsAppOrderRequest.ReceivedAtUtc.desc())
    ).all()
    return [_to_wa_request_dict(r) for r in rows]


def accept_whatsapp_request(
    db: Session,
    store_id: int,
    request_id: int,
    owner_user_id: int,
    settings: Settings,
) -> dict:
    wa_req = db.scalar(
        select(WhatsAppOrderRequest).where(
            WhatsAppOrderRequest.WhatsAppRequestId == request_id,
            WhatsAppOrderRequest.StoreId == store_id,
        )
    )
    if not wa_req:
        raise NotFoundError("WhatsApp request not found.", code="WA_REQUEST_NOT_FOUND")
    if wa_req.Status != "received":
        raise AppError(f"Cannot accept request in '{wa_req.Status}' status.", code="INVALID_WA_STATUS")

    parsed_items = json.loads(wa_req.ParsedItemsJson or "[]")
    available_lines = [p for p in parsed_items if p.get("is_available") and p.get("matched_product_id")]
    if not available_lines:
        raise AppError(
            "None of the requested items are currently available in store inventory.",
            code="NO_AVAILABLE_ITEMS",
        )

    store = db.scalar(select(Store).where(Store.StoreId == store_id))
    subtotal = Decimal("0.00")
    order_items: list[OrderItem] = []

    for line in available_lines:
        pid = int(line["matched_product_id"])
        qty = int(line["quantity"])
        inv = db.scalar(
            select(StoreInventory)
            .options(joinedload(StoreInventory.product))
            .where(StoreInventory.StoreId == store_id, StoreInventory.ProductId == pid)
        )
        if not inv or inv.AvailableQuantity < qty:
            raise AppError(
                f"Insufficient stock for {line.get('matched_product_name', pid)}.",
                code="INSUFFICIENT_STOCK",
            )
        inv.AvailableQuantity -= qty
        unit_price = _quantize(inv.UnitPrice)
        line_total = _quantize(unit_price * qty)
        subtotal += line_total
        snap_name = (
            f"{inv.product.BrandName} — {inv.product.ProductName}"
            if inv.product.BrandName
            else inv.product.ProductName
        )
        order_items.append(
            OrderItem(
                ProductId=pid,
                ProductNameSnapshot=snap_name,
                UnitOfMeasureSnapshot=inv.product.UnitOfMeasure,
                Quantity=qty,
                UnitPriceSnapshot=unit_price,
                LineTotal=line_total,
                Notes=f"WhatsApp {wa_req.RequestReference} ({wa_req.SenderPhone})",
            )
        )

    tax_amount = _quantize(subtotal * Decimal(str(settings.ORDER_TAX_RATE)))
    grand_total = _quantize(subtotal + tax_amount)
    order_ref = f"ORD-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{secrets.token_hex(3).upper()}"

    order = Order(
        OrderReference=order_ref,
        UserId=wa_req.UserId or owner_user_id,
        StoreId=store_id,
        Status="preparing",
        FulfillmentType="delivery",
        CurrencyCode=settings.ORDER_CURRENCY,
        Subtotal=subtotal,
        TaxTotal=tax_amount,
        GrandTotal=grand_total,
        items=order_items,
    )
    db.add(order)
    db.flush()

    wa_req.OrderId = order.OrderId
    wa_req.Status = "accepted"
    wa_req.AcceptedAtUtc = datetime.now(timezone.utc)
    db.commit()
    db.refresh(wa_req)

    WhatsAppService.notify_order_status(
        to_phone=wa_req.SenderPhone,
        opt_in=True,
        customer_name=wa_req.SenderName or "Customer",
        order_reference=order.OrderReference,
        store_name=store.StoreName if store else "GreenBasket Store",
        status="preparing",
        fulfillment_type="delivery",
        settings=settings,
        phone_number_id=store.WhatsAppPhoneNumberId if store else None,
    )
    return {"whatsapp_request": _to_wa_request_dict(wa_req), "order_id": order.OrderId, "order_reference": order.OrderReference}


def cancel_whatsapp_request(
    db: Session,
    store_id: int,
    request_id: int,
    reason: str,
    cancelled_by: str,
    settings: Settings,
) -> dict:
    wa_req = db.scalar(
        select(WhatsAppOrderRequest).where(
            WhatsAppOrderRequest.WhatsAppRequestId == request_id,
            WhatsAppOrderRequest.StoreId == store_id,
        )
    )
    if not wa_req:
        raise NotFoundError("WhatsApp request not found.", code="WA_REQUEST_NOT_FOUND")
    if wa_req.Status == "cancelled":
        raise AppError("WhatsApp request is already cancelled.", code="ALREADY_CANCELLED")

    store = db.scalar(select(Store).where(Store.StoreId == store_id))
    wa_req.Status = "cancelled"
    wa_req.CancellationReason = reason.strip()
    wa_req.CancelledBy = cancelled_by
    wa_req.CancelledAtUtc = datetime.now(timezone.utc)
    db.commit()
    db.refresh(wa_req)

    WhatsAppService.send_text_message(
        to_phone=wa_req.SenderPhone,
        text=(
            f"Hi {wa_req.SenderName or 'Customer'}, your WhatsApp request {wa_req.RequestReference} "
            f"at {store.StoreName if store else 'GreenBasket'} was cancelled. Reason: {wa_req.CancellationReason}"
        ),
        settings=settings,
        phone_number_id=store.WhatsAppPhoneNumberId if store else None,
    )
    return _to_wa_request_dict(wa_req)
