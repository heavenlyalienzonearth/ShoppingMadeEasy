from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models import User
from app.schemas.store import (
    CategoryResponse,
    NearbyStoresResponse,
    ProductResponse,
    ProductStoreComparisonResponse,
    StoreInventoryItemResponse,
    StoreResponse,
)
from app.services import store_service

router = APIRouter(tags=["Stores & Catalogue"])


@router.get("/stores", response_model=list[StoreResponse])
def list_stores(
    search: str | None = Query(default=None),
    city: str | None = Query(default=None),
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[StoreResponse]:
    return store_service.list_stores(db, search=search, city=city)


@router.get("/stores/{store_id}", response_model=StoreResponse)
def get_store(
    store_id: int,
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StoreResponse:
    return store_service.get_store(db, store_id)


@router.get("/categories", response_model=list[CategoryResponse])
def list_categories(
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CategoryResponse]:
    return store_service.list_categories(db)


@router.get("/products", response_model=list[ProductResponse])
def list_products(
    search: str | None = Query(default=None),
    category_id: int | None = Query(default=None),
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ProductResponse]:
    return store_service.list_products(db, search=search, category_id=category_id)


@router.get("/stores/{store_id}/inventory", response_model=list[StoreInventoryItemResponse])
def get_store_inventory(
    store_id: int,
    search: str | None = Query(default=None),
    category_id: int | None = Query(default=None),
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> list[StoreInventoryItemResponse]:
    return store_service.get_store_inventory(
        db, store_id=store_id, settings=settings, search=search, category_id=category_id
    )


@router.get("/products/{product_id}/nearby-stores", response_model=NearbyStoresResponse)
def get_nearby_stores(
    product_id: int,
    reference_store_id: int | None = Query(default=None),
    latitude: float | None = Query(default=None, ge=-90.0, le=90.0),
    longitude: float | None = Query(default=None, ge=-180.0, le=180.0),
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> NearbyStoresResponse:
    return store_service.find_nearby_stores_with_product(
        db,
        product_id=product_id,
        settings=settings,
        reference_store_id=reference_store_id,
        latitude=latitude,
        longitude=longitude,
    )


@router.get("/products/{product_id}/compare-stores", response_model=ProductStoreComparisonResponse)
def compare_product_stores(
    product_id: int,
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ProductStoreComparisonResponse:
    return store_service.compare_product_across_stores(db, product_id=product_id, settings=settings)
