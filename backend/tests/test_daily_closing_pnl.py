from __future__ import annotations

from io import BytesIO

import openpyxl
from fastapi.testclient import TestClient

from tests.test_auth import register_and_login


def test_daily_closing_pnl_excel_report(client: TestClient) -> None:
    owner_login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner.indiranagar@freshcart.example.com", "password": "StoreOwner1234!"},
    )
    assert owner_login.status_code == 200
    owner_headers = {"Authorization": f"Bearer {owner_login.json()['access_token']}"}
    store_id = owner_login.json()["user"]["store_id"]

    cust_token = register_and_login(
        client, email="cust_pnl@example.com", full_name="PnL Customer"
    )
    cust_headers = {"Authorization": f"Bearer {cust_token}"}

    inv = client.get(f"/api/v1/stores/{store_id}/inventory", headers=cust_headers).json()
    milk = next(i for i in inv if i["product_name"] == "A2 Farm Fresh Milk")

    order_res = client.post(
        "/api/v1/orders",
        headers=cust_headers,
        json={"store_id": store_id, "items": [{"product_id": milk["product_id"], "quantity": 3}]},
    )
    assert order_res.status_code == 201

    res = client.get("/api/v1/store-owner/reports/daily-closing-pnl/excel", headers=owner_headers)
    assert res.status_code == 200
    assert "spreadsheetml" in res.headers["content-type"]

    wb = openpyxl.load_workbook(BytesIO(res.content))
    ws = wb["Daily Closing P&L"]
    values = [str(ws.cell(row=r, column=1).value or "") for r in range(1, ws.max_row + 1)]
    assert any("NET PROFIT / LOSS FOR TODAY" in v for v in values)
    assert any("Color Legend" in v for v in values)
    assert any("A2 Farm Fresh Milk" in v for v in values)
