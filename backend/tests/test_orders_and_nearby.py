from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import get_db
from app.main import create_app
from tests.conftest import make_test_settings
from tests.test_auth import register_and_login


def test_order_lifecycle_ownership_and_server_totals(client: TestClient) -> None:
    token_a = register_and_login(client, email="usera@example.com", full_name="User A")
    token_b = register_and_login(client, email="userb@example.com", full_name="User B")
    headers_a = {"Authorization": f"Bearer {token_a}"}
    headers_b = {"Authorization": f"Bearer {token_b}"}

    stores = client.get("/api/v1/stores", headers=headers_a).json()
    freshmart = next(s for s in stores if s["store_name"] == "FreshMart Indiranagar")

    inv = client.get(f"/api/v1/stores/{freshmart['store_id']}/inventory", headers=headers_a).json()
    spinach = next(i for i in inv if i["product_name"] == "Organic Baby Spinach")
    avocado = next(i for i in inv if i["product_name"] == "Hass Avocados")
    assert spinach["is_available"] is True
    assert avocado["is_available"] is False

    # Create order with spinach (qty 2)
    create_res = client.post(
        "/api/v1/orders",
        headers=headers_a,
        json={
            "store_id": freshmart["store_id"],
            "items": [{"product_id": spinach["product_id"], "quantity": 2}],
        },
    )
    assert create_res.status_code == 201, create_res.text
    order = create_res.json()
    expected_sub = Decimal(str(spinach["unit_price"])) * 2
    expected_tax = (expected_sub * Decimal("0.05")).quantize(Decimal("0.01"))
    assert Decimal(str(order["subtotal"])) == expected_sub
    assert Decimal(str(order["tax_total"])) == expected_tax
    assert Decimal(str(order["grand_total"])) == expected_sub + expected_tax

    # User B cannot access or modify User A's order
    assert client.get(f"/api/v1/orders/{order['order_id']}", headers=headers_b).status_code == 403
    assert client.delete(f"/api/v1/orders/{order['order_id']}", headers=headers_b).status_code == 403

    # Duplicate order creates a draft without modifying original
    dup_res = client.post(f"/api/v1/orders/{order['order_id']}/duplicate", headers=headers_a)
    assert dup_res.status_code == 201
    dup_order = dup_res.json()
    assert dup_order["order_id"] != order["order_id"]
    assert dup_order["status"] == "draft"

    # Edit original order quantity to 3
    edit_res = client.put(
        f"/api/v1/orders/{order['order_id']}",
        headers=headers_a,
        json={"items": [{"product_id": spinach["product_id"], "quantity": 3}]},
    )
    assert edit_res.status_code == 200
    assert edit_res.json()["item_count"] == 3

    # Soft delete original order
    del_res = client.delete(f"/api/v1/orders/{order['order_id']}", headers=headers_a)
    assert del_res.status_code == 200
    assert client.get(f"/api/v1/orders/{order['order_id']}", headers=headers_a).status_code == 404


def test_nearby_store_search_respects_configurable_radius(db_session: Session) -> None:
    # Default 2 km radius from FreshMart Indiranagar should return Domlur & Ulsoor, not Koramangala/Whitefield
    settings_2km = make_test_settings(NEARBY_STORE_SEARCH_RADIUS_KM=2.0)
    app = create_app()
    app.dependency_overrides[get_db] = lambda: db_session
    app.dependency_overrides[get_settings] = lambda: settings_2km

    with TestClient(app) as client_2km:
        token = register_and_login(client_2km, email="nearby@example.com")
        headers = {"Authorization": f"Bearer {token}"}
        stores = client_2km.get("/api/v1/stores", headers=headers).json()
        freshmart = next(s for s in stores if s["store_name"] == "FreshMart Indiranagar")
        inv = client_2km.get(f"/api/v1/stores/{freshmart['store_id']}/inventory", headers=headers).json()
        avocado = next(i for i in inv if i["product_name"] == "Hass Avocados")

        res_2km = client_2km.get(
            f"/api/v1/products/{avocado['product_id']}/nearby-stores",
            params={"reference_store_id": freshmart["store_id"]},
            headers=headers,
        )
        assert res_2km.status_code == 200
        names_2km = {s["store_name"] for s in res_2km.json()["suggestions"]}
        assert "DailyHarvest Domlur" in names_2km
        assert "GreenBasket Ulsoor" in names_2km
        assert "UrbanPantry Koramangala" not in names_2km

    # Expanding radius via configuration to 6 km includes Koramangala without code changes
    settings_6km = make_test_settings(NEARBY_STORE_SEARCH_RADIUS_KM=6.0)
    app.dependency_overrides[get_settings] = lambda: settings_6km
    with TestClient(app) as client_6km:
        login = client_6km.post(
            "/api/v1/auth/login",
            json={"email": "nearby@example.com", "password": "StrongPass1234"},
        )
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
        res_6km = client_6km.get(
            f"/api/v1/products/{avocado['product_id']}/nearby-stores",
            params={"reference_store_id": freshmart["store_id"]},
            headers=headers,
        )
        assert res_6km.status_code == 200
        names_6km = {s["store_name"] for s in res_6km.json()["suggestions"]}
        assert "UrbanPantry Koramangala" in names_6km


def test_scheduled_delivery_3h_edit_cutoff(client: TestClient) -> None:
    token = register_and_login(client, email="sched@example.com", full_name="Scheduled User")
    headers = {"Authorization": f"Bearer {token}"}

    stores = client.get("/api/v1/stores", headers=headers).json()
    freshmart = next(s for s in stores if s["store_name"] == "FreshMart Indiranagar")
    inv = client.get(f"/api/v1/stores/{freshmart['store_id']}/inventory", headers=headers).json()
    spinach = next(i for i in inv if i["product_name"] == "Organic Baby Spinach")

    # 1. Order scheduled 3 days in the future -> editable
    three_days_later = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
    o_future = client.post(
        "/api/v1/orders",
        headers=headers,
        json={
            "store_id": freshmart["store_id"],
            "items": [{"product_id": spinach["product_id"], "quantity": 1}],
            "fulfillment_type": "delivery",
            "scheduled_delivery_at_utc": three_days_later,
        },
    )
    assert o_future.status_code == 201, o_future.text
    assert o_future.json()["is_editable_now"] is True

    edit_ok = client.put(
        f"/api/v1/orders/{o_future.json()['order_id']}",
        headers=headers,
        json={"items": [{"product_id": spinach["product_id"], "quantity": 2}]},
    )
    assert edit_ok.status_code == 200

    # 2. Order scheduled 2 hours from now (within 3-hour cutoff) -> locked for editing
    two_hours_later = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    o_soon = client.post(
        "/api/v1/orders",
        headers=headers,
        json={
            "store_id": freshmart["store_id"],
            "items": [{"product_id": spinach["product_id"], "quantity": 1}],
            "fulfillment_type": "delivery",
            "scheduled_delivery_at_utc": two_hours_later,
        },
    )
    assert o_soon.status_code == 201, o_soon.text
    assert o_soon.json()["is_editable_now"] is False

    edit_locked = client.put(
        f"/api/v1/orders/{o_soon.json()['order_id']}",
        headers=headers,
        json={"items": [{"product_id": spinach["product_id"], "quantity": 3}]},
    )
    assert edit_locked.status_code == 400
    assert edit_locked.json()["error"]["code"] == "ORDER_EDIT_CUTOFF_PASSED"


def test_compare_product_prices_across_stores(client: TestClient) -> None:
    token = register_and_login(client, email="compare@example.com", full_name="Compare User")
    headers = {"Authorization": f"Bearer {token}"}

    # Search with 3+ characters ("Bas" -> "Aged Basmati Rice", > 300 INR)
    prods = client.get("/api/v1/products", params={"search": "Bas"}, headers=headers).json()
    rice = next(p for p in prods if p["product_name"] == "Aged Basmati Rice")

    cmp_res = client.get(f"/api/v1/products/{rice['product_id']}/compare-stores", headers=headers)
    assert cmp_res.status_code == 200, cmp_res.text
    data = cmp_res.json()
    assert data["product_name"] == "Aged Basmati Rice"
    assert len(data["stores"]) == 5
    # Sorted by unit_price ascending
    prices = [Decimal(str(s["unit_price"])) for s in data["stores"]]
    assert prices == sorted(prices)
    assert any(s["is_best_price"] is True for s in data["stores"])
