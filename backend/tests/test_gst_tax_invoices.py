from __future__ import annotations

from fastapi.testclient import TestClient

from tests.test_auth import register_and_login


def test_customer_order_gst_hsn_cgst_sgst_and_tax_invoice_pdf(client: TestClient) -> None:
    token = register_and_login(client, email="gst.buyer@example.com", full_name="GST Buyer")
    headers = {"Authorization": f"Bearer {token}"}

    inv = [i for i in client.get("/api/v1/stores/1/inventory", headers=headers).json() if i["is_available"]]
    ord_res = client.post(
        "/api/v1/orders",
        headers=headers,
        json={
            "store_id": 1,
            "fulfillment_type": "pickup",
            "items": [{"product_id": inv[0]["product_id"], "quantity": 2}],
        },
    )
    assert ord_res.status_code == 201
    o = ord_res.json()
    assert o["store_gstin"] is not None
    assert float(o["cgst_total"]) + float(o["sgst_total"]) == float(o["tax_total"])
    assert o["items"][0]["hsn_code_snapshot"] is not None

    pdf_res = client.get(f"/api/v1/orders/{o['order_id']}/tax-invoice", headers=headers)
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"
    assert pdf_res.content.startswith(b"%PDF")
