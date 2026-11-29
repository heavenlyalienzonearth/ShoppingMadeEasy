from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from pydantic import BaseModel

from app.schemas.order import OrderSummaryResponse


class PublicConfigResponse(BaseModel):
    app_name: str
    default_timezone: str
    order_currency: str
    order_allow_edit: bool
    order_allow_delete: bool
    order_delete_mode: str
    order_tax_rate: float
    order_edit_cutoff_hours: int
    nearby_store_search_enabled: bool
    nearby_store_search_radius_km: float
    store_distance_unit: str
    auth_password_min_length: int
    auth_require_terms_acceptance: bool
    wallet_pickup_min_pct: float
    wallet_pickup_max_pct: float
    wallet_green_travel_bonus_pct: float
    sample_inventory_notice: str


class SpendingOverviewResponse(BaseModel):
    currency_code: str
    timezone: str
    current_month_label: str
    current_month_spend: Decimal
    current_month_orders: int
    previous_month_label: str
    previous_month_spend: Decimal
    previous_month_orders: int
    month_over_month_change_pct: float | None
    average_order_value: Decimal
    total_order_count: int


class DashboardResponse(BaseModel):
    user_full_name: str
    timezone: str
    server_utc_time: datetime
    wallet_balance: Decimal = Decimal("0.00")
    total_pickup_savings: Decimal = Decimal("0.00")
    recent_orders: list[OrderSummaryResponse]
    spending_overview: SpendingOverviewResponse


class MonthlySpendingPoint(BaseModel):
    year: int
    month: int
    month_label: str
    total_spend: Decimal
    order_count: int
    average_order_value: Decimal


class CategorySpendingItem(BaseModel):
    category_name: str
    total_spend: Decimal
    item_count: int


class OrderSpendingItem(BaseModel):
    order_id: int
    order_reference: str
    store_id: int
    store_name: str
    status: str
    currency_code: str
    subtotal: Decimal
    tax_total: Decimal
    grand_total: Decimal
    item_count: int
    created_at_utc: datetime


class MonthlySpendingResponse(BaseModel):
    currency_code: str
    timezone: str
    excludes_cancelled: bool
    selected_year: int
    selected_month: int
    current_month_spend: Decimal
    previous_month_spend: Decimal
    month_over_month_change_pct: float | None
    selected_month_order_count: int
    selected_month_average_order_value: Decimal
    monthly_breakdown: list[MonthlySpendingPoint]
    category_breakdown: list[CategorySpendingItem]
    orders: list[OrderSpendingItem]
