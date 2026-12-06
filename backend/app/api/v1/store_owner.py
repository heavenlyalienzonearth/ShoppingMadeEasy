from __future__ import annotations

from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP

import jwt
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Query,
    Response,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError, ForbiddenError, NotFoundError
from app.core.security import decode_access_token
from app.db.session import get_db
from app.models import Order, Store, User, WalletTransaction
from app.schemas.order import OrderResponse
from app.schemas.store import StoreResponse
from app.services import inventory_admin_service, supplier_service, whatsapp_order_service
from app.services.notification_manager import notification_manager
from app.services.order_service import _to_order_response
from app.services.whatsapp_service import WhatsAppService

router = APIRouter(tags=["Store Owner"])

ALLOWED_STORE_STATUSES = {"placed", "preparing", "ready", "completed"}


class StoreOrderStatusUpdate(BaseModel):
    status: str


class StoreSettingsUpdateRequest(BaseModel):
    pickup_reward_pct: Decimal
    supplier_name: str | None = Field(default=None, min_length=2, max_length=150)
    supplier_email: EmailStr | None = None


class DailyItemToggleRequest(BaseModel):
    is_daily_item: bool
    min_stock_threshold: int | None = Field(default=None, ge=0, le=10000)
    auto_reorder_quantity: int | None = Field(default=None, ge=0, le=10000)


class PurchaseOrderStageRequest(BaseModel):
    stage: str
    payment_type: str | None = Field(default=None, max_length=32)
    payment_transaction_details: str | None = Field(default=None, max_length=255)


class SupplierCreateRequest(BaseModel):
    supplier_name: str = Field(..., min_length=2, max_length=150)
    email: EmailStr
    contact_number: str = Field(..., min_length=5, max_length=40)


class SupplierPromiseDateRequest(BaseModel):
    promised_date_utc: datetime
    comment: str = Field(..., min_length=2, max_length=500)


class GreenTravelVerificationRequest(BaseModel):
    approved: bool


class SupplierInvoiceItemInput(BaseModel):
    product_id: int = Field(..., ge=1)
    order_quantity: int = Field(..., ge=1, le=10000)


class SupplierInvoiceRequest(BaseModel):
    supplier_name: str = Field(default="GreenBasket Wholesale Supplier", min_length=2, max_length=150)
    items: list[SupplierInvoiceItemInput] = Field(..., min_length=1)


def _require_store_owner(user: User) -> int:
    if user.Role != "store_owner" or user.StoreId is None:
        raise ForbiddenError("Store owner access required.")
    return user.StoreId


@router.get("/store-owner/orders", response_model=list[OrderResponse])
def list_store_orders(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[OrderResponse]:
    store_id = _require_store_owner(current_user)
    orders = db.scalars(
        select(Order)
        .options(joinedload(Order.store), joinedload(Order.items))
        .where(
            Order.StoreId == store_id,
            Order.DeletedAtUtc.is_(None),
            Order.Status != "draft",
        )
        .order_by(Order.CreatedAtUtc.desc())
    ).unique().all()
    return [_to_order_response(o) for o in orders]


@router.patch("/store-owner/orders/{order_id}/status", response_model=OrderResponse)
async def update_store_order_status(
    order_id: int,
    payload: StoreOrderStatusUpdate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> OrderResponse:
    store_id = _require_store_owner(current_user)
    if payload.status not in ALLOWED_STORE_STATUSES:
        raise AppError("Invalid order status.", code="INVALID_ORDER_STATUS")

    order = db.scalar(
        select(Order)
        .options(joinedload(Order.store), joinedload(Order.items), joinedload(Order.user))
        .where(Order.OrderId == order_id, Order.StoreId == store_id, Order.DeletedAtUtc.is_(None))
    )
    if not order:
        raise NotFoundError("Order not found for your store.", code="ORDER_NOT_FOUND")

    order.Status = payload.status
    db.commit()
    db.refresh(order)
    res = _to_order_response(order)
    await notification_manager.broadcast_to_store(
        store_id, "order_updated", res.model_dump(mode="json")
    )
    if order.user and order.user.PhoneNumber:
        background_tasks.add_task(
            WhatsAppService.notify_order_status,
            to_phone=order.user.PhoneNumber,
            opt_in=order.user.WhatsAppOptIn,
            customer_name=order.user.FullName,
            order_reference=order.OrderReference,
            store_name=order.store.StoreName,
            status=order.Status,
            fulfillment_type=order.FulfillmentType,
            settings=settings,
            phone_number_id=order.store.WhatsAppPhoneNumberId,
        )
    return res


@router.get("/store-owner/inventory")
def get_store_owner_inventory(
    threshold: int | None = Query(default=None, ge=1, le=1000),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    return inventory_admin_service.get_store_inventory_summary(
        db, store_id=store_id, settings=settings, threshold=threshold
    )


@router.post("/store-owner/supplier-invoice")
def download_supplier_invoice_pdf(
    payload: SupplierInvoiceRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    store_id = _require_store_owner(current_user)
    pdf_bytes, filename = inventory_admin_service.generate_supplier_invoice_pdf(
        db,
        store_id=store_id,
        items=[i.model_dump() for i in payload.items],
        supplier_name=payload.supplier_name,
        settings=settings,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/store-owner/inventory/excel-template")
def download_excel_template(
    current_user: User = Depends(get_current_user),
) -> Response:
    _require_store_owner(current_user)
    xlsx_bytes = inventory_admin_service.generate_excel_template()
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="greenbasket_inventory_template.xlsx"'},
    )


@router.post("/store-owner/inventory/upload-excel")
async def upload_inventory_excel(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    if not file.filename or not file.filename.lower().endswith((".xlsx", ".xlsm")):
        raise AppError("Please upload a valid .xlsx Excel file.", code="INVALID_FILE_TYPE")
    data = await file.read()
    return inventory_admin_service.process_excel_upload(db, store_id, data, settings)


@router.post("/store-owner/inventory/upload-pdf")
async def upload_inventory_pdf(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise AppError("Please upload a valid .pdf invoice file.", code="INVALID_FILE_TYPE")
    data = await file.read()
    return inventory_admin_service.process_pdf_invoice_upload(db, store_id, data, settings)


@router.put("/store-owner/settings", response_model=StoreResponse)
def update_store_settings(
    payload: StoreSettingsUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> StoreResponse:
    store_id = _require_store_owner(current_user)
    min_pct = Decimal(str(settings.WALLET_PICKUP_MIN_PCT))
    max_pct = Decimal(str(settings.WALLET_PICKUP_MAX_PCT))
    pct = payload.pickup_reward_pct.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    if pct < min_pct or pct > max_pct:
        raise AppError(
            f"Pickup reward percentage must be between {min_pct}% and {max_pct}%.",
            code="INVALID_PICKUP_REWARD_PCT",
        )

    store = db.scalar(select(Store).where(Store.StoreId == store_id, Store.IsActive == True))  # noqa: E712
    if not store:
        raise NotFoundError("Store not found.", code="STORE_NOT_FOUND")

    store.PickupRewardPct = pct
    if payload.supplier_name is not None:
        store.SupplierName = payload.supplier_name.strip()
    if payload.supplier_email is not None:
        store.SupplierEmail = payload.supplier_email.strip().lower()
    db.commit()
    db.refresh(store)
    return StoreResponse(
        store_id=store.StoreId,
        store_name=store.StoreName,
        address=store.Address,
        area=store.Area,
        city=store.City,
        opening_hours=store.OpeningHours,
        description=store.Description,
        latitude=store.Latitude,
        longitude=store.Longitude,
        pickup_reward_pct=store.PickupRewardPct,
        supplier_name=store.SupplierName,
        supplier_email=store.SupplierEmail,
        is_active=store.IsActive,
    )


@router.patch("/store-owner/inventory/{product_id}/daily-item")
def toggle_daily_item(
    product_id: int,
    payload: DailyItemToggleRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    return inventory_admin_service.toggle_daily_item(
        db,
        store_id=store_id,
        product_id=product_id,
        is_daily_item=payload.is_daily_item,
        min_stock_threshold=payload.min_stock_threshold,
        auto_reorder_quantity=payload.auto_reorder_quantity,
        settings=settings,
    )


@router.get("/store-owner/daily-reorder-queue")
def get_daily_reorder_queue(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    return inventory_admin_service.get_pending_daily_reorder_queue(
        db, store_id=store_id, settings=settings
    )


@router.post("/store-owner/daily-reorder-queue/send-now")
def trigger_daily_reorder_now(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    po = inventory_admin_service.check_and_trigger_auto_reorder(
        db, store_id=store_id, settings=settings
    )
    return {
        "sent": po is not None,
        "purchase_order": po,
    }


@router.get("/store-owner/purchase-orders")
def list_purchase_orders(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    store_id = _require_store_owner(current_user)
    return inventory_admin_service.list_supplier_purchase_orders(db, store_id=store_id)


@router.post("/store-owner/purchase-orders/{purchase_order_id}/stage")
def advance_purchase_order_stage(
    purchase_order_id: int,
    payload: PurchaseOrderStageRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    store_id = _require_store_owner(current_user)
    return inventory_admin_service.advance_purchase_order_stage(
        db,
        store_id=store_id,
        purchase_order_id=purchase_order_id,
        stage=payload.stage,
        payment_type=payload.payment_type,
        payment_transaction_details=payload.payment_transaction_details,
    )


@router.delete("/store-owner/purchase-orders/{purchase_order_id}")
def delete_purchase_order(
    purchase_order_id: int,
    mode: str = Query(default="soft", pattern="^(soft|hard)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    store_id = _require_store_owner(current_user)
    return inventory_admin_service.delete_supplier_purchase_order(
        db, store_id=store_id, purchase_order_id=purchase_order_id, mode=mode
    )


@router.get("/store-owner/suppliers")
def list_store_suppliers(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> list[dict]:
    store_id = _require_store_owner(current_user)
    return supplier_service.list_suppliers(db, store_id=store_id, settings=settings)


@router.post("/store-owner/suppliers", status_code=status.HTTP_201_CREATED)
def create_store_supplier(
    payload: SupplierCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    return supplier_service.create_supplier(
        db,
        store_id=store_id,
        supplier_name=payload.supplier_name,
        email_addr=payload.email,
        contact_number=payload.contact_number,
        settings=settings,
    )


@router.get("/store-owner/suppliers/rate-chart-template")
def download_rate_chart_template(current_user: User = Depends(get_current_user)) -> Response:
    _require_store_owner(current_user)
    data = supplier_service.generate_rate_chart_template()
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="supplier_rate_chart_template.xlsx"'},
    )


@router.post("/store-owner/suppliers/{supplier_id}/upload-rate-chart")
async def upload_supplier_rate_chart(
    supplier_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    if not file.filename or not file.filename.lower().endswith((".xlsx", ".xlsm")):
        raise AppError("Please upload a valid .xlsx rate-chart file.", code="INVALID_FILE_TYPE")
    data = await file.read()
    return supplier_service.upload_supplier_rate_chart_excel(db, store_id, supplier_id, data, settings)


@router.post("/store-owner/suppliers/{supplier_id}/promise-date")
def set_supplier_promise_date(
    supplier_id: int,
    payload: SupplierPromiseDateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    return supplier_service.set_supplier_promised_date(
        db,
        store_id=store_id,
        supplier_id=supplier_id,
        promised_date_utc=payload.promised_date_utc,
        comment=payload.comment,
        settings=settings,
    )


@router.post("/store-owner/suppliers/sync-emails")
def sync_supplier_rate_chart_emails(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    return supplier_service.sync_supplier_emails_from_imap(db, store_id=store_id, settings=settings)


@router.post("/store-owner/orders/{order_id}/verify-green-travel", response_model=OrderResponse)
async def verify_green_travel(
    order_id: int,
    payload: GreenTravelVerificationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderResponse:
    store_id = _require_store_owner(current_user)
    order = db.scalar(
        select(Order)
        .options(joinedload(Order.store), joinedload(Order.items))
        .where(Order.OrderId == order_id, Order.StoreId == store_id, Order.DeletedAtUtc.is_(None))
    )
    if not order:
        raise NotFoundError("Order not found for your store.", code="ORDER_NOT_FOUND")
    if order.FulfillmentType != "pickup" or order.TravelMode != "walk_or_cycle":
        raise AppError("This order did not declare walk/cycle pickup.", code="NOT_GREEN_TRAVEL_ORDER")
    if order.GreenBonusStatus != "pending_verification":
        raise AppError(
            f"Green travel bonus is already '{order.GreenBonusStatus}'.",
            code="ALREADY_VERIFIED",
        )

    try:
        if payload.approved:
            order.GreenBonusStatus = "verified"
            customer = db.scalar(select(User).where(User.UserId == order.UserId))
            if customer and order.GreenBonusAmount > Decimal("0.00"):
                customer.WalletBalance = (customer.WalletBalance + order.GreenBonusAmount).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                )
                db.add(
                    WalletTransaction(
                        UserId=customer.UserId,
                        OrderId=order.OrderId,
                        TransactionType="green_bonus",
                        Amount=order.GreenBonusAmount,
                        Description=(
                            f"Security-verified walk/cycle {order.GreenBonusPctSnapshot}% bonus "
                            f"on order {order.OrderReference}"
                        ),
                    )
                )
        else:
            order.GreenBonusStatus = "rejected"

        db.commit()
    except Exception:
        db.rollback()
        raise

    db.refresh(order)
    res = _to_order_response(order)
    await notification_manager.broadcast_to_store(
        store_id, "order_updated", res.model_dump(mode="json")
    )
    return res


@router.websocket("/ws/store-orders")
async def store_orders_ws(
    websocket: WebSocket,
    token: str = Query(...),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> None:
    try:
        payload = decode_access_token(token, settings)
        user_id = int(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    user = db.scalar(select(User).where(User.UserId == user_id, User.IsActive == True))  # noqa: E712
    if not user or user.Role != "store_owner" or user.StoreId is None:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return
    store_id = user.StoreId

    await notification_manager.connect(store_id, websocket)
    try:
        while True:
            # Keep connection alive; ignore client heartbeat frames
            await websocket.receive_text()
    except WebSocketDisconnect:
        await notification_manager.disconnect(store_id, websocket)
    except Exception:
        await notification_manager.disconnect(store_id, websocket)


class WhatsAppSimulateRequest(BaseModel):
    sender_phone: str = Field(..., min_length=5, max_length=32)
    sender_name: str | None = Field(default=None, max_length=150)
    sender_address: str | None = Field(default=None, max_length=500)
    raw_text: str = Field(..., min_length=2, max_length=4000)


class WhatsAppCancelRequest(BaseModel):
    reason: str = Field(..., min_length=2, max_length=500)


@router.get("/store-owner/whatsapp-requests")
def list_whatsapp_requests(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict]:
    store_id = _require_store_owner(current_user)
    return whatsapp_order_service.list_whatsapp_requests(db, store_id=store_id)


@router.post("/store-owner/whatsapp-requests/simulate", status_code=status.HTTP_201_CREATED)
async def simulate_whatsapp_request(
    payload: WhatsAppSimulateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    wa_req = whatsapp_order_service.create_whatsapp_order_request(
        db,
        store_id=store_id,
        sender_phone=payload.sender_phone,
        sender_name=payload.sender_name,
        sender_address=payload.sender_address,
        raw_text=payload.raw_text,
        settings=settings,
    )
    await notification_manager.broadcast_to_store(store_id, "whatsapp_request", wa_req)
    return wa_req


@router.post("/store-owner/whatsapp-requests/{request_id}/accept")
async def accept_whatsapp_request(
    request_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    result = whatsapp_order_service.accept_whatsapp_request(
        db,
        store_id=store_id,
        request_id=request_id,
        owner_user_id=current_user.UserId,
        settings=settings,
    )
    order = db.scalar(
        select(Order)
        .options(joinedload(Order.store), joinedload(Order.items))
        .where(Order.OrderId == result["order_id"])
    )
    if order:
        await notification_manager.broadcast_to_store(
            store_id, "new_order", _to_order_response(order).model_dump(mode="json")
        )
    return result


@router.post("/store-owner/whatsapp-requests/{request_id}/cancel")
def cancel_whatsapp_request(
    request_id: int,
    payload: WhatsAppCancelRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    return whatsapp_order_service.cancel_whatsapp_request(
        db,
        store_id=store_id,
        request_id=request_id,
        reason=payload.reason,
        cancelled_by="store_owner",
        settings=settings,
    )


@router.get("/store-owner/reports/item-sales")
def get_item_sales_report(
    period: str = Query(default="all", pattern="^(today|7d|30d|all)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict:
    store_id = _require_store_owner(current_user)
    return inventory_admin_service.get_item_sales_report(db, store_id=store_id, settings=settings, period=period)


@router.get("/store-owner/reports/item-sales/pdf")
def download_item_sales_pdf(
    period: str = Query(default="all", pattern="^(today|7d|30d|all)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    store_id = _require_store_owner(current_user)
    pdf_bytes, filename = inventory_admin_service.generate_item_sales_pdf(
        db, store_id=store_id, settings=settings, period=period
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/store-owner/reports/item-sales/excel")
def download_item_sales_excel(
    period: str = Query(default="all", pattern="^(today|7d|30d|all)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    store_id = _require_store_owner(current_user)
    xlsx_bytes, filename = inventory_admin_service.generate_item_sales_excel(
        db, store_id=store_id, settings=settings, period=period
    )
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
