from __future__ import annotations

from fastapi.testclient import TestClient

from app.services.whatsapp_service import WhatsAppService
from tests.test_auth import register_and_login


def _login_owner(client: TestClient) -> dict[str, str]:
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "owner.indiranagar@freshcart.example.com", "password": "StoreOwner1234!"},
    )
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_whatsapp_webhook_logs_all_items_and_accept_or_cancel(client: TestClient) -> None:
    WhatsAppService.test_outbox.clear()
    owner_headers = _login_owner(client)

    # 1. Meta webhook verification
    v_res = client.get(
        "/api/v1/webhooks/whatsapp",
        params={
            "hub.mode": "subscribe",
            "hub.verify_token": "greenbasket-wa-verify",
            "hub.challenge": "CHALLENGE_OK_123",
        },
    )
    assert v_res.status_code == 200
    assert v_res.text == "CHALLENGE_OK_123"

    # 2. Inbound WhatsApp message with available + unavailable/unmatched items
    msg_payload = {
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "metadata": {"display_phone_number": "+918000000001", "phone_number_id": "1001"},
                            "contacts": [{"wa_id": "+919876543210", "profile": {"name": "Ananya"}}],
                            "messages": [
                                {
                                    "id": "wamid.test.001",
                                    "from": "+919876543210",
                                    "type": "text",
                                    "text": {
                                        "body": (
                                            "Send me Onion 2kg\n"
                                            "Tomato 5 kg\n"
                                            "chilly powder -4 kg\n"
                                            "checken -2 kg\n"
                                            "Address: 12th Main, Indiranagar"
                                        )
                                    },
                                }
                            ],
                        }
                    }
                ]
            }
        ]
    }
    in_res = client.post("/api/v1/webhooks/whatsapp", json=msg_payload)
    assert in_res.status_code == 200, in_res.text
    assert in_res.json()["received"] == 1
    req_data = in_res.json()["requests"][0]
    assert req_data["sender_phone"] == "+919876543210"
    assert req_data["sender_name"] == "Ananya"
    assert req_data["sender_address"] == "12th Main, Indiranagar"
    assert len(req_data["parsed_items"]) == 4  # All 4 lines logged even if not in catalog
    assert req_data["all_items_available"] is False
    assert req_data["unavailable_items_count"] >= 3

    # Confirmation reply was queued in WhatsApp outbox
    assert any(m["to"] == "+919876543210" and m["type"] == "text" for m in WhatsAppService.test_outbox)

    # 3. Store owner lists WhatsApp requests
    list_res = client.get("/api/v1/store-owner/whatsapp-requests", headers=owner_headers)
    assert list_res.status_code == 200
    assert any(r["request_reference"] == req_data["request_reference"] for r in list_res.json())

    # 4. Store owner accepts the WhatsApp request -> creates Order in 'preparing' status
    acc_res = client.post(
        f"/api/v1/store-owner/whatsapp-requests/{req_data['whatsapp_request_id']}/accept",
        headers=owner_headers,
    )
    assert acc_res.status_code == 200, acc_res.text
    assert acc_res.json()["whatsapp_request"]["status"] == "accepted"
    assert acc_res.json()["order_reference"].startswith("ORD-")
    assert any(
        m.get("type") == "template" and m["template"]["name"] == "order_accepted"
        for m in WhatsAppService.test_outbox
    )

    # 5. Simulate second WhatsApp request and cancel it with reason
    sim_res = client.post(
        "/api/v1/store-owner/whatsapp-requests/simulate",
        headers=owner_headers,
        json={
            "sender_phone": "+919911223344",
            "sender_name": "Kiran",
            "sender_address": "HAL 2nd Stage",
            "raw_text": "checken -2 kg",
        },
    )
    assert sim_res.status_code == 201
    sim_id = sim_res.json()["whatsapp_request_id"]

    cancel_res = client.post(
        f"/api/v1/store-owner/whatsapp-requests/{sim_id}/cancel",
        headers=owner_headers,
        json={"reason": "Non-veg items are not sold at this store."},
    )
    assert cancel_res.status_code == 200
    c_data = cancel_res.json()
    assert c_data["status"] == "cancelled"
    assert c_data["cancelled_by"] == "store_owner"
    assert c_data["cancellation_reason"] == "Non-veg items are not sold at this store."
    assert c_data["cancelled_at_utc"] is not None


def test_outbound_whatsapp_notifications_on_order_status_change(client: TestClient) -> None:
    WhatsAppService.test_outbox.clear()
    cust_token = register_and_login(client, email="wa.customer@example.com", full_name="WA Buyer")
    cust_headers = {"Authorization": f"Bearer {cust_token}"}
    # Save customer WhatsApp phone number
    prof_res = client.put(
        "/api/v1/auth/me",
        headers=cust_headers,
        json={
            "full_name": "WA Buyer",
            "timezone": "Asia/Kolkata",
            "phone_number": "+919800012345",
            "whatsapp_opt_in": True,
        },
    )
    assert prof_res.status_code == 200
    assert prof_res.json()["phone_number"] == "+919800012345"

    inv_res = client.get("/api/v1/stores/1/inventory", headers=cust_headers)
    avail = next(i for i in inv_res.json() if i["is_available"])
    ord_res = client.post(
        "/api/v1/orders",
        headers=cust_headers,
        json={
            "store_id": 1,
            "fulfillment_type": "pickup",
            "items": [{"product_id": avail["product_id"], "quantity": 1}],
        },
    )
    assert ord_res.status_code == 201
    order_id = ord_res.json()["order_id"]

    owner_headers = _login_owner(client)
    # Accept -> triggers order_accepted
    assert (
        client.patch(
            f"/api/v1/store-owner/orders/{order_id}/status",
            headers=owner_headers,
            json={"status": "preparing"},
        ).status_code
        == 200
    )
    # Ready for pickup -> triggers order_ready_pickup
    assert (
        client.patch(
            f"/api/v1/store-owner/orders/{order_id}/status",
            headers=owner_headers,
            json={"status": "ready"},
        ).status_code
        == 200
    )

    templates = [m["template"]["name"] for m in WhatsAppService.test_outbox if m.get("type") == "template"]
    assert "order_accepted" in templates
    assert "order_ready_pickup" in templates
