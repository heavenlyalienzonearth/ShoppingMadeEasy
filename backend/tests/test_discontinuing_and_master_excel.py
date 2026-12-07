from __future__ import annotations

from io import BytesIO

import openpyxl
from fastapi.testclient import TestClient

from app.services.inventory_admin_service import generate_excel_template


def test_master_excel_upload_and_discontinuing_monitor_lifecycle(client: TestClient) -> None:
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner.indiranagar@freshcart.example.com", "password": "StoreOwner1234!"},
    )
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    # Upload the master Excel template (new product, seasonal product, price update, discontinue)
    xlsx_bytes = generate_excel_template()
    wb = openpyxl.load_workbook(BytesIO(xlsx_bytes))
    assert "action" in [c for c in next(wb.active.iter_rows(min_row=1, max_row=1, values_only=True))]

    up_res = client.post(
        "/api/v1/store-owner/inventory/upload-excel",
        headers=headers,
        files={
            "file": (
                "master.xlsx",
                xlsx_bytes,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert up_res.status_code == 200, up_res.text
    up_data = up_res.json()
    assert up_data["total_processed"] >= 3

    # Verify discontinuing product appears in Discontinuing Monitor
    # First mark Malai Paneer as discontinuing too (or check Classic Salted Chips if present)
    inv = client.get("/api/v1/store-owner/inventory", headers=headers).json()["available_products"]
    paneer = next(p for p in inv if p["product_name"] == "Malai Paneer")

    mark_res = client.patch(
        f"/api/v1/store-owner/discontinuing-products/{paneer['product_id']}",
        headers=headers,
        json={"is_discontinuing": True, "discount_pct": 50},
    )
    assert mark_res.status_code == 200, mark_res.text

    disc_list = client.get("/api/v1/store-owner/discontinuing-products", headers=headers)
    assert disc_list.status_code == 200
    target = next(d for d in disc_list.json() if d["product_id"] == paneer["product_id"])
    assert target["discontinue_discount_pct"] == 50.0
    assert target["discounted_price"] == round(target["unit_price"] * 0.5, 2)

    # Increase discount percentage when moving slow
    bump_res = client.patch(
        f"/api/v1/store-owner/discontinuing-products/{paneer['product_id']}",
        headers=headers,
        json={"is_discontinuing": True, "discount_pct": 75},
    )
    assert bump_res.status_code == 200
    assert bump_res.json()["discontinue_discount_pct"] == 75.0

    # Delete product & all related details from store tables
    del_res = client.delete(
        f"/api/v1/store-owner/discontinuing-products/{paneer['product_id']}",
        headers=headers,
    )
    assert del_res.status_code == 200, del_res.text
    assert del_res.json()["deleted_product_id"] == paneer["product_id"]

    disc_after = client.get("/api/v1/store-owner/discontinuing-products", headers=headers).json()
    assert not any(d["product_id"] == paneer["product_id"] for d in disc_after)
