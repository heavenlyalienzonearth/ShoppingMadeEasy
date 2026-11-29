from __future__ import annotations

from datetime import datetime
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models import User
from app.schemas.analytics import (
    DashboardResponse,
    MonthlySpendingResponse,
    OrderSpendingItem,
    PublicConfigResponse,
)
from app.services import analytics_service
from app.services.store_service import SAMPLE_INVENTORY_DISCLAIMER

router = APIRouter(tags=["Dashboard & Analytics"])


@router.get("/config/public", response_model=PublicConfigResponse)
def get_public_config(settings: Settings = Depends(get_settings)) -> PublicConfigResponse:
    return PublicConfigResponse(
        app_name=settings.APP_NAME,
        default_timezone=settings.APP_TIMEZONE,
        order_currency=settings.ORDER_CURRENCY,
        order_allow_edit=settings.ORDER_ALLOW_EDIT,
        order_allow_delete=settings.ORDER_ALLOW_DELETE,
        order_delete_mode=settings.ORDER_DELETE_MODE,
        order_tax_rate=settings.ORDER_TAX_RATE,
        order_edit_cutoff_hours=settings.ORDER_EDIT_CUTOFF_HOURS,
        nearby_store_search_enabled=settings.NEARBY_STORE_SEARCH_ENABLED,
        nearby_store_search_radius_km=settings.NEARBY_STORE_SEARCH_RADIUS_KM,
        store_distance_unit=settings.STORE_DISTANCE_UNIT,
        auth_password_min_length=settings.AUTH_PASSWORD_MIN_LENGTH,
        auth_require_terms_acceptance=settings.AUTH_REQUIRE_TERMS_ACCEPTANCE,
        wallet_pickup_min_pct=settings.WALLET_PICKUP_MIN_PCT,
        wallet_pickup_max_pct=settings.WALLET_PICKUP_MAX_PCT,
        wallet_green_travel_bonus_pct=settings.WALLET_GREEN_TRAVEL_BONUS_PCT,
        sample_inventory_notice=SAMPLE_INVENTORY_DISCLAIMER,
    )


@router.get("/dashboard", response_model=DashboardResponse)
def get_dashboard(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> DashboardResponse:
    return analytics_service.get_dashboard_data(db, current_user, settings)


@router.get("/analytics/monthly-spending", response_model=MonthlySpendingResponse)
def get_monthly_spending(
    year: int | None = Query(default=None, ge=2000, le=2100),
    month: int | None = Query(default=None, ge=1, le=12),
    store_id: int | None = Query(default=None, ge=1),
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> MonthlySpendingResponse:
    return analytics_service.get_monthly_spending(
        db,
        current_user,
        settings,
        year=year,
        month=month,
        store_id=store_id,
        date_from=date_from,
        date_to=date_to,
    )


@router.get("/analytics/orders", response_model=list[OrderSpendingItem])
def get_order_spending(
    year: int | None = Query(default=None, ge=2000, le=2100),
    month: int | None = Query(default=None, ge=1, le=12),
    store_id: int | None = Query(default=None, ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> list[OrderSpendingItem]:
    data = analytics_service.get_monthly_spending(
        db, current_user, settings, year=year, month=month, store_id=store_id
    )
    return data.orders
