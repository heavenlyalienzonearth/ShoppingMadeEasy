from __future__ import annotations

from decimal import Decimal
from fastapi.testclient import TestClient

from tests.test_auth import register_and_login


def test_store_owner_pickup_pct_validation_and_wallet_lifecycle(client: TestClient) -> None:
    # 1. Store owner logs in and configures pickup reward % (0.2% - 1.0%)
    owner_login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner.indiranagar@freshcart.example.com", "password": "StoreOwner1234!"},
    )
    assert owner_login.status_code == 200
    owner_token = owner_login.json()["access_token"]
    owner_headers = {"Authorization": f"Bearer {owner_token}"}
    store_id = owner_login.json()["user"]["store_id"]

    # Invalid percentages rejected
    assert (
        client.put(
            "/api/v1/store-owner/settings",
            headers=owner_headers,
            json={"pickup_reward_pct": "0.10"},
        ).status_code
        == 400
    )
    assert (
        client.put(
            "/api/v1/store-owner/settings",
            headers=owner_headers,
            json={"pickup_reward_pct": "1.50"},
        ).status_code
        == 400
    )

    # Valid percentage accepted (0.80%)
    upd = client.put(
        "/api/v1/store-owner/settings",
        headers=owner_headers,
        json={"pickup_reward_pct": "0.80"},
    )
    assert upd.status_code == 200
    assert Decimal(str(upd.json()["pickup_reward_pct"])) == Decimal("0.80")

    # 2. Customer places a pickup + walk_or_cycle order
    cust_token = register_and_login(client, email="green@example.com", full_name="Green Shopper")
    cust_headers = {"Authorization": f"Bearer {cust_token}"}
    inv = client.get(f"/api/v1/stores/{store_id}/inventory", headers=cust_headers).json()
    rice = next(i for i in inv if i["product_name"] == "Aged Basmati Rice")

    o1_res = client.post(
        "/api/v1/orders",
        headers=cust_headers,
        json={
            "store_id": store_id,
            "items": [{"product_id": rice["product_id"], "quantity": 1}],
            "fulfillment_type": "pickup",
            "travel_mode": "walk_or_cycle",
            "use_wallet": False,
        },
    )
    assert o1_res.status_code == 201, o1_res.text
    o1 = o1_res.json()
    assert o1["fulfillment_type"] == "pickup"
    assert o1["travel_mode"] == "walk_or_cycle"
    assert o1["green_bonus_status"] == "pending_verification"
    pickup_reward = Decimal(str(o1["pickup_reward_amount"]))
    green_bonus = Decimal(str(o1["green_bonus_amount"]))
    assert pickup_reward > Decimal("0.00")
    assert green_bonus > Decimal("0.00")

    # Dashboard before security verification: wallet has pickup_reward only
    dash1 = client.get("/api/v1/dashboard", headers=cust_headers).json()
    assert Decimal(str(dash1["wallet_balance"])) == pickup_reward

    # 3. Store owner / security verifies walk/cycle -> green_bonus is credited
    ver = client.post(
        f"/api/v1/store-owner/orders/{o1['order_id']}/verify-green-travel",
        headers=owner_headers,
        json={"approved": True},
    )
    assert ver.status_code == 200, ver.text
    assert ver.json()["green_bonus_status"] == "verified"

    dash2 = client.get("/api/v1/dashboard", headers=cust_headers).json()
    expected_wallet = pickup_reward + green_bonus
    assert Decimal(str(dash2["wallet_balance"])) == expected_wallet
    assert Decimal(str(dash2["total_pickup_savings"])) == expected_wallet

    # 4. Customer redeems wallet on next order
    milk = next(i for i in inv if i["product_name"] == "A2 Farm Fresh Milk")
    o2_res = client.post(
        "/api/v1/orders",
        headers=cust_headers,
        json={
            "store_id": store_id,
            "items": [{"product_id": milk["product_id"], "quantity": 1}],
            "fulfillment_type": "delivery",
            "use_wallet": True,
        },
    )
    assert o2_res.status_code == 201, o2_res.text
    o2 = o2_res.json()
    assert Decimal(str(o2["wallet_amount_used"])) == expected_wallet
    assert Decimal(str(o2["discount_total"])) == expected_wallet

    # Wallet balance is now 0.00
    me = client.get("/api/v1/auth/me", headers=cust_headers).json()
    assert Decimal(str(me["wallet_balance"])) == Decimal("0.00")
