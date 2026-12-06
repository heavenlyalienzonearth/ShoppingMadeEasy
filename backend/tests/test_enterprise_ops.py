from __future__ import annotations

from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient


def _login_owner(client: TestClient) -> dict[str, str]:
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "owner.indiranagar@freshcart.example.com", "password": "StoreOwner1234!"},
    )
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_batches_expiry_discount_return_profit_pagination_and_audit_log(client: TestClient) -> None:
    headers = _login_owner(client)

    # 1. Server-side paginated inventory (page 1 & page 2)
    p1 = client.get("/api/v1/store-owner/inventory/paged?page=1&page_size=25", headers=headers)
    assert p1.status_code == 200
    d1 = p1.json()
    assert len(d1["items"]) == 25
    assert d1["total"] >= 42
    assert d1["has_more"] is True

    cust_p1 = client.get("/api/v1/stores/1/inventory/paged?page=1&page_size=20", headers=headers)
    assert cust_p1.status_code == 200
    assert len(cust_p1.json()["items"]) == 20

    # 2. Create a near-expiry batch (2 days out) -> discount -> return
    target_prod = d1["items"][0]
    exp_date = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    b_res = client.post(
        "/api/v1/store-owner/batches",
        headers=headers,
        json={
            "product_id": target_prod["product_id"],
            "batch_number": "BATCH-TEST-99",
            "quantity": 6,
            "expiry_date_utc": exp_date,
        },
    )
    assert b_res.status_code == 201
    batch_id = b_res.json()["batch_id"]

    exp_list = client.get("/api/v1/store-owner/batches/expiring?days=5", headers=headers).json()
    assert any(b["batch_id"] == batch_id for b in exp_list)

    disc_res = client.post(
        f"/api/v1/store-owner/batches/{batch_id}/discount",
        headers=headers,
        json={"discount_pct": 20},
    )
    assert disc_res.status_code == 200
    assert disc_res.json()["status"] == "discounted"

    ret_res = client.post(f"/api/v1/store-owner/batches/{batch_id}/return", headers=headers)
    assert ret_res.status_code == 200
    assert ret_res.json()["status"] == "returned"

    # 3. Profit Margin, Dead-Stock & Wastage Report
    prof_res = client.get("/api/v1/store-owner/reports/profit-and-dead-stock?days=30", headers=headers)
    assert prof_res.status_code == 200
    prof = prof_res.json()
    assert prof["wastage_units"] >= 6
    assert prof["wastage_cost"] > 0
    assert len(prof["margin_items"]) >= 42

    # 4. Activity Audit Log recorded batch creation, discount, and return
    logs_res = client.get("/api/v1/store-owner/audit-logs?page=1&page_size=20", headers=headers)
    assert logs_res.status_code == 200
    actions = {l["action_type"] for l in logs_res.json()["items"]}
    assert {"batch_created", "batch_discounted", "batch_returned"}.issubset(actions)
