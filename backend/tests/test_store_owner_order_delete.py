from __future__ import annotations

from fastapi.testclient import TestClient

from tests.test_auth import register_and_login


def test_store_owner_can_delete_single_and_multiple_orders_any_status(client: TestClient) -> None:
    owner_login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner.indiranagar@freshcart.example.com", "password": "StoreOwner1234!"},
    )
    assert owner_login.status_code == 200, owner_login.text
    owner_token = owner_login.json()["access_token"]
    store_id = owner_login.json()["user"]["store_id"]
    owner_headers = {"Authorization": f"Bearer {owner_token}"}

    cust_token = register_and_login(
        client, email="cust_del_test@example.com", full_name="Delete Test Customer"
    )
    cust_headers = {"Authorization": f"Bearer {cust_token}"}

    inv = client.get(f"/api/v1/stores/{store_id}/inventory", headers=cust_headers).json()
    milk = next(i for i in inv if i["product_name"] == "A2 Farm Fresh Milk")

    created_ids: list[int] = []
    for _ in range(3):
        res = client.post(
            "/api/v1/orders",
            headers=cust_headers,
            json={
                "store_id": store_id,
                "items": [{"product_id": milk["product_id"], "quantity": 1}],
            },
        )
        assert res.status_code == 201, res.text
        created_ids.append(res.json()["order_id"])

    # Advance first order all the way to completed, second to preparing, leave third as placed
    for next_status in ("preparing", "ready", "completed"):
        st_res = client.patch(
            f"/api/v1/store-owner/orders/{created_ids[0]}/status",
            headers=owner_headers,
            json={"status": next_status},
        )
        assert st_res.status_code == 200, st_res.text

    prep_res = client.patch(
        f"/api/v1/store-owner/orders/{created_ids[1]}/status",
        headers=owner_headers,
        json={"status": "preparing"},
    )
    assert prep_res.status_code == 200, prep_res.text

    # Customer cannot call store-owner single or bulk delete endpoints
    assert client.delete(f"/api/v1/store-owner/orders/{created_ids[0]}", headers=cust_headers).status_code == 403
    assert (
        client.post(
            "/api/v1/store-owner/orders/bulk-delete",
            headers=cust_headers,
            json={"order_ids": created_ids},
        ).status_code
        == 403
    )

    # Store owner deletes the completed order (single delete)
    del_single = client.delete(f"/api/v1/store-owner/orders/{created_ids[0]}", headers=owner_headers)
    assert del_single.status_code == 200, del_single.text
    assert del_single.json()["deleted_order_id"] == created_ids[0]
    assert del_single.json()["previous_status"] == "completed"

    # Store owner bulk deletes the remaining orders (preparing + placed)
    del_bulk = client.post(
        "/api/v1/store-owner/orders/bulk-delete",
        headers=owner_headers,
        json={"order_ids": [created_ids[1], created_ids[2]]},
    )
    assert del_bulk.status_code == 200, del_bulk.text
    assert del_bulk.json()["deleted_count"] == 2
    assert set(del_bulk.json()["deleted_order_ids"]) == {created_ids[1], created_ids[2]}

    # Verify none of the deleted orders remain in live store owner orders
    live_ids = {o["order_id"] for o in client.get("/api/v1/store-owner/orders", headers=owner_headers).json()}
    assert not any(oid in live_ids for oid in created_ids)
