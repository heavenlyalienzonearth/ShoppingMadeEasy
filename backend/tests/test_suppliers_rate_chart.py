from __future__ import annotations

from datetime import datetime, timedelta, timezone
from io import BytesIO
from fastapi.testclient import TestClient
import openpyxl
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.seed import SEED_PRODUCTS
from app.models import Supplier


def _login_owner(client: TestClient) -> dict[str, str]:
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "owner.indiranagar@freshcart.example.com", "password": "StoreOwner1234!"},
    )
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_multi_supplier_rate_chart_diff_and_overdue_promise_override(
    client: TestClient, db_session: Session
) -> None:
    headers = _login_owner(client)

    # 1. Create two suppliers for the same store
    s1 = client.post(
        "/api/v1/store-owner/suppliers",
        headers=headers,
        json={
            "supplier_name": "AgriFresh Suppliers",
            "email": "rates@agrifresh.example.com",
            "contact_number": "+91-9876543210",
        },
    )
    assert s1.status_code == 201, s1.text
    s1_data = s1.json()
    assert len(s1_data["rate_chart"]) == len(SEED_PRODUCTS)

    s2 = client.post(
        "/api/v1/store-owner/suppliers",
        headers=headers,
        json={
            "supplier_name": "Metro Wholesale",
            "email": "billing@metrowholesale.example.com",
            "contact_number": "+91-9988776655",
        },
    )
    assert s2.status_code == 201

    # 2. Upload monthly Excel rate chart for Supplier 1:
    # - Organic Baby Spinach: price increased (65 -> 72)
    # - A2 Farm Fresh Milk: price decreased (85 -> 78)
    # - Hass Avocados: discontinued
    # - Organic Honey: newly added
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["product_name", "unit_price", "status", "category_name", "unit_of_measure"])
    ws.append(["Organic Baby Spinach", 72.00, "available", "Fresh Produce", "250 g"])
    ws.append(["A2 Farm Fresh Milk", 78.00, "available", "Dairy & Eggs", "1 L"])
    ws.append(["Hass Avocados", 240.00, "discontinued", "Fresh Produce", "2 pcs"])
    ws.append(["Organic Honey", 310.00, "available", "Snacks & Pantry", "500 g"])
    buf = BytesIO()
    wb.save(buf)

    up = client.post(
        f"/api/v1/store-owner/suppliers/{s1_data['supplier_id']}/upload-rate-chart",
        headers=headers,
        files={
            "file": (
                "rate_chart_dec.xlsx",
                buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
    )
    assert up.status_code == 200, up.text
    diff = up.json()
    assert diff["price_increased"] == 1
    assert diff["price_decreased"] == 1
    assert diff["newly_added"] == 1
    assert diff["discontinued"] >= 1

    # 3. Simulate Supplier 2 skipping a month (> 30 days since last upload) -> flagged overdue
    s2_id = s2.json()["supplier_id"]
    sup2_row = db_session.scalar(select(Supplier).where(Supplier.SupplierId == s2_id))
    assert sup2_row is not None
    sup2_row.LastRateChartUploadedAtUtc = datetime.now(timezone.utc) - timedelta(days=35)
    db_session.commit()

    suppliers_list = client.get("/api/v1/store-owner/suppliers", headers=headers).json()
    sup2_view = next(s for s in suppliers_list if s["supplier_id"] == s2_id)
    assert sup2_view["is_overdue"] is True

    # 4. Store owner talks to supplier, adds comment & promised date -> clears overdue alert
    promised = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
    resolved = client.post(
        f"/api/v1/store-owner/suppliers/{s2_id}/promise-date",
        headers=headers,
        json={"promised_date_utc": promised, "comment": "Called Rajesh; will send Excel in 3 days"},
    )
    assert resolved.status_code == 200, resolved.text
    assert resolved.json()["is_overdue"] is False
    assert resolved.json()["owner_comment"] == "Called Rajesh; will send Excel in 3 days"
