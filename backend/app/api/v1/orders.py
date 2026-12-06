from __future__ import annotations

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models import User
from app.schemas.auth import GenericMessageResponse
from app.schemas.order import (
    OrderCreateRequest,
    OrderResponse,
    OrderSummaryResponse,
    OrderUpdateRequest,
)
from app.services import order_service
from app.services.notification_manager import notification_manager

router = APIRouter(prefix="/orders", tags=["Orders"])


@router.get("", response_model=list[OrderSummaryResponse])
def list_orders(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[OrderSummaryResponse]:
    return order_service.list_user_orders(db, current_user)


@router.post("", response_model=OrderResponse, status_code=status.HTTP_201_CREATED)
async def create_order(
    payload: OrderCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> OrderResponse:
    order = order_service.create_order(db, current_user, payload, settings)
    await notification_manager.broadcast_to_store(
        order.store_id, "new_order", order.model_dump(mode="json")
    )
    return order


@router.get("/last", response_model=OrderResponse)
def get_last_order(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderResponse:
    from sqlalchemy import select
    from sqlalchemy.orm import joinedload
    from app.core.exceptions import NotFoundError
    from app.models import Order

    order = db.scalar(
        select(Order)
        .options(joinedload(Order.store), joinedload(Order.items))
        .where(
            Order.UserId == current_user.UserId,
            Order.DeletedAtUtc.is_(None),
            Order.Status.not_in(["draft", "cancelled"]),
        )
        .order_by(Order.CreatedAtUtc.desc())
    )
    if not order:
        raise NotFoundError("No previous order found to repeat.", code="NO_PREVIOUS_ORDER")
    return order_service._to_order_response(order)


@router.get("/{order_id}", response_model=OrderResponse)
def get_order(
    order_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OrderResponse:
    return order_service.get_order_detail(db, order_id, current_user)


@router.get("/{order_id}/tax-invoice")
def download_customer_tax_invoice(
    order_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    from fastapi import Response
    pdf_bytes, filename = order_service.generate_customer_tax_invoice_pdf(
        db, order_id=order_id, user=current_user, settings=settings
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.put("/{order_id}", response_model=OrderResponse)
@router.patch("/{order_id}", response_model=OrderResponse)
async def update_order(
    order_id: int,
    payload: OrderUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> OrderResponse:
    order = order_service.update_order(db, order_id, current_user, payload, settings)
    event_type = "new_order" if order.status == "placed" else "order_updated"
    await notification_manager.broadcast_to_store(
        order.store_id, event_type, order.model_dump(mode="json")
    )
    return order


@router.delete("/{order_id}", response_model=GenericMessageResponse)
def delete_order(
    order_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> GenericMessageResponse:
    order_service.delete_order(db, order_id, current_user, settings)
    return GenericMessageResponse(message="Order cancelled/removed successfully.")


@router.post("/{order_id}/duplicate", response_model=OrderResponse, status_code=status.HTTP_201_CREATED)
def duplicate_order(
    order_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> OrderResponse:
    return order_service.duplicate_order(db, order_id, current_user, settings)
