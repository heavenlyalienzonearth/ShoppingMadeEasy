from __future__ import annotations

from io import BytesIO
from fastapi.testclient import TestClient
import openpyxl

from tests.test_auth import register_and_login


def _login_owner(client: TestClient) -> dict[str, str]:
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "owner.indiranagar@freshcart.example.com", "password": "StoreOwner1234!"},
    )
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_favorites_and_repeat_last_order(client: TestClient) -> None:
    token = register_and_login(client, email="repeat.fav@example.com", full_name="Repeat Buyer")
    headers = {"Authorization": f"Bearer {token}"}

    # 1. No previous order yet -> 404
    assert client.get("/api/v1/orders/last", headers=headers).status_code == 404

    # 2. Fetch inventory & favorite two items
    inv = client.get("/api/v1/stores/1/inventory", headers=headers).json()
    avail = [i for i in inv if i["is_available"]][:2]
    assert len(avail) == 2

    assert client.post(f"/api/v1/favorites/{avail[0]['product_id']}", headers=headers).status_code == 200
    assert client.post(f"/api/v1/favorites/{avail[1]['product_id']}", headers=headers).status_code == 200
    favs = client.get("/api/v1/favorites", headers=headers).json()
    assert len(favs) == 2

    # Remove one favorite
    assert client.delete(f"/api/v1/favorites/{avail[1]['product_id']}", headers=headers).status_code == 200
    favs_after = client.get("/api/v1/favorites", headers=headers).json()
    assert len(favs_after) == 1
    assert favs_after[0]["product_id"] == avail[0]["product_id"]

    # 3. Place an order -> GET /orders/last returns it
    ord_res = client.post(
        "/api/v1/orders",
        headers=headers,
        json={
            "store_id": 1,
            "fulfillment_type": "pickup",
            "items": [
                {"product_id": avail[0]["product_id"], "quantity": 2},
                {"product_id": avail[1]["product_id"], "quantity": 1},
            ],
        },
    )
    assert ord_res.status_code == 201
    last_res = client.get("/api/v1/orders/last", headers=headers)
    assert last_res.status_code == 200
    assert last_res.json()["order_id"] == ord_res.json()["order_id"]
    assert len(last_res.json()["items"]) == 2


def test_item_sales_report_highest_to_lowest_pdf_and_excel(client: TestClient) -> None:
    token = register_and_login(client, email="sales.buyer@example.com", full_name="Sales Buyer")
    cust_headers = {"Authorization": f"Bearer {token}"}
    owner_headers = _login_owner(client)

    inv = [i for i in client.get("/api/v1/stores/1/inventory", headers=cust_headers).json() if i["is_available"]]
    # Order 5 of item A and 1 of item B (or pick higher-total vs lower-total)
    p1, p2 = inv[0], inv[1]
    assert (
        client.post(
            "/api/v1/orders",
            headers=cust_headers,
            json={
                "store_id": 1,
                "fulfillment_type": "pickup",
                "items": [
                    {"product_id": p1["product_id"], "quantity": 5},
                    {"product_id": p2["product_id"], "quantity": 1},
                ],
            },
        ).status_code
        == 201
    )

    # JSON report sorted highest to lowest revenue
    rep_res = client.get("/api/v1/store-owner/reports/item-sales?period=today", headers=owner_headers)
    assert rep_res.status_code == 200
    rep = rep_res.json()
    assert rep["total_distinct_items"] >= 2
    revenues = [it["total_revenue"] for it in rep["items"]]
    assert revenues == sorted(revenues, reverse=True)
    assert rep["items"][0]["rank"] == 1
    assert rep["items"][0]["color_tier"] == "top"

    # Color PDF download
    pdf_res = client.get("/api/v1/store-owner/reports/item-sales/pdf?period=today", headers=owner_headers)
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"
    assert pdf_res.content.startswith(b"%PDF")

    # Color Excel download
    xlsx_res = client.get("/api/v1/store-owner/reports/item-sales/excel?period=today", headers=owner_headers)
    assert xlsx_res.status_code == 200
    wb = openpyxl.load_workbook(BytesIO(xlsx_res.content))
    ws = wb.active
    assert "Item-Wise Product Sales Report" in str(ws["A1"].value)
