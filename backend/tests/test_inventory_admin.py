from __future__ import annotations

from io import BytesIO
from fastapi.testclient import TestClient
from fpdf import FPDF
import openpyxl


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
    assert data["total_products_count"] == 14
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
