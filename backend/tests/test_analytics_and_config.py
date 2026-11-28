from __future__ import annotations

from decimal import Decimal
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from tests.conftest import make_test_settings
from tests.test_auth import register_and_login


def test_dashboard_and_analytics_exclude_cancelled_orders(client: TestClient) -> None:
    token = register_and_login(client, email="analytics@example.com", full_name="Rohan Verma")
    headers = {"Authorization": f"Bearer {token}"}

    stores = client.get("/api/v1/stores", headers=headers).json()
    freshmart = next(s for s in stores if s["store_name"] == "FreshMart Indiranagar")
    inv = client.get(f"/api/v1/stores/{freshmart['store_id']}/inventory", headers=headers).json()
    milk = next(i for i in inv if i["product_name"] == "A2 Farm Fresh Milk")

    # Place 2 orders, cancel 1
    o1 = client.post(
        "/api/v1/orders",
        headers=headers,
        json={"store_id": freshmart["store_id"], "items": [{"product_id": milk["product_id"], "quantity": 2}]},
    ).json()
    o2 = client.post(
        "/api/v1/orders",
        headers=headers,
        json={"store_id": freshmart["store_id"], "items": [{"product_id": milk["product_id"], "quantity": 1}]},
    ).json()
    client.delete(f"/api/v1/orders/{o2['order_id']}", headers=headers)

    dash = client.get("/api/v1/dashboard", headers=headers)
    assert dash.status_code == 200
    dash_data = dash.json()
    assert dash_data["user_full_name"] == "Rohan Verma"
    assert dash_data["timezone"] == "Asia/Kolkata"
    assert Decimal(str(dash_data["spending_overview"]["current_month_spend"])) == Decimal(str(o1["grand_total"]))
    assert dash_data["spending_overview"]["current_month_orders"] == 1

    monthly = client.get("/api/v1/analytics/monthly-spending", headers=headers)
    assert monthly.status_code == 200
    assert monthly.json()["excludes_cancelled"] is True
    assert monthly.json()["selected_month_order_count"] == 1


def test_config_validation_fails_fast_on_invalid_values() -> None:
    with pytest.raises(ValidationError):
        make_test_settings(AUTH_SECRET_KEY="CHANGE_ME_BAD")

    with pytest.raises(ValidationError):
        make_test_settings(APP_TIMEZONE="Invalid/Zone")
