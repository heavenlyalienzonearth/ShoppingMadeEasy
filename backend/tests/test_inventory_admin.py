from __future__ import annotations

from io import BytesIO
from fastapi.testclient import TestClient
from fpdf import FPDF
import openpyxl

from app.db.seed import SEED_PRODUCTS
from app.services.email_service import EmailService
from tests.test_auth import register_and_login


def _login_owner(client: TestClient) -> dict[str, str]:
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "owner.indiranagar@freshcart.example.com", "password": "StoreOwner1234!"},
    )
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_inventory_low_stock_and_supplier_invoice_pdf(client: TestClient) -> None:
    headers = _login_owner(client)

    inv_res = client.get("/api/v1/store-owner/inventory", params={"threshold": 10}, headers=headers)
    assert inv_res.status_code == 200
    data = inv_res.json()
    assert data["low_stock_threshold"] == 10
    assert data["total_products_count"] == len(SEED_PRODUCTS)
    # FreshMart Indiranagar has 3 out-of-stock items (< 10)
    assert data["low_stock_count"] >= 3

    low_items = data["low_stock_products"]
    pdf_res = client.post(
        "/api/v1/store-owner/supplier-invoice",
        headers=headers,
        json={
            "supplier_name": "Organic Valley Distributors",
            "items": [
                {"product_id": low_items[0]["product_id"], "order_quantity": 25},
            ],
        },
    )
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"
    assert pdf_res.content.startswith(b"%PDF")


def test_excel_upload_refills_existing_and_inserts_seasonal(client: TestClient) -> None:
    headers = _login_owner(client)

    inv_before = client.get("/api/v1/store-owner/inventory", headers=headers).json()
    spinach_before = next(
        i for i in inv_before["available_products"] if i["product_name"] == "Organic Baby Spinach"
    )

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["product_name", "category_name", "unit_of_measure", "quantity", "unit_price", "description", "is_seasonal"])
    ws.append(["Organic Baby Spinach", "Fresh Produce", "250 g", 15, 65.00, "Refill", "false"])
    ws.append(["Alphonso Mangoes", "Seasonal & New", "1 kg", 20, 240.00, "Summer seasonal", "true"])
    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)

    up = client.post(
        "/api/v1/store-owner/inventory/upload-excel",
        headers=headers,
        files={"file": ("restock.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert up.status_code == 200, up.text
    summary = up.json()
    assert summary["refilled_count"] == 1
    assert summary["created_count"] == 1

    inv_after = client.get("/api/v1/store-owner/inventory", headers=headers).json()
    spinach_after = next(
        i for i in inv_after["available_products"] if i["product_name"] == "Organic Baby Spinach"
    )
    mango = next(
        i for i in inv_after["available_products"] if i["product_name"] == "Alphonso Mangoes"
    )
    assert spinach_after["available_quantity"] == spinach_before["available_quantity"] + 15
    assert mango["available_quantity"] == 20
    assert mango["is_seasonal"] is True


def test_pdf_invoice_upload_refills_and_creates_seasonal(client: TestClient) -> None:
    headers = _login_owner(client)

    pdf = FPDF()
    pdf.add_page()
    pdf.set_font("Helvetica", size=11)
    pdf.cell(0, 8, "Paid Supplier Invoice", ln=True)
    pdf.cell(0, 8, "Hass Avocados | Fresh Produce | 2 pcs | 12 | 240.00", ln=True)
    pdf.cell(0, 8, "Winter Strawberries | Seasonal & New | 250 g | 18 | 195.00 | seasonal", ln=True)
    pdf_bytes = bytes(pdf.output())

    up = client.post(
        "/api/v1/store-owner/inventory/upload-pdf",
        headers=headers,
        files={"file": ("paid_invoice.pdf", pdf_bytes, "application/pdf")},
    )
    assert up.status_code == 200, up.text
    summary = up.json()
    assert summary["refilled_count"] == 1
    assert summary["created_count"] == 1

    inv_after = client.get("/api/v1/store-owner/inventory", headers=headers).json()
    avocado = next(i for i in inv_after["available_products"] if i["product_name"] == "Hass Avocados")
    strawberry = next(i for i in inv_after["available_products"] if i["product_name"] == "Winter Strawberries")
    assert avocado["available_quantity"] == 12
    assert strawberry["available_quantity"] == 18
    assert strawberry["is_seasonal"] is True


def test_daily_item_auto_reorder_email_and_po_lifecycle(client: TestClient) -> None:
    EmailService.test_outbox.clear()
    owner_login = client.post(
        "/api/v1/auth/login",
        json={"email": "owner.indiranagar@freshcart.example.com", "password": "StoreOwner1234!"},
    )
    assert owner_login.status_code == 200
    owner_headers = {"Authorization": f"Bearer {owner_login.json()['access_token']}"}
    store_id = owner_login.json()["user"]["store_id"]

    # 1. Configure supplier email
    cfg = client.put(
        "/api/v1/store-owner/settings",
        headers=owner_headers,
        json={
            "pickup_reward_pct": "1.00",
            "supplier_name": "FreshSupply Co",
            "supplier_email": "orders@freshsupply.example.com",
        },
    )
    assert cfg.status_code == 200

    # 2. Mark A2 Farm Fresh Milk (min=10) and Malai Paneer (min=5) as Daily Items
    inv_before = client.get("/api/v1/store-owner/inventory", headers=owner_headers).json()
    milk = next(i for i in inv_before["available_products"] if i["product_name"] == "A2 Farm Fresh Milk")
    paneer = next(i for i in inv_before["available_products"] if i["product_name"] == "Malai Paneer")

    assert (
        client.patch(
            f"/api/v1/store-owner/inventory/{milk['product_id']}/daily-item",
            headers=owner_headers,
            json={"is_daily_item": True, "min_stock_threshold": 10, "auto_reorder_quantity": 40},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/v1/store-owner/inventory/{paneer['product_id']}/daily-item",
            headers=owner_headers,
            json={"is_daily_item": True, "min_stock_threshold": 5, "auto_reorder_quantity": 15},
        ).status_code
        == 200
    )

    # 3. Customer orders enough Milk (< 10) and Paneer (< 5) -> queued for 5 PM, NOT sent immediately
    cust_token = register_and_login(client, email="autopo@example.com", full_name="Auto PO Buyer")
    cust_headers = {"Authorization": f"Bearer {cust_token}"}
    qty_milk = max(1, milk["available_quantity"] - 7)
    qty_paneer = max(1, paneer["available_quantity"] - 3)
    order_res = client.post(
        "/api/v1/orders",
        headers=cust_headers,
        json={
            "store_id": store_id,
            "items": [
                {"product_id": milk["product_id"], "quantity": qty_milk},
                {"product_id": paneer["product_id"], "quantity": qty_paneer},
            ],
        },
    )
    assert order_res.status_code == 201, order_res.text

    # No immediate email sent; both appear in 5 PM sending queue, and NOT in manual low_stock_products
    assert len(EmailService.test_outbox) == 0
    inv_manual = client.get("/api/v1/store-owner/inventory", headers=owner_headers).json()
    manual_pids = {p["product_id"] for p in inv_manual["low_stock_products"]}
    assert milk["product_id"] not in manual_pids
    assert paneer["product_id"] not in manual_pids

    queue = client.get("/api/v1/store-owner/daily-reorder-queue", headers=owner_headers).json()
    assert queue["schedule_time"] == "17:00"
    assert queue["queued_count"] == 2

    # 4. Trigger 5 PM batch -> creates PO and emails PDF invoice
    send_res = client.post("/api/v1/store-owner/daily-reorder-queue/send-now", headers=owner_headers)
    assert send_res.status_code == 200
    assert send_res.json()["sent"] is True

    pos = client.get("/api/v1/store-owner/purchase-orders", headers=owner_headers).json()
    assert len(pos) == 1
    po = pos[0]
    assert po["status"] == "email_sent"
    assert po["email_sent_at_utc"] is not None
    assert po["supplier_email"] == "orders@freshsupply.example.com"
    assert len(EmailService.test_outbox) == 1
    sent_email = EmailService.test_outbox[0]
    assert sent_email.to_address == "orders@freshsupply.example.com"
    assert sent_email.attachment_name == f"{po['invoice_reference']}.pdf"
    assert sent_email.attachment_size > 0

    # 5. Store owner marks Confirmed -> Received (refills stock) -> Paid
    c_res = client.post(
        f"/api/v1/store-owner/purchase-orders/{po['purchase_order_id']}/stage",
        headers=owner_headers,
        json={"stage": "confirmed"},
    )
    assert c_res.status_code == 200
    assert c_res.json()["status"] == "confirmed"
    assert c_res.json()["confirmed_at_utc"] is not None

    r_res = client.post(
        f"/api/v1/store-owner/purchase-orders/{po['purchase_order_id']}/stage",
        headers=owner_headers,
        json={"stage": "received"},
    )
    assert r_res.status_code == 200
    assert r_res.json()["status"] == "received"
    assert r_res.json()["received_at_utc"] is not None

    # Stock was automatically refilled by Milk's custom auto_reorder_quantity (40)
    inv_after = client.get("/api/v1/store-owner/inventory", headers=owner_headers).json()
    milk_after = next(i for i in inv_after["available_products"] if i["product_name"] == "A2 Farm Fresh Milk")
    assert milk_after["available_quantity"] == (milk["available_quantity"] - qty_milk) + 40

    p_res = client.post(
        f"/api/v1/store-owner/purchase-orders/{po['purchase_order_id']}/stage",
        headers=owner_headers,
        json={
            "stage": "paid",
            "payment_type": "GPay",
            "payment_transaction_details": "UPI-REF-987654",
        },
    )
    assert p_res.status_code == 200
    assert p_res.json()["status"] == "paid"
    assert p_res.json()["payment_sent_at_utc"] is not None
    assert p_res.json()["payment_type"] == "GPay"
    assert p_res.json()["payment_transaction_details"] == "UPI-REF-987654"

    # 6. Soft delete paid PO hides it from list
    del_res = client.delete(
        f"/api/v1/store-owner/purchase-orders/{po['purchase_order_id']}?mode=soft",
        headers=owner_headers,
    )
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] is True
    assert del_res.json()["mode"] == "soft"

    pos_after_soft = client.get("/api/v1/store-owner/purchase-orders", headers=owner_headers).json()
    assert all(item["purchase_order_id"] != po["purchase_order_id"] for item in pos_after_soft)

    # Deleting an already soft-deleted PO returns 404
    del_again = client.delete(
        f"/api/v1/store-owner/purchase-orders/{po['purchase_order_id']}?mode=soft",
        headers=owner_headers,
    )
    assert del_again.status_code == 404


def test_hard_delete_paid_po_and_reject_unpaid(client: TestClient) -> None:
    EmailService.test_outbox.clear()
    owner_headers = _login_owner(client)
    store_id = client.get("/api/v1/auth/me", headers=owner_headers).json()["store_id"]

    # Configure supplier & mark Milk as daily item with high threshold so it queues immediately
    assert client.put(
        "/api/v1/store-owner/settings",
        headers=owner_headers,
        json={
            "pickup_reward_pct": "1.00",
            "supplier_name": "Fresh Dairy",
            "supplier_email": "dairy@freshsupply.example.com",
        },
    ).status_code == 200

    inv_res = client.get("/api/v1/store-owner/inventory", headers=owner_headers)
    milk = next(i for i in inv_res.json()["available_products"] if i["product_name"] == "A2 Farm Fresh Milk")
    assert client.patch(
        f"/api/v1/store-owner/inventory/{milk['product_id']}/daily-item",
        headers=owner_headers,
        json={"is_daily_item": True, "min_stock_threshold": milk["available_quantity"] + 10, "auto_reorder_quantity": 10},
    ).status_code == 200

    # Trigger PO creation via send-now
    send_res = client.post("/api/v1/store-owner/daily-reorder-queue/send-now", headers=owner_headers)
    assert send_res.status_code == 200
    po_id = send_res.json()["purchase_order"]["purchase_order_id"]

    # Cannot delete before payment is confirmed
    bad_del = client.delete(
        f"/api/v1/store-owner/purchase-orders/{po_id}?mode=hard",
        headers=owner_headers,
    )
    assert bad_del.status_code == 400

    # Advance to received -> paid
    assert client.post(
        f"/api/v1/store-owner/purchase-orders/{po_id}/stage",
        headers=owner_headers,
        json={"stage": "received"},
    ).status_code == 200
    assert client.post(
        f"/api/v1/store-owner/purchase-orders/{po_id}/stage",
        headers=owner_headers,
        json={"stage": "paid", "payment_type": "Bank Pay", "payment_transaction_details": "NEFT-1122"},
    ).status_code == 200

    # Hard delete removes row completely
    hard_del = client.delete(
        f"/api/v1/store-owner/purchase-orders/{po_id}?mode=hard",
        headers=owner_headers,
    )
    assert hard_del.status_code == 200
    assert hard_del.json()["mode"] == "hard"

    pos_after_hard = client.get("/api/v1/store-owner/purchase-orders", headers=owner_headers).json()
    assert all(item["purchase_order_id"] != po_id for item in pos_after_hard)
