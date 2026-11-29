from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP

import jwt
from fastapi import APIRouter, Depends, File, Query, Response, UploadFile, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field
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
from app.services import inventory_admin_service
from app.services.notification_manager import notification_manager
from app.services.order_service import _to_order_response

router = APIRouter(tags=["Store Owner"])

ALLOWED_STORE_STATUSES = {"placed", "preparing", "ready", "completed"}


class StoreOrderStatusUpdate(BaseModel):
    status: str


class StoreSettingsUpdateRequest(BaseModel):
    pickup_reward_pct: Decimal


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
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderResponse:
    store_id = _require_store_owner(current_user)
    if payload.status not in ALLOWED_STORE_STATUSES:
        raise AppError("Invalid order status.", code="INVALID_ORDER_STATUS")

    order = db.scalar(
        select(Order)
        .options(joinedload(Order.store), joinedload(Order.items))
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
        is_active=store.IsActive,
    )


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
