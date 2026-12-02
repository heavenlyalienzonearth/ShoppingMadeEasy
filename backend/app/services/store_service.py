from __future__ import annotations

import math
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, joinedload

from app.core.config import Settings
from app.core.exceptions import NotFoundError
from app.models import Product, ProductCategory, Store, StoreInventory
from app.schemas.store import (
    CategoryResponse,
    NearbyStoreSuggestionResponse,
    NearbyStoresResponse,
    ProductResponse,
    ProductStoreComparisonResponse,
    StoreInventoryItemResponse,
    StorePriceComparisonItem,
    StoreResponse,
)

SAMPLE_INVENTORY_DISCLAIMER = (
    "Availability and prices are based on sample store inventory data and are estimates only; "
    "live retailer POS stock is not guaranteed."
)


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculate great-circle distance in kilometres using Haversine formula."""
    earth_radius_km = 6371.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return earth_radius_km * c


def _has_valid_coordinates(lat: object, lng: object) -> bool:
    if lat is None or lng is None:
        return False
    lat_f = float(lat)
    lng_f = float(lng)
    return -90.0 <= lat_f <= 90.0 and -180.0 <= lng_f <= 180.0


def list_stores(db: Session, search: str | None = None, city: str | None = None) -> list[StoreResponse]:
    stmt = select(Store).where(Store.IsActive == True).order_by(Store.StoreName)  # noqa: E712
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(Store.StoreName.ilike(pattern), Store.Area.ilike(pattern), Store.Address.ilike(pattern))
        )
    if city:
        stmt = stmt.where(Store.City.ilike(f"%{city.strip()}%"))

    stores = db.scalars(stmt).all()
    return [
        StoreResponse(
            store_id=s.StoreId,
            store_name=s.StoreName,
            address=s.Address,
            area=s.Area,
            city=s.City,
            opening_hours=s.OpeningHours,
            description=s.Description,
            latitude=s.Latitude,
            longitude=s.Longitude,
            pickup_reward_pct=s.PickupRewardPct,
            supplier_name=s.SupplierName,
            supplier_email=s.SupplierEmail,
            is_active=s.IsActive,
        )
        for s in stores
    ]


def get_store(db: Session, store_id: int) -> StoreResponse:
    s = db.scalar(select(Store).where(Store.StoreId == store_id, Store.IsActive == True))  # noqa: E712
    if not s:
        raise NotFoundError("Store not found.", code="STORE_NOT_FOUND")
    return StoreResponse(
        store_id=s.StoreId,
        store_name=s.StoreName,
        address=s.Address,
        area=s.Area,
        city=s.City,
        opening_hours=s.OpeningHours,
        description=s.Description,
        latitude=s.Latitude,
        longitude=s.Longitude,
        pickup_reward_pct=s.PickupRewardPct,
        supplier_name=s.SupplierName,
        supplier_email=s.SupplierEmail,
        is_active=s.IsActive,
    )


def list_categories(db: Session) -> list[CategoryResponse]:
    rows = db.scalars(
        select(ProductCategory).where(ProductCategory.IsActive == True).order_by(ProductCategory.CategoryName)  # noqa: E712
    ).all()
    return [
        CategoryResponse(
            category_id=c.CategoryId,
            category_name=c.CategoryName,
            description=c.Description,
        )
        for c in rows
    ]


def list_products(
    db: Session, search: str | None = None, category_id: int | None = None
) -> list[ProductResponse]:
    stmt = (
        select(Product)
        .options(joinedload(Product.category))
        .where(Product.IsActive == True)  # noqa: E712
        .order_by(Product.ProductType, Product.ProductName, Product.BrandName, Product.ProductId)
    )
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Product.ProductName.ilike(pattern),
                Product.ProductType.ilike(pattern),
                Product.BrandName.ilike(pattern),
                Product.Description.ilike(pattern),
            )
        )
    if category_id is not None:
        stmt = stmt.where(Product.CategoryId == category_id)

    products = db.scalars(stmt).all()
    return [
        ProductResponse(
            product_id=p.ProductId,
            product_name=p.ProductName,
            product_type=p.ProductType or p.ProductName,
            brand_name=p.BrandName,
            description=p.Description,
            category_id=p.CategoryId,
            category_name=p.category.CategoryName,
            unit_of_measure=p.UnitOfMeasure,
            image_reference=p.ImageReference,
            is_seasonal=p.IsSeasonal,
            is_active=p.IsActive,
        )
        for p in products
    ]


def get_store_inventory(
    db: Session,
    store_id: int,
    settings: Settings,
    search: str | None = None,
    category_id: int | None = None,
) -> list[StoreInventoryItemResponse]:
    get_store(db, store_id)
    stmt = (
        select(StoreInventory)
        .join(Product, StoreInventory.ProductId == Product.ProductId)
        .join(ProductCategory, Product.CategoryId == ProductCategory.CategoryId)
        .options(joinedload(StoreInventory.product).joinedload(Product.category))
        .where(StoreInventory.StoreId == store_id, Product.IsActive == True)  # noqa: E712
        .order_by(Product.ProductType, Product.ProductName, Product.BrandName, Product.ProductId)
    )
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Product.ProductName.ilike(pattern),
                Product.ProductType.ilike(pattern),
                Product.BrandName.ilike(pattern),
                Product.Description.ilike(pattern),
            )
        )
    if category_id is not None:
        stmt = stmt.where(Product.CategoryId == category_id)

    rows = db.scalars(stmt).all()
    min_qty = settings.INVENTORY_MIN_AVAILABLE_QUANTITY
    return [
        StoreInventoryItemResponse(
            store_inventory_id=inv.StoreInventoryId,
            store_id=inv.StoreId,
            product_id=inv.ProductId,
            product_name=inv.product.ProductName,
            product_type=inv.product.ProductType or inv.product.ProductName,
            brand_name=inv.product.BrandName,
            description=inv.product.Description,
            category_id=inv.product.CategoryId,
            category_name=inv.product.category.CategoryName,
            unit_of_measure=inv.product.UnitOfMeasure,
            image_reference=inv.product.ImageReference,
            available_quantity=inv.AvailableQuantity,
            unit_price=inv.UnitPrice,
            is_available=inv.AvailableQuantity >= min_qty,
            is_seasonal=inv.product.IsSeasonal,
            is_daily_item=inv.IsDailyItem,
            min_stock_threshold=inv.MinStockThreshold,
            auto_reorder_quantity=inv.AutoReorderQuantity,
            currency_code=settings.ORDER_CURRENCY,
        )
        for inv in rows
    ]


def find_nearby_stores_with_product(
    db: Session,
    product_id: int,
    settings: Settings,
    reference_store_id: int | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
) -> NearbyStoresResponse:
    product = db.scalar(select(Product).where(Product.ProductId == product_id, Product.IsActive == True))  # noqa: E712
    if not product:
        raise NotFoundError("Product not found.", code="PRODUCT_NOT_FOUND")

    if not settings.NEARBY_STORE_SEARCH_ENABLED:
        return NearbyStoresResponse(
            product_id=product.ProductId,
            product_name=product.ProductName,
            reference_store_id=reference_store_id,
            search_enabled=False,
            max_radius_km=settings.NEARBY_STORE_SEARCH_RADIUS_KM,
            distance_unit=settings.STORE_DISTANCE_UNIT,
            inventory_disclaimer=SAMPLE_INVENTORY_DISCLAIMER,
            suggestions=[],
        )

    ref_lat: float | None = None
    ref_lng: float | None = None

    if latitude is not None and longitude is not None and _has_valid_coordinates(latitude, longitude):
        ref_lat, ref_lng = latitude, longitude
    elif reference_store_id is not None:
        ref_store = db.scalar(
            select(Store).where(Store.StoreId == reference_store_id, Store.IsActive == True)  # noqa: E712
        )
        if not ref_store:
            raise NotFoundError("Reference store not found.", code="STORE_NOT_FOUND")
        if _has_valid_coordinates(ref_store.Latitude, ref_store.Longitude):
            ref_lat = float(ref_store.Latitude)
            ref_lng = float(ref_store.Longitude)
    else:
        ref_lat = settings.NEARBY_DEFAULT_REFERENCE_LAT
        ref_lng = settings.NEARBY_DEFAULT_REFERENCE_LNG

    if ref_lat is None or ref_lng is None:
        return NearbyStoresResponse(
            product_id=product.ProductId,
            product_name=product.ProductName,
            reference_store_id=reference_store_id,
            search_enabled=True,
            max_radius_km=settings.NEARBY_STORE_SEARCH_RADIUS_KM,
            distance_unit=settings.STORE_DISTANCE_UNIT,
            inventory_disclaimer=SAMPLE_INVENTORY_DISCLAIMER,
            suggestions=[],
        )

    stmt = (
        select(StoreInventory)
        .join(Store, StoreInventory.StoreId == Store.StoreId)
        .options(joinedload(StoreInventory.store))
        .where(
            StoreInventory.ProductId == product_id,
            StoreInventory.AvailableQuantity >= settings.INVENTORY_MIN_AVAILABLE_QUANTITY,
            Store.IsActive == True,  # noqa: E712
        )
    )
    if reference_store_id is not None:
        stmt = stmt.where(Store.StoreId != reference_store_id)

    candidates = db.scalars(stmt).all()
    suggestions_with_dist: list[tuple[float, NearbyStoreSuggestionResponse]] = []

    for inv in candidates:
        store = inv.store
        if not _has_valid_coordinates(store.Latitude, store.Longitude):
            continue
        dist_km = _haversine_km(ref_lat, ref_lng, float(store.Latitude), float(store.Longitude))
        if dist_km <= settings.NEARBY_STORE_SEARCH_RADIUS_KM:
            distance_value = (
                round(dist_km * 1000.0, 0)
                if settings.STORE_DISTANCE_UNIT == "m"
                else round(dist_km, 2)
            )
            suggestions_with_dist.append(
                (
                    dist_km,
                    NearbyStoreSuggestionResponse(
                        store_id=store.StoreId,
                        store_name=store.StoreName,
                        address=store.Address,
                        area=store.Area,
                        city=store.City,
                        opening_hours=store.OpeningHours,
                        distance_value=distance_value,
                        distance_unit=settings.STORE_DISTANCE_UNIT,
                        is_distance_estimate=True,
                        available_quantity=inv.AvailableQuantity,
                        unit_price=inv.UnitPrice,
                        currency_code=settings.ORDER_CURRENCY,
                    ),
                )
            )

    suggestions_with_dist.sort(key=lambda pair: pair[0])
    limited = [item for _, item in suggestions_with_dist[: settings.NEARBY_STORE_MAX_RESULTS]]

    return NearbyStoresResponse(
        product_id=product.ProductId,
        product_name=product.ProductName,
        reference_store_id=reference_store_id,
        search_enabled=True,
        max_radius_km=settings.NEARBY_STORE_SEARCH_RADIUS_KM,
        distance_unit=settings.STORE_DISTANCE_UNIT,
        inventory_disclaimer=SAMPLE_INVENTORY_DISCLAIMER,
        suggestions=limited,
    )


def compare_product_across_stores(
    db: Session,
    product_id: int,
    settings: Settings,
) -> ProductStoreComparisonResponse:
    product = db.scalar(
        select(Product)
        .options(joinedload(Product.category))
        .where(Product.ProductId == product_id, Product.IsActive == True)  # noqa: E712
    )
    if not product:
        raise NotFoundError("Product not found.", code="PRODUCT_NOT_FOUND")

    inv_rows = db.scalars(
        select(StoreInventory)
        .join(Store, StoreInventory.StoreId == Store.StoreId)
        .options(joinedload(StoreInventory.store))
        .where(StoreInventory.ProductId == product_id, Store.IsActive == True)  # noqa: E712
        .order_by(StoreInventory.UnitPrice.asc(), Store.StoreName.asc())
    ).all()

    min_qty = settings.INVENTORY_MIN_AVAILABLE_QUANTITY
    in_stock_prices = [inv.UnitPrice for inv in inv_rows if inv.AvailableQuantity >= min_qty]
    best_price = min(in_stock_prices) if in_stock_prices else None

    stores_list = [
        StorePriceComparisonItem(
            store_id=inv.store.StoreId,
            store_name=inv.store.StoreName,
            area=inv.store.Area,
            city=inv.store.City,
            address=inv.store.Address,
            unit_price=inv.UnitPrice,
            currency_code=settings.ORDER_CURRENCY,
            available_quantity=inv.AvailableQuantity,
            is_available=inv.AvailableQuantity >= min_qty,
            pickup_reward_pct=inv.store.PickupRewardPct,
            is_best_price=(
                best_price is not None
                and inv.AvailableQuantity >= min_qty
                and inv.UnitPrice == best_price
            ),
        )
        for inv in inv_rows
    ]

    return ProductStoreComparisonResponse(
        product_id=product.ProductId,
        product_name=product.ProductName,
        unit_of_measure=product.UnitOfMeasure,
        category_name=product.category.CategoryName,
        stores=stores_list,
    )
