from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, Field


class OrderItemInput(BaseModel):
    product_id: int = Field(..., ge=1)
    quantity: int = Field(..., ge=1, le=999)
    notes: str | None = Field(default=None, max_length=300)


class OrderCreateRequest(BaseModel):
    store_id: int = Field(..., ge=1)
    items: list[OrderItemInput] = Field(..., min_length=1)
    fulfillment_type: Literal["delivery", "pickup"] = "delivery"
    travel_mode: Literal["standard", "walk_or_cycle"] = "standard"
    use_wallet: bool = False
    scheduled_delivery_at_utc: datetime | None = None


class OrderUpdateRequest(BaseModel):
    store_id: int | None = Field(default=None, ge=1)
    items: list[OrderItemInput] = Field(..., min_length=1)
    status: str | None = Field(default=None, max_length=32)
    scheduled_delivery_at_utc: datetime | None = None


class OrderItemResponse(BaseModel):
    order_item_id: int
    product_id: int
    product_name_snapshot: str
    unit_of_measure_snapshot: str
    quantity: int
    unit_price_snapshot: Decimal
    hsn_code_snapshot: str = "21069099"
    gst_rate_pct_snapshot: Decimal = Decimal("5.00")
    cgst_amount: Decimal = Decimal("0.00")
    sgst_amount: Decimal = Decimal("0.00")
    line_total: Decimal
    notes: str | None


class OrderResponse(BaseModel):
    order_id: int
    order_reference: str
    user_id: int
    store_id: int
    store_name: str
    store_gstin: str | None = None
    status: str
    currency_code: str
    subtotal: Decimal
    discount_total: Decimal
    tax_total: Decimal
    cgst_total: Decimal = Decimal("0.00")
    sgst_total: Decimal = Decimal("0.00")
    grand_total: Decimal
    fulfillment_type: str = "delivery"
    travel_mode: str = "standard"
    pickup_reward_pct_snapshot: Decimal = Decimal("0.00")
    pickup_reward_amount: Decimal = Decimal("0.00")
    green_bonus_pct_snapshot: Decimal = Decimal("0.00")
    green_bonus_amount: Decimal = Decimal("0.00")
    green_bonus_status: str = "none"
    wallet_amount_used: Decimal = Decimal("0.00")
    scheduled_delivery_at_utc: datetime | None = None
    is_editable_now: bool = True
    store_pickup_reward_pct: Decimal = Decimal("1.00")
    item_count: int
    created_at_utc: datetime
    updated_at_utc: datetime
    items: list[OrderItemResponse]


class OrderSummaryResponse(BaseModel):
    order_id: int
    order_reference: str
    store_id: int
    store_name: str
    status: str
    currency_code: str
    grand_total: Decimal
    fulfillment_type: str = "delivery"
    travel_mode: str = "standard"
    pickup_reward_amount: Decimal = Decimal("0.00")
    green_bonus_amount: Decimal = Decimal("0.00")
    green_bonus_status: str = "none"
    wallet_amount_used: Decimal = Decimal("0.00")
    scheduled_delivery_at_utc: datetime | None = None
    is_editable_now: bool = True
    store_pickup_reward_pct: Decimal = Decimal("1.00")
    item_count: int
    created_at_utc: datetime
    updated_at_utc: datetime
