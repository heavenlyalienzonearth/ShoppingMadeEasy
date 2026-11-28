from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.models import Order, OrderItem, Product, User
from app.schemas.analytics import (
    CategorySpendingItem,
    DashboardResponse,
    MonthlySpendingPoint,
    MonthlySpendingResponse,
    OrderSpendingItem,
    SpendingOverviewResponse,
)
from app.services.order_service import _to_order_summary

EXCLUDED_STATUSES = {"cancelled"}


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _quantize(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _month_bounds_utc(year: int, month: int, tz: ZoneInfo) -> tuple[datetime, datetime]:
    start_local = datetime(year, month, 1, 0, 0, 0, tzinfo=tz)
    if month == 12:
        end_local = datetime(year + 1, 1, 1, 0, 0, 0, tzinfo=tz)
    else:
        end_local = datetime(year, month + 1, 1, 0, 0, 0, tzinfo=tz)
    return start_local.astimezone(timezone.utc), end_local.astimezone(timezone.utc)


def _prev_year_month(year: int, month: int) -> tuple[int, int]:
    return (year - 1, 12) if month == 1 else (year, month - 1)


def _compute_pct_change(current: Decimal, previous: Decimal) -> float | None:
    if previous == Decimal("0.00"):
        return None
    change = ((current - previous) / previous) * Decimal("100")
    return float(round(change, 1))


def _load_qualifying_orders(
    db: Session, user_id: int, store_id: int | None = None
) -> list[Order]:
    stmt = (
        select(Order)
        .options(
            joinedload(Order.store),
            joinedload(Order.items).joinedload(OrderItem.product).joinedload(Product.category),
        )
        .where(
            Order.UserId == user_id,
            Order.DeletedAtUtc.is_(None),
            Order.Status.notin_(EXCLUDED_STATUSES),
        )
        .order_by(Order.CreatedAtUtc.desc())
    )
    if store_id is not None:
        stmt = stmt.where(Order.StoreId == store_id)
    return db.scalars(stmt).unique().all()


def get_dashboard_data(db: Session, user: User, settings: Settings) -> DashboardResponse:
    tz_name = user.Timezone or settings.APP_TIMEZONE
    tz = ZoneInfo(tz_name)
    now_utc = datetime.now(timezone.utc)
    now_local = now_utc.astimezone(tz)

    cur_year, cur_month = now_local.year, now_local.month
    prev_year, prev_month = _prev_year_month(cur_year, cur_month)
    cur_start, cur_end = _month_bounds_utc(cur_year, cur_month, tz)
    prev_start, prev_end = _month_bounds_utc(prev_year, prev_month, tz)

    # Recent orders include all non-deleted orders (including cancelled/draft) for visibility
    recent_orders = db.scalars(
        select(Order)
        .options(joinedload(Order.store), joinedload(Order.items))
        .where(Order.UserId == user.UserId, Order.DeletedAtUtc.is_(None))
        .order_by(Order.CreatedAtUtc.desc())
        .limit(5)
    ).unique().all()

    qualifying = _load_qualifying_orders(db, user.UserId)
    cur_orders = [o for o in qualifying if cur_start <= _as_utc(o.CreatedAtUtc) < cur_end]
    prev_orders = [o for o in qualifying if prev_start <= _as_utc(o.CreatedAtUtc) < prev_end]

    cur_spend = _quantize(sum((o.GrandTotal for o in cur_orders), Decimal("0.00")))
    prev_spend = _quantize(sum((o.GrandTotal for o in prev_orders), Decimal("0.00")))
    total_spend = _quantize(sum((o.GrandTotal for o in qualifying), Decimal("0.00")))
    avg_order = _quantize(total_spend / len(qualifying)) if qualifying else Decimal("0.00")

    overview = SpendingOverviewResponse(
        currency_code=settings.ORDER_CURRENCY,
        timezone=tz_name,
        current_month_label=datetime(cur_year, cur_month, 1).strftime("%B %Y"),
        current_month_spend=cur_spend,
        current_month_orders=len(cur_orders),
        previous_month_label=datetime(prev_year, prev_month, 1).strftime("%B %Y"),
        previous_month_spend=prev_spend,
        previous_month_orders=len(prev_orders),
        month_over_month_change_pct=_compute_pct_change(cur_spend, prev_spend),
        average_order_value=avg_order,
        total_order_count=len(qualifying),
    )

    total_pickup_savings = _quantize(
        sum(
            (
                o.PickupRewardAmount
                + (o.GreenBonusAmount if o.GreenBonusStatus == "verified" else Decimal("0.00"))
                for o in qualifying
            ),
            Decimal("0.00"),
        )
    )

    return DashboardResponse(
        user_full_name=user.FullName,
        timezone=tz_name,
        server_utc_time=now_utc,
        wallet_balance=user.WalletBalance,
        total_pickup_savings=total_pickup_savings,
        recent_orders=[_to_order_summary(o) for o in recent_orders],
        spending_overview=overview,
    )


def get_monthly_spending(
    db: Session,
    user: User,
    settings: Settings,
    year: int | None = None,
    month: int | None = None,
    store_id: int | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
) -> MonthlySpendingResponse:
    tz_name = user.Timezone or settings.APP_TIMEZONE
    tz = ZoneInfo(tz_name)
    now_local = datetime.now(timezone.utc).astimezone(tz)

    sel_year = year or now_local.year
    sel_month = month or now_local.month
    prev_year, prev_month = _prev_year_month(sel_year, sel_month)

    sel_start, sel_end = _month_bounds_utc(sel_year, sel_month, tz)
    prev_start, prev_end = _month_bounds_utc(prev_year, prev_month, tz)

    qualifying = _load_qualifying_orders(db, user.UserId, store_id=store_id)

    # Monthly breakdown for the trailing 6 months ending at (sel_year, sel_month)
    months_window: list[tuple[int, int]] = []
    y, m = sel_year, sel_month
    for _ in range(6):
        months_window.append((y, m))
        y, m = _prev_year_month(y, m)
    months_window.reverse()

    monthly_breakdown: list[MonthlySpendingPoint] = []
    for wy, wm in months_window:
        w_start, w_end = _month_bounds_utc(wy, wm, tz)
        w_orders = [o for o in qualifying if w_start <= _as_utc(o.CreatedAtUtc) < w_end]
        w_spend = _quantize(sum((o.GrandTotal for o in w_orders), Decimal("0.00")))
        w_avg = _quantize(w_spend / len(w_orders)) if w_orders else Decimal("0.00")
        monthly_breakdown.append(
            MonthlySpendingPoint(
                year=wy,
                month=wm,
                month_label=datetime(wy, wm, 1).strftime("%b %Y"),
                total_spend=w_spend,
                order_count=len(w_orders),
                average_order_value=w_avg,
            )
        )

    # Filtered orders for selected period (or custom date range if supplied)
    if date_from or date_to:
        f_start = _as_utc(date_from) if date_from else datetime.min.replace(tzinfo=timezone.utc)
        f_end = _as_utc(date_to) if date_to else datetime.max.replace(tzinfo=timezone.utc)
        period_orders = [o for o in qualifying if f_start <= _as_utc(o.CreatedAtUtc) <= f_end]
    else:
        period_orders = [o for o in qualifying if sel_start <= _as_utc(o.CreatedAtUtc) < sel_end]

    sel_orders = [o for o in qualifying if sel_start <= _as_utc(o.CreatedAtUtc) < sel_end]
    prev_orders = [o for o in qualifying if prev_start <= _as_utc(o.CreatedAtUtc) < prev_end]

    cur_spend = _quantize(sum((o.GrandTotal for o in sel_orders), Decimal("0.00")))
    prev_spend = _quantize(sum((o.GrandTotal for o in prev_orders), Decimal("0.00")))
    sel_avg = _quantize(cur_spend / len(sel_orders)) if sel_orders else Decimal("0.00")

    category_totals: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))
    category_counts: dict[str, int] = defaultdict(int)
    for o in period_orders:
        for item in o.items:
            cat_name = item.product.category.CategoryName if item.product and item.product.category else "Other"
            category_totals[cat_name] += item.LineTotal
            category_counts[cat_name] += item.Quantity

    category_breakdown = sorted(
        [
            CategorySpendingItem(
                category_name=cat,
                total_spend=_quantize(amt),
                item_count=category_counts[cat],
            )
            for cat, amt in category_totals.items()
        ],
        key=lambda c: c.total_spend,
        reverse=True,
    )

    order_items = [
        OrderSpendingItem(
            order_id=o.OrderId,
            order_reference=o.OrderReference,
            store_id=o.StoreId,
            store_name=o.store.StoreName,
            status=o.Status,
            currency_code=o.CurrencyCode,
            subtotal=o.Subtotal,
            tax_total=o.TaxTotal,
            grand_total=o.GrandTotal,
            item_count=sum(i.Quantity for i in o.items),
            created_at_utc=_as_utc(o.CreatedAtUtc),
        )
        for o in period_orders
    ]

    return MonthlySpendingResponse(
        currency_code=settings.ORDER_CURRENCY,
        timezone=tz_name,
        excludes_cancelled=True,
        selected_year=sel_year,
        selected_month=sel_month,
        current_month_spend=cur_spend,
        previous_month_spend=prev_spend,
        month_over_month_change_pct=_compute_pct_change(cur_spend, prev_spend),
        selected_month_order_count=len(sel_orders),
        selected_month_average_order_value=sel_avg,
        monthly_breakdown=monthly_breakdown,
        category_breakdown=category_breakdown,
        orders=order_items,
    )
