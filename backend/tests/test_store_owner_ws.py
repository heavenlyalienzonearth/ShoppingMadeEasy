from __future__ import annotations

from fastapi.testclient import TestClient

from tests.test_auth import register_and_login


def test_store_owner_login_and_realtime_websocket_notification(client: TestClient) -> None:
    # Seeded store owner for FreshMart Indiranagar
    owner_login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner.indiranagar@freshcart.example.com", "password": "StoreOwner1234!"},
    )
    assert owner_login.status_code == 200, owner_login.text
    owner_data = owner_login.json()
    assert owner_data["user"]["role"] == "store_owner"
    assert owner_data["user"]["store_id"] is not None
    owner_token = owner_data["access_token"]
    freshmart_id = owner_data["user"]["store_id"]

    # Customer cannot access store-owner endpoint
    cust_token = register_and_login(client, email="cust_ws@example.com", full_name="WS Customer")
    cust_headers = {"Authorization": f"Bearer {cust_token}"}
    assert client.get("/api/v1/store-owner/orders", headers=cust_headers).status_code == 403

    # Store owner connects to WebSocket and receives new_order when customer places order
    inv = client.get(f"/api/v1/stores/{freshmart_id}/inventory", headers=cust_headers).json()
    milk = next(i for i in inv if i["product_name"] == "A2 Farm Fresh Milk")

    with client.websocket_connect(f"/api/v1/ws/store-orders?token={owner_token}") as ws:
        order_res = client.post(
            "/api/v1/orders",
            headers=cust_headers,
            json={
                "store_id": freshmart_id,
                "items": [{"product_id": milk["product_id"], "quantity": 2}],
            },
        )
        assert order_res.status_code == 201
        created_order = order_res.json()

        msg = ws.receive_json()
        assert msg["event"] == "new_order"
        assert msg["data"]["order_id"] == created_order["order_id"]
        assert msg["data"]["store_id"] == freshmart_id
        assert msg["data"]["order_reference"] == created_order["order_reference"]

    # Store owner can list & advance order status
    owner_headers = {"Authorization": f"Bearer {owner_token}"}
    list_res = client.get("/api/v1/store-owner/orders", headers=owner_headers)
    assert list_res.status_code == 200
    assert len(list_res.json()) == 1

    status_res = client.patch(
        f"/api/v1/store-owner/orders/{created_order['order_id']}/status",
        headers=owner_headers,
        json={"status": "preparing"},
    )
    assert status_res.status_code == 200
    assert status_res.json()["status"] == "preparing"
