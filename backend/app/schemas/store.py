from __future__ import annotations

from decimal import Decimal
from pydantic import BaseModel


class StoreResponse(BaseModel):
    store_id: int
    store_name: str
    address: str
    area: str
    city: str
    opening_hours: str | None
    description: str | None
    latitude: Decimal | None
    longitude: Decimal | None
    pickup_reward_pct: Decimal = Decimal("1.00")
    is_active: bool


class CategoryResponse(BaseModel):
    category_id: int
    category_name: str
    description: str | None


class ProductResponse(BaseModel):
    product_id: int
    product_name: str
    description: str | None
    category_id: int
    category_name: str
    unit_of_measure: str
    image_reference: str | None
    is_active: bool


class StoreInventoryItemResponse(BaseModel):
    store_inventory_id: int
    store_id: int
    product_id: int
    product_name: str
    description: str | None
    category_id: int
    category_name: str
    unit_of_measure: str
    image_reference: str | None
    available_quantity: int
    unit_price: Decimal
    is_available: bool
    currency_code: str


class NearbyStoreSuggestionResponse(BaseModel):
    store_id: int
    store_name: str
    address: str
    area: str
    city: str
    opening_hours: str | None
    distance_value: float
    distance_unit: str
    is_distance_estimate: bool = True
    available_quantity: int
    unit_price: Decimal
    currency_code: str


class NearbyStoresResponse(BaseModel):
    product_id: int
    product_name: str
    reference_store_id: int | None
    search_enabled: bool
    max_radius_km: float
    distance_unit: str
    inventory_disclaimer: str
    suggestions: list[NearbyStoreSuggestionResponse]
