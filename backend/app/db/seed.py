from __future__ import annotations

from decimal import Decimal
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.logging import configure_logging
from app.core.security import hash_password
from app.db.session import get_session_factory
from app.models import Product, ProductCategory, Store, StoreInventory, User

logger = logging.getLogger(__name__)

SEED_CATEGORIES = [
    ("Fresh Produce", "Fruits, vegetables, and fresh herbs"),
    ("Dairy & Eggs", "Milk, curd, paneer, butter, and farm eggs"),
    ("Grains & Staples", "Rice, atta, lentils, and cooking oils"),
    ("Bakery & Breakfast", "Breads, oats, cereals, and spreads"),
    ("Beverages", "Coffee, tea, juices, and sparkling water"),
    ("Snacks & Pantry", "Nuts, biscuits, spices, and condiments"),
]

# Coordinates around Indiranagar / Ulsoor / Koramangala (Bengaluru)
# Distances from FreshMart Indiranagar (12.9784, 77.6408):
# - GreenBasket Ulsoor: ~1.45 km (within 2 km)
# - DailyHarvest Domlur: ~1.15 km (within 2 km)
# - UrbanPantry Koramangala: ~4.60 km (outside 2 km)
# - MetroFresh Whitefield: ~11.8 km (outside 2 km)
SEED_STORES = [
    {
        "StoreName": "FreshMart Indiranagar",
        "Address": "100 Feet Road, HAL 2nd Stage",
        "Area": "Indiranagar",
        "City": "Bengaluru",
        "OpeningHours": "07:00 AM - 10:30 PM",
        "Description": "Flagship neighbourhood supermarket with fresh produce and daily staples.",
        "Latitude": Decimal("12.978400"),
        "Longitude": Decimal("77.640800"),
    },
    {
        "StoreName": "DailyHarvest Domlur",
        "Address": "1st Main Road, Domlur Layout",
        "Area": "Domlur",
        "City": "Bengaluru",
        "OpeningHours": "07:30 AM - 10:00 PM",
        "Description": "Compact express grocer specializing in organic produce and dairy.",
        "Latitude": Decimal("12.968800"),
        "Longitude": Decimal("77.637500"),
    },
    {
        "StoreName": "GreenBasket Ulsoor",
        "Address": "CMH Road, Near Ulsoor Lake",
        "Area": "Ulsoor",
        "City": "Bengaluru",
        "OpeningHours": "08:00 AM - 10:00 PM",
        "Description": "Full-aisle grocery store with artisanal bakery and beverages.",
        "Latitude": Decimal("12.981200"),
        "Longitude": Decimal("77.627800"),
    },
    {
        "StoreName": "UrbanPantry Koramangala",
        "Address": "80 Feet Road, 4th Block",
        "Area": "Koramangala",
        "City": "Bengaluru",
        "OpeningHours": "07:00 AM - 11:00 PM",
        "Description": "Large-format pantry and gourmet grocery hub.",
        "Latitude": Decimal("12.938900"),
        "Longitude": Decimal("77.626600"),
    },
    {
        "StoreName": "MetroFresh Whitefield",
        "Address": "ITPL Main Road, Brookefield",
        "Area": "Whitefield",
        "City": "Bengaluru",
        "OpeningHours": "08:00 AM - 10:30 PM",
        "Description": "Suburban hyper-grocer with bulk staples and household essentials.",
        "Latitude": Decimal("12.969800"),
        "Longitude": Decimal("77.749900"),
    },
]

SEED_PRODUCTS = [
    ("Organic Baby Spinach", "Tender washed spinach leaves", "Fresh Produce", "250 g", "https://images.unsplash.com/photo-1576045057995-568f588f82fb?w=400"),
    ("Hass Avocados", "Ripe imported avocados", "Fresh Produce", "2 pcs", "https://images.unsplash.com/photo-1523049673857-eb18f1d7b578?w=400"),
    ("Red Roma Tomatoes", "Vine-ripened cooking tomatoes", "Fresh Produce", "1 kg", "https://images.unsplash.com/photo-1546470427-e26264be0b11?w=400"),
    ("A2 Farm Fresh Milk", "Pasteurized whole cow milk", "Dairy & Eggs", "1 L", "https://images.unsplash.com/photo-1563636619-e9143da7973b?w=400"),
    ("Malai Paneer", "Soft fresh cottage cheese block", "Dairy & Eggs", "200 g", "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=400"),
    ("Free-Range Brown Eggs", "Pack of 6 farm eggs", "Dairy & Eggs", "6 pcs", "https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?w=400"),
    ("Aged Basmati Rice", "Extra-long grain aromatic rice", "Grains & Staples", "5 kg", "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Cold-Pressed Groundnut Oil", "Unrefined wood-pressed cooking oil", "Grains & Staples", "1 L", "https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?w=400"),
    ("Whole Wheat Chakki Atta", "Stone-ground whole wheat flour", "Grains & Staples", "5 kg", "https://images.unsplash.com/photo-1509440159596-0249088772ff?w=400"),
    ("Sourdough Country Loaf", "Slow-fermented artisan bread", "Bakery & Breakfast", "400 g", "https://images.unsplash.com/photo-1585478259715-876acc5be8eb?w=400"),
    ("Rolled Oats", "100% wholegrain breakfast oats", "Bakery & Breakfast", "1 kg", "https://images.unsplash.com/photo-1517673132405-a56a62b18caf?w=400"),
    ("Filter Coffee Roast", "80:20 Arabica chicory blend", "Beverages", "250 g", "https://images.unsplash.com/photo-1559056199-641a0ac8b55e?w=400"),
    ("Cold-Pressed Valencia Orange Juice", "No added sugar fresh juice", "Beverages", "1 L", "https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?w=400"),
    ("Roasted California Almonds", "Lightly salted crunchy almonds", "Snacks & Pantry", "200 g", "https://images.unsplash.com/photo-1508061253366-f7da158b6d46?w=400"),
]

# Intentional stock matrix: (StoreName, ProductName) -> (qty, price)
# Notice FreshMart Indiranagar has 0 stock for Hass Avocados, Sourdough Country Loaf, and Filter Coffee Roast,
# which ARE stocked at DailyHarvest Domlur and/or GreenBasket Ulsoor (within 2 km) as well as further stores.
def _build_inventory_row(store_name: str, product_name: str, base_idx: int) -> tuple[int, Decimal]:
    base_prices = {
        "Organic Baby Spinach": Decimal("65.00"),
        "Hass Avocados": Decimal("240.00"),
        "Red Roma Tomatoes": Decimal("48.00"),
        "A2 Farm Fresh Milk": Decimal("85.00"),
        "Malai Paneer": Decimal("110.00"),
        "Free-Range Brown Eggs": Decimal("92.00"),
        "Aged Basmati Rice": Decimal("620.00"),
        "Cold-Pressed Groundnut Oil": Decimal("340.00"),
        "Whole Wheat Chakki Atta": Decimal("285.00"),
        "Sourdough Country Loaf": Decimal("165.00"),
        "Rolled Oats": Decimal("195.00"),
        "Filter Coffee Roast": Decimal("210.00"),
        "Cold-Pressed Valencia Orange Juice": Decimal("180.00"),
        "Roasted California Almonds": Decimal("290.00"),
    }
    price = base_prices[product_name]

    out_of_stock = {
        ("FreshMart Indiranagar", "Hass Avocados"),
        ("FreshMart Indiranagar", "Sourdough Country Loaf"),
        ("FreshMart Indiranagar", "Filter Coffee Roast"),
        ("DailyHarvest Domlur", "Aged Basmati Rice"),
        ("DailyHarvest Domlur", "Sourdough Country Loaf"),
        ("GreenBasket Ulsoor", "Organic Baby Spinach"),
    }
    if (store_name, product_name) in out_of_stock:
        return 0, price

    # Slight realistic price variation across stores
    if store_name == "DailyHarvest Domlur":
        price = price + Decimal("5.00")
    elif store_name == "UrbanPantry Koramangala":
        price = max(Decimal("10.00"), price - Decimal("4.00"))

    qty = 18 + ((base_idx * 7) % 25)
    return qty, price


def seed_database(db: Session) -> dict[str, int]:
    """Idempotently seed categories, stores, products, store inventory, and store owners."""
    created_counts = {"categories": 0, "stores": 0, "products": 0, "inventory": 0, "store_owners": 0}

    category_map: dict[str, ProductCategory] = {}
    for name, desc in SEED_CATEGORIES:
        cat = db.scalar(select(ProductCategory).where(ProductCategory.CategoryName == name))
        if not cat:
            cat = ProductCategory(CategoryName=name, Description=desc, IsActive=True)
            db.add(cat)
            db.flush()
            created_counts["categories"] += 1
        category_map[name] = cat

    store_map: dict[str, Store] = {}
    for store_data in SEED_STORES:
        store = db.scalar(select(Store).where(Store.StoreName == store_data["StoreName"]))
        if not store:
            store = Store(**store_data, IsActive=True)
            db.add(store)
            db.flush()
            created_counts["stores"] += 1
        store_map[store.StoreName] = store

    product_map: dict[str, Product] = {}
    for name, desc, cat_name, unit, img in SEED_PRODUCTS:
        prod = db.scalar(select(Product).where(Product.ProductName == name))
        if not prod:
            prod = Product(
                ProductName=name,
                Description=desc,
                CategoryId=category_map[cat_name].CategoryId,
                UnitOfMeasure=unit,
                ImageReference=img,
                IsActive=True,
            )
            db.add(prod)
            db.flush()
            created_counts["products"] += 1
        product_map[name] = prod

    idx = 0
    for store_name, store in store_map.items():
        for prod_name, prod in product_map.items():
            idx += 1
            inv = db.scalar(
                select(StoreInventory).where(
                    StoreInventory.StoreId == store.StoreId,
                    StoreInventory.ProductId == prod.ProductId,
                )
            )
            if not inv:
                qty, price = _build_inventory_row(store_name, prod_name, idx)
                inv = StoreInventory(
                    StoreId=store.StoreId,
                    ProductId=prod.ProductId,
                    AvailableQuantity=qty,
                    UnitPrice=price,
                )
                db.add(inv)
                created_counts["inventory"] += 1

    store_owner_accounts = [
        ("FreshMart Indiranagar", "Indiranagar Store Manager", "owner.indiranagar@freshcart.example.com"),
        ("DailyHarvest Domlur", "Domlur Store Manager", "owner.domlur@freshcart.example.com"),
        ("GreenBasket Ulsoor", "Ulsoor Store Manager", "owner.ulsoor@freshcart.example.com"),
        ("UrbanPantry Koramangala", "Koramangala Store Manager", "owner.koramangala@freshcart.example.com"),
        ("MetroFresh Whitefield", "Whitefield Store Manager", "owner.whitefield@freshcart.example.com"),
    ]
    for store_name, full_name, email in store_owner_accounts:
        store = store_map.get(store_name)
        if not store:
            continue
        existing_owner = db.scalar(select(User).where(User.Email == email))
        if not existing_owner:
            owner = User(
                FullName=full_name,
                Email=email,
                PasswordHash=hash_password("StoreOwner1234!"),
                Role="store_owner",
                StoreId=store.StoreId,
                Timezone="Asia/Kolkata",
                IsActive=True,
            )
            db.add(owner)
            created_counts["store_owners"] += 1

    db.commit()
    return created_counts


def main() -> None:
    configure_logging()
    session_factory = get_session_factory()
    with session_factory() as db:
        counts = seed_database(db)
        logger.info("Database seed completed: %s", counts)


if __name__ == "__main__":
    main()
