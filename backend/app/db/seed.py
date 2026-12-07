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
    # (ProductName, ProductType, BrandName, Description, CategoryName, UnitOfMeasure, BasePrice, ImageReference)
    # Spinach
    ("Organic Baby Spinach", "Spinach", "GreenValley", "Tender washed spinach leaves", "Fresh Produce", "250 g", Decimal("65.00"), "https://images.unsplash.com/photo-1576045057995-568f588f82fb?w=400"),
    ("Organic Baby Spinach", "Spinach", "GreenValley", "Tender washed spinach leaves", "Fresh Produce", "500 g", Decimal("120.00"), "https://images.unsplash.com/photo-1576045057995-568f588f82fb?w=400"),
    ("Organic Baby Spinach", "Spinach", "NaturesHarvest", "Hydroponic baby spinach", "Fresh Produce", "250 g", Decimal("74.00"), "https://images.unsplash.com/photo-1576045057995-568f588f82fb?w=400"),
    ("Organic Baby Spinach", "Spinach", "NaturesHarvest", "Hydroponic baby spinach", "Fresh Produce", "500 g", Decimal("138.00"), "https://images.unsplash.com/photo-1576045057995-568f588f82fb?w=400"),

    # Avocados
    ("Hass Avocados", "Avocados", "Coorg Orchards", "Ripe farm-grown avocados", "Fresh Produce", "2 pcs", Decimal("240.00"), "https://images.unsplash.com/photo-1523049673857-eb18f1d7b578?w=400"),
    ("Hass Avocados", "Avocados", "Coorg Orchards", "Ripe farm-grown avocados", "Fresh Produce", "4 pcs", Decimal("455.00"), "https://images.unsplash.com/photo-1523049673857-eb18f1d7b578?w=400"),
    ("Hass Avocados", "Avocados", "Nilgiri Farms", "Handpicked creamy avocados", "Fresh Produce", "2 pcs", Decimal("265.00"), "https://images.unsplash.com/photo-1523049673857-eb18f1d7b578?w=400"),

    # Tomatoes
    ("Red Roma Tomatoes", "Tomatoes", "Kaveri Farms", "Vine-ripened cooking tomatoes", "Fresh Produce", "500 g", Decimal("28.00"), "https://images.unsplash.com/photo-1546470427-e26264be0b11?w=400"),
    ("Red Roma Tomatoes", "Tomatoes", "Kaveri Farms", "Vine-ripened cooking tomatoes", "Fresh Produce", "1 kg", Decimal("48.00"), "https://images.unsplash.com/photo-1546470427-e26264be0b11?w=400"),
    ("Red Roma Tomatoes", "Tomatoes", "Kaveri Farms", "Vine-ripened cooking tomatoes", "Fresh Produce", "2 kg", Decimal("90.00"), "https://images.unsplash.com/photo-1546470427-e26264be0b11?w=400"),
    ("Red Roma Tomatoes", "Tomatoes", "Deccan Gold", "Organic country tomatoes", "Fresh Produce", "500 g", Decimal("34.00"), "https://images.unsplash.com/photo-1546470427-e26264be0b11?w=400"),
    ("Red Roma Tomatoes", "Tomatoes", "Deccan Gold", "Organic country tomatoes", "Fresh Produce", "1 kg", Decimal("62.00"), "https://images.unsplash.com/photo-1546470427-e26264be0b11?w=400"),

    # Milk - Multiple Brands & Weights
    ("A2 Farm Fresh Milk", "Milk", "Akshayakalpa", "Pasteurized whole cow milk", "Dairy & Eggs", "500 ml", Decimal("45.00"), "https://images.unsplash.com/photo-1563636619-e9143da7973b?w=400"),
    ("A2 Farm Fresh Milk", "Milk", "Akshayakalpa", "Pasteurized whole cow milk", "Dairy & Eggs", "1 L", Decimal("85.00"), "https://images.unsplash.com/photo-1563636619-e9143da7973b?w=400"),
    ("A2 Farm Fresh Milk", "Milk", "Nandini", "Fresh toned daily milk", "Dairy & Eggs", "500 ml", Decimal("28.00"), "https://images.unsplash.com/photo-1563636619-e9143da7973b?w=400"),
    ("A2 Farm Fresh Milk", "Milk", "Nandini", "Fresh toned daily milk", "Dairy & Eggs", "1 L", Decimal("54.00"), "https://images.unsplash.com/photo-1563636619-e9143da7973b?w=400"),
    ("A2 Farm Fresh Milk", "Milk", "Amul", "Taaza homogenized milk", "Dairy & Eggs", "500 ml", Decimal("34.00"), "https://images.unsplash.com/photo-1563636619-e9143da7973b?w=400"),
    ("A2 Farm Fresh Milk", "Milk", "Amul", "Taaza homogenized milk", "Dairy & Eggs", "1 L", Decimal("66.00"), "https://images.unsplash.com/photo-1563636619-e9143da7973b?w=400"),
    ("A2 Farm Fresh Milk", "Milk", "Milky Mist", "Farm fresh standardized milk", "Dairy & Eggs", "500 ml", Decimal("38.00"), "https://images.unsplash.com/photo-1563636619-e9143da7973b?w=400"),
    ("A2 Farm Fresh Milk", "Milk", "Milky Mist", "Farm fresh standardized milk", "Dairy & Eggs", "1 L", Decimal("74.00"), "https://images.unsplash.com/photo-1563636619-e9143da7973b?w=400"),

    # Paneer - Multiple Brands & Weights
    ("Malai Paneer", "Paneer", "Himalaya", "Fresh artisanal malai paneer", "Dairy & Eggs", "100 gms", Decimal("62.00"), "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=400"),
    ("Malai Paneer", "Paneer", "MuskMilon", "Rich farm-fresh malai paneer", "Dairy & Eggs", "250 gms", Decimal("135.00"), "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=400"),
    ("Malai Paneer", "Paneer", "Amul", "Soft fresh cottage cheese block", "Dairy & Eggs", "200 g", Decimal("110.00"), "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=400"),
    ("Malai Paneer", "Paneer", "Amul", "Soft fresh cottage cheese block", "Dairy & Eggs", "500 g", Decimal("255.00"), "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=400"),
    ("Malai Paneer", "Paneer", "Nandini", "Soft fresh cottage cheese block", "Dairy & Eggs", "200 g", Decimal("95.00"), "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=400"),
    ("Malai Paneer", "Paneer", "Nandini", "Soft fresh cottage cheese block", "Dairy & Eggs", "500 g", Decimal("225.00"), "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=400"),
    ("Malai Paneer", "Paneer", "Milky Mist", "Rich creamy malai paneer", "Dairy & Eggs", "200 g", Decimal("118.00"), "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=400"),
    ("Malai Paneer", "Paneer", "Milky Mist", "Rich creamy malai paneer", "Dairy & Eggs", "500 g", Decimal("275.00"), "https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=400"),

    # Eggs
    ("Free-Range Brown Eggs", "Eggs", "Suguna", "Pack of farm eggs", "Dairy & Eggs", "6 pcs", Decimal("92.00"), "https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?w=400"),
    ("Free-Range Brown Eggs", "Eggs", "Suguna", "Pack of farm eggs", "Dairy & Eggs", "12 pcs", Decimal("175.00"), "https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?w=400"),
    ("Free-Range Brown Eggs", "Eggs", "Keggs", "Organic free-range brown eggs", "Dairy & Eggs", "6 pcs", Decimal("108.00"), "https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?w=400"),
    ("Free-Range Brown Eggs", "Eggs", "Keggs", "Organic free-range brown eggs", "Dairy & Eggs", "12 pcs", Decimal("205.00"), "https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?w=400"),

    # Rice - Himalaya, Kodagu, Tamil (500 gm, 1 kg, 2 kg, 5 kg, 10 kg, 25 kg) with distinct prices
    ("Aged Basmati Rice", "Rice", "Himalaya", "Premium Himalayan aromatic rice", "Grains & Staples", "500 gm", Decimal("92.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Himalaya", "Premium Himalayan aromatic rice", "Grains & Staples", "1 kg", Decimal("172.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Himalaya", "Premium Himalayan aromatic rice", "Grains & Staples", "2 kg", Decimal("330.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Himalaya", "Premium Himalayan aromatic rice", "Grains & Staples", "5 kg", Decimal("785.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Himalaya", "Premium Himalayan aromatic rice", "Grains & Staples", "10 kg", Decimal("1520.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Himalaya", "Premium Himalayan aromatic rice", "Grains & Staples", "25 kg", Decimal("3650.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),

    ("Aged Basmati Rice", "Rice", "Kodagu", "Heritage Coorg specialty rice", "Grains & Staples", "500 gm", Decimal("84.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Kodagu", "Heritage Coorg specialty rice", "Grains & Staples", "1 kg", Decimal("158.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Kodagu", "Heritage Coorg specialty rice", "Grains & Staples", "2 kg", Decimal("304.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Kodagu", "Heritage Coorg specialty rice", "Grains & Staples", "5 kg", Decimal("720.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Kodagu", "Heritage Coorg specialty rice", "Grains & Staples", "10 kg", Decimal("1390.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Kodagu", "Heritage Coorg specialty rice", "Grains & Staples", "25 kg", Decimal("3320.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),

    ("Aged Basmati Rice", "Rice", "Tamil", "Traditional Cauvery delta rice", "Grains & Staples", "500 gm", Decimal("76.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Tamil", "Traditional Cauvery delta rice", "Grains & Staples", "1 kg", Decimal("142.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Tamil", "Traditional Cauvery delta rice", "Grains & Staples", "2 kg", Decimal("274.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Tamil", "Traditional Cauvery delta rice", "Grains & Staples", "5 kg", Decimal("645.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Tamil", "Traditional Cauvery delta rice", "Grains & Staples", "10 kg", Decimal("1240.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),
    ("Aged Basmati Rice", "Rice", "Tamil", "Traditional Cauvery delta rice", "Grains & Staples", "25 kg", Decimal("2980.00"), "https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400"),

    # Groundnut Oil
    ("Cold-Pressed Groundnut Oil", "Groundnut Oil", "Dhara", "Unrefined wood-pressed cooking oil", "Grains & Staples", "500 ml", Decimal("178.00"), "https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?w=400"),
    ("Cold-Pressed Groundnut Oil", "Groundnut Oil", "Dhara", "Unrefined wood-pressed cooking oil", "Grains & Staples", "1 L", Decimal("340.00"), "https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?w=400"),
    ("Cold-Pressed Groundnut Oil", "Groundnut Oil", "24 Mantra", "Organic cold-pressed groundnut oil", "Grains & Staples", "500 ml", Decimal("215.00"), "https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?w=400"),
    ("Cold-Pressed Groundnut Oil", "Groundnut Oil", "24 Mantra", "Organic cold-pressed groundnut oil", "Grains & Staples", "1 L", Decimal("410.00"), "https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?w=400"),

    # Atta
    ("Whole Wheat Chakki Atta", "Atta", "Aashirvaad", "Stone-ground whole wheat flour", "Grains & Staples", "1 kg", Decimal("65.00"), "https://images.unsplash.com/photo-1509440159596-0249088772ff?w=400"),
    ("Whole Wheat Chakki Atta", "Atta", "Aashirvaad", "Stone-ground whole wheat flour", "Grains & Staples", "5 kg", Decimal("285.00"), "https://images.unsplash.com/photo-1509440159596-0249088772ff?w=400"),
    ("Whole Wheat Chakki Atta", "Atta", "Aashirvaad", "Stone-ground whole wheat flour", "Grains & Staples", "10 kg", Decimal("540.00"), "https://images.unsplash.com/photo-1509440159596-0249088772ff?w=400"),
    ("Whole Wheat Chakki Atta", "Atta", "Pillsbury", "Chakki fresh whole wheat flour", "Grains & Staples", "5 kg", Decimal("275.00"), "https://images.unsplash.com/photo-1509440159596-0249088772ff?w=400"),
    ("Whole Wheat Chakki Atta", "Atta", "Pillsbury", "Chakki fresh whole wheat flour", "Grains & Staples", "10 kg", Decimal("520.00"), "https://images.unsplash.com/photo-1509440159596-0249088772ff?w=400"),

    # Bread
    ("Sourdough Country Loaf", "Bread", "Britannia", "Slow-fermented artisan bread", "Bakery & Breakfast", "400 g", Decimal("165.00"), "https://images.unsplash.com/photo-1585478259715-876acc5be8eb?w=400"),
    ("Sourdough Country Loaf", "Bread", "Harvest Gold", "Crusty multigrain sourdough loaf", "Bakery & Breakfast", "400 g", Decimal("145.00"), "https://images.unsplash.com/photo-1585478259715-876acc5be8eb?w=400"),
    ("Sourdough Country Loaf", "Bread", "Harvest Gold", "Crusty multigrain sourdough loaf", "Bakery & Breakfast", "700 g", Decimal("240.00"), "https://images.unsplash.com/photo-1585478259715-876acc5be8eb?w=400"),

    # Oats
    ("Rolled Oats", "Oats", "Quaker", "100% wholegrain breakfast oats", "Bakery & Breakfast", "500 g", Decimal("105.00"), "https://images.unsplash.com/photo-1517673132405-a56a62b18caf?w=400"),
    ("Rolled Oats", "Oats", "Quaker", "100% wholegrain breakfast oats", "Bakery & Breakfast", "1 kg", Decimal("195.00"), "https://images.unsplash.com/photo-1517673132405-a56a62b18caf?w=400"),
    ("Rolled Oats", "Oats", "Saffola", "High-fiber rolled breakfast oats", "Bakery & Breakfast", "500 g", Decimal("115.00"), "https://images.unsplash.com/photo-1517673132405-a56a62b18caf?w=400"),
    ("Rolled Oats", "Oats", "Saffola", "High-fiber rolled breakfast oats", "Bakery & Breakfast", "1 kg", Decimal("210.00"), "https://images.unsplash.com/photo-1517673132405-a56a62b18caf?w=400"),

    # Coffee
    ("Filter Coffee Roast", "Coffee", "Cothas", "80:20 Arabica chicory blend", "Beverages", "250 g", Decimal("210.00"), "https://images.unsplash.com/photo-1559056199-641a0ac8b55e?w=400"),
    ("Filter Coffee Roast", "Coffee", "Cothas", "80:20 Arabica chicory blend", "Beverages", "500 g", Decimal("395.00"), "https://images.unsplash.com/photo-1559056199-641a0ac8b55e?w=400"),
    ("Filter Coffee Roast", "Coffee", "Malabar Roast", "Single-estate Chikmagalur roast", "Beverages", "250 g", Decimal("245.00"), "https://images.unsplash.com/photo-1559056199-641a0ac8b55e?w=400"),
    ("Filter Coffee Roast", "Coffee", "Malabar Roast", "Single-estate Chikmagalur roast", "Beverages", "500 g", Decimal("460.00"), "https://images.unsplash.com/photo-1559056199-641a0ac8b55e?w=400"),

    # Orange Juice
    ("Cold-Pressed Valencia Orange Juice", "Orange Juice", "Tropicana", "No added sugar fresh juice", "Beverages", "500 ml", Decimal("98.00"), "https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?w=400"),
    ("Cold-Pressed Valencia Orange Juice", "Orange Juice", "Tropicana", "No added sugar fresh juice", "Beverages", "1 L", Decimal("180.00"), "https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?w=400"),
    ("Cold-Pressed Valencia Orange Juice", "Orange Juice", "Raw Pressery", "Cold-pressed Valencia orange juice", "Beverages", "500 ml", Decimal("135.00"), "https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?w=400"),
    ("Cold-Pressed Valencia Orange Juice", "Orange Juice", "Raw Pressery", "Cold-pressed Valencia orange juice", "Beverages", "1 L", Decimal("250.00"), "https://images.unsplash.com/photo-1621506289937-a8e4df240d0b?w=400"),

    # Almonds
    ("Roasted California Almonds", "Almonds", "Happilo", "Lightly salted crunchy almonds", "Snacks & Pantry", "200 g", Decimal("290.00"), "https://images.unsplash.com/photo-1508061253366-f7da158b6d46?w=400"),
    ("Roasted California Almonds", "Almonds", "Happilo", "Lightly salted crunchy almonds", "Snacks & Pantry", "500 g", Decimal("680.00"), "https://images.unsplash.com/photo-1508061253366-f7da158b6d46?w=400"),
    ("Roasted California Almonds", "Almonds", "Nutraj", "Premium California roasted almonds", "Snacks & Pantry", "200 g", Decimal("265.00"), "https://images.unsplash.com/photo-1508061253366-f7da158b6d46?w=400"),
    ("Roasted California Almonds", "Almonds", "Nutraj", "Premium California roasted almonds", "Snacks & Pantry", "500 g", Decimal("625.00"), "https://images.unsplash.com/photo-1508061253366-f7da158b6d46?w=400"),
]


# Intentional stock matrix: (StoreName, ProductName) -> (qty, price)
# Notice FreshMart Indiranagar has 0 stock for Hass Avocados, Sourdough Country Loaf, and Filter Coffee Roast,
# which ARE stocked at DailyHarvest Domlur and/or GreenBasket Ulsoor (within 2 km) as well as further stores.
def _build_inventory_row(store_name: str, product_name: str, base_price: Decimal, base_idx: int) -> tuple[int, Decimal]:
    price = base_price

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

    store_gstins = {
        "FreshMart Indiranagar": "29AABCF1001A1Z5",
        "DailyHarvest Domlur": "29AABCD2002B1Z3",
        "GreenBasket Ulsoor": "29AABCG3003C1Z1",
        "UrbanPantry Koramangala": "29AABCU4004D1Z9",
        "MetroFresh Whitefield": "29AABCM5005E1Z7",
    }
    hsn_by_type = {
        "Spinach": "07099990",
        "Avocados": "08044000",
        "Tomatoes": "07020000",
        "Milk": "04011000",
        "Paneer": "04061000",
        "Eggs": "04072100",
        "Rice": "10063020",
        "Groundnut Oil": "15089091",
        "Atta": "11010000",
        "Bread": "19059090",
        "Oats": "11041200",
        "Coffee": "09012190",
        "Orange Juice": "20091900",
        "Almonds": "08021200",
    }

    store_map: dict[str, Store] = {}
    for store_data in SEED_STORES:
        store = db.scalar(select(Store).where(Store.StoreName == store_data["StoreName"]))
        if not store:
            store = Store(**store_data, Gstin=store_gstins.get(store_data["StoreName"]), IsActive=True)
            db.add(store)
            db.flush()
            created_counts["stores"] += 1
        elif not store.Gstin:
            store.Gstin = store_gstins.get(store.StoreName)
        store_map[store.StoreName] = store

    product_entries: list[tuple[str, Decimal, Product]] = []
    for name, prod_type, brand, desc, cat_name, unit, base_price, img in SEED_PRODUCTS:
        prod = db.scalar(
            select(Product).where(
                Product.ProductName == name,
                Product.BrandName == brand,
                Product.UnitOfMeasure == unit,
            )
        )
        if not prod:
            # Upgrade legacy single-brand row if it exists with default FreshCart brand
            legacy = db.scalar(
                select(Product).where(
                    Product.ProductName == name,
                    Product.UnitOfMeasure == unit,
                    Product.BrandName == "FreshCart",
                )
            )
            if legacy:
                legacy.ProductType = prod_type
                legacy.BrandName = brand
                prod = legacy
        if not prod:
            prod = Product(
                ProductName=name,
                ProductType=prod_type,
                BrandName=brand,
                Description=desc,
                CategoryId=category_map[cat_name].CategoryId,
                UnitOfMeasure=unit,
                HsnCode=hsn_by_type.get(prod_type, "21069099"),
                ImageReference=img,
                IsActive=True,
            )
            db.add(prod)
            db.flush()
            created_counts["products"] += 1
        else:
            if not prod.ProductType or prod.ProductType == prod.ProductName:
                prod.ProductType = prod_type
            if not prod.HsnCode or prod.HsnCode == "21069099":
                prod.HsnCode = hsn_by_type.get(prod_type, "21069099")
        product_entries.append((name, base_price, prod))

    idx = 0
    for store_name, store in store_map.items():
        for prod_name, base_price, prod in product_entries:
            idx += 1
            inv = db.scalar(
                select(StoreInventory).where(
                    StoreInventory.StoreId == store.StoreId,
                    StoreInventory.ProductId == prod.ProductId,
                )
            )
            if not inv:
                qty, price = _build_inventory_row(store_name, prod_name, base_price, idx)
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

    # Seed SuperAdmin (platform owner)
    super_admin_email = "superadmin@freshcart.example.com"
    if not db.scalar(select(User).where(User.Email == super_admin_email)):
        db.add(
            User(
                FullName="GreenBasket SuperAdmin",
                Email=super_admin_email,
                PasswordHash=hash_password("SuperAdmin1234!"),
                Role="super_admin",
                StoreId=None,
                Timezone="Asia/Kolkata",
                IsActive=True,
            )
        )
        created_counts["super_admins"] = 1

    # Seed one Supervisor per store (supports concurrent multi-system logins for that store)
    supervisor_accounts = [
        ("FreshMart Indiranagar", "Indiranagar Shift Supervisor", "supervisor.indiranagar@freshcart.example.com"),
        ("DailyHarvest Domlur", "Domlur Shift Supervisor", "supervisor.domlur@freshcart.example.com"),
        ("GreenBasket Ulsoor", "Ulsoor Shift Supervisor", "supervisor.ulsoor@freshcart.example.com"),
        ("UrbanPantry Koramangala", "Koramangala Shift Supervisor", "supervisor.koramangala@freshcart.example.com"),
        ("MetroFresh Whitefield", "Whitefield Shift Supervisor", "supervisor.whitefield@freshcart.example.com"),
    ]
    for store_name, full_name, email in supervisor_accounts:
        store = store_map.get(store_name)
        if not store:
            continue
        if not db.scalar(select(User).where(User.Email == email)):
            db.add(
                User(
                    FullName=full_name,
                    Email=email,
                    PasswordHash=hash_password("Supervisor1234!"),
                    Role="supervisor",
                    StoreId=store.StoreId,
                    Timezone="Asia/Kolkata",
                    IsActive=True,
                )
            )
            created_counts["supervisors"] = created_counts.get("supervisors", 0) + 1

    # Seed sample near-expiry perishable batches for FreshMart Indiranagar if none exist
    from datetime import datetime, timedelta, timezone
    from app.models import InventoryBatch

    indiranagar = store_map.get("FreshMart Indiranagar")
    if indiranagar and not db.scalar(select(InventoryBatch).where(InventoryBatch.StoreId == indiranagar.StoreId)):
        now = datetime.now(timezone.utc)
        perishable_targets = [
            ("Milk", "BATCH-MLK-101", 12, 2),
            ("Paneer", "BATCH-PNR-204", 8, 4),
            ("Spinach", "BATCH-SPN-309", 10, 1),
        ]
        for p_type, b_num, qty, days_out in perishable_targets:
            prod_match = next((p for _, _, p in product_entries if p.ProductType == p_type), None)
            if prod_match:
                db.add(
                    InventoryBatch(
                        StoreId=indiranagar.StoreId,
                        ProductId=prod_match.ProductId,
                        BatchNumber=b_num,
                        Quantity=qty,
                        RemainingQuantity=qty,
                        ExpiryDateUtc=now + timedelta(days=days_out),
                        Status="active",
                    )
                )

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
