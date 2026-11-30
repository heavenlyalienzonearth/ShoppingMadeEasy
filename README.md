# GreenBasket — Healthier You. Greener Earth.

**Core promise:** Healthy groceries with a lower environmental impact.  
**Sustainability mission:** Work towards zero-carbon grocery shopping.  
**Customer promise:** Better food choices, less waste, responsible delivery.

A full-stack Grocery Management web application built with **Angular**, **Python FastAPI**, and **Microsoft SQL Server**.

## Architecture

- **Frontend (`frontend/`)**: Angular 19 standalone application with feature-oriented modules (`auth`, `dashboard`, `new-order`, `orders`, `analytics`, `stores`, `store-owner`, `profile`), reactive forms, unified Customer & Store Owner login, in-memory access tokens, HttpOnly cookie refresh with CSRF protection, Web Audio API buzz alerts, and runtime public configuration from `/api/v1/config/public`.
- **Backend (`backend/`)**: FastAPI REST & WebSocket API (`/api/v1`) with Pydantic Settings validation, SQLAlchemy 2.0 ORM, Alembic migrations, Argon2id password hashing, JWT access tokens, rotating refresh tokens, WebSocket real-time store order notifications (`/api/v1/ws/store-orders`), Haversine nearby-store search within a configurable radius (default `2 km`), server-side order total calculation, and timezone-aware monthly spending analytics.
- **Database**: Microsoft SQL Server (`GroceryManagement`).

## Seeded Store Owner Accounts (Development)

The database seed script (`python -m app.db.seed`) creates one Store Owner account per seeded store (password: `StoreOwner1234!`):
- `owner.indiranagar@freshcart.example.com` (FreshMart Indiranagar)
- `owner.domlur@freshcart.example.com` (DailyHarvest Domlur)
- `owner.ulsoor@freshcart.example.com` (GreenBasket Ulsoor)
- `owner.koramangala@freshcart.example.com` (UrbanPantry Koramangala)
- `owner.whitefield@freshcart.example.com` (MetroFresh Whitefield)

When logged in as a Store Owner, `/store-dashboard` connects via WebSocket to `/api/v1/ws/store-orders` and automatically plays a buzz sound and displays new orders without refreshing the page.

## Prerequisites

- Python 3.11+ (`uv` recommended)
- Node.js 20+ & npm
- Microsoft SQL Server (2019+) with ODBC Driver 18 for SQL Server

## Configuration

1. Copy `.env.example` to `.env` at the repository root and update values for your environment (never commit `.env`).
2. Key settings:
   - `DB_HOST`, `DB_NAME`, `DB_TRUSTED_CONNECTION` (or `DB_USER` / `DB_PASSWORD`)
   - `AUTH_SECRET_KEY` (must be changed from placeholder, min 16 chars)
   - `NEARBY_STORE_SEARCH_RADIUS_KM=2` (configurable search radius)
   - `APP_TIMEZONE=Asia/Kolkata`

## Setup & Running Locally

### 1. Backend (FastAPI + SQL Server)

```powershell
cd backend
uv venv
uv pip install -e ".[dev]"
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m app.db.seed
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

### 2. Frontend (Angular)

```powershell
cd frontend
npm install
npx ng serve --proxy-config proxy.conf.json --port 4200
```

Open `http://localhost:4200`.

## Healthy Lifestyle & Eco Wallet Rewards

- **Configurable Pickup Reward (`0.2% – 1.0%`)**: Store owners can configure their store's self-pickup wallet reward percentage in **Profile & Settings** (`PUT /api/v1/store-owner/settings`).
- **Customer Self-Pickup & Wallet Redemption**: During **Place a New Order**, customers can choose **I will pick up my groceries** (previewing the exact wallet reward they will earn) and optionally redeem their existing wallet balance.
- **Walk / Cycle Bonus (`+0.3%`)**: Customers picking up on foot or by bicycle (not 2-wheeler or 4-wheeler) earn an extra `0.3%` wallet bonus (`WALLET_GREEN_TRAVEL_BONUS_PCT`), credited after manual security confirmation on the Store Owner Dashboard (`POST /api/v1/store-owner/orders/{order_id}/verify-green-travel`).
- **Dashboard Savings**: The customer dashboard displays current **Eco Wallet Balance**, **Total Self-Pickup Savings**, and per-order pickup savings.

## Scheduled Delivery, 3-Hour Cutoff & Store Owner Dispatch Queue

- **Scheduled Delivery Date & Time**: Customers placing a delivery order can choose a future delivery date/time (e.g., 3 days ahead).
- **3-Hour Edit Cutoff (`ORDER_EDIT_CUTOFF_HOURS=3`)**: Customers can modify their order anytime up to 3 hours before scheduled delivery. Within 3 hours, edits are blocked server-side (`ORDER_EDIT_CUTOFF_PASSED`) and a modal reminds the customer of the health benefits and store pickup discount for future orders.
- **Scheduled Dispatch Queue**: On `/store-dashboard`, store owners can switch to the **Scheduled Dispatch Queue** organized into 4 live time buckets (**Next 3 Hours Dispatch**, **1 Day Later**, **2 Days Later**, and **Future Delivery > 2 Days**) that automatically transition orders as delivery time approaches.

## Store Owner Inventory & Supplier Management

In the Store Owner **Profile & Settings** (`/profile`):
- **All Available Products in Store Grid & Low-Stock Alerts**:
  - Industry-styled searchable product grid with a highlighted **Daily** badge and row styling for Daily-consumed items.
  - **Min Limit** (`MinStockThreshold`) is editable for every item (Daily or non-Daily), and **Auto-Order Qty** (`AutoReorderQuantity`) appears when **Daily** is checked (defaulting to `1`, hidden and reset to `0` when unchecked). Changes sync in the background in-place without grid flickering.
  - **Low-Stock Alert & Supplier Restock Invoice** lists only non-Daily items below their per-item **Min Limit** and generates a downloadable PDF purchase invoice (`POST /api/v1/store-owner/supplier-invoice`).
- **Excel (`.xlsx`) & Paid Invoice (`.pdf`) Uploads**: Refills existing product stock and inserts new/seasonal products (`IsSeasonal`) into the database (`POST /api/v1/store-owner/inventory/upload-excel`, `POST /api/v1/store-owner/inventory/upload-pdf`, and sample template `GET /api/v1/store-owner/inventory/excel-template`).
- **Automatic Order-Triggering of "Daily" Consumed Items (5:00 PM EveryDay) & Supplier PO Lifecycle**:
  - Store owners configure their **Supplier Name** & **Supplier Email** (`PUT /api/v1/store-owner/settings`), mark fast-moving items as **Daily Item**, and set per-product **Min Limit** and **Auto-Order Qty** via `PATCH /api/v1/store-owner/inventory/{product_id}/daily-item`.
  - When any Daily Item drops below its individual minimum limit, it enters the **Automatic Order-Triggering of "Daily" Consumed Items - at 5:00 PM EveryDay** queue (`GET /api/v1/store-owner/daily-reorder-queue`) instead of emailing immediately.
  - At **5:00 PM** (`DAILY_REORDER_SCHEDULE_HOUR=17`, `DAILY_REORDER_SCHEDULE_MINUTE=0` in `APP_TIMEZONE`) — or on demand via `POST /api/v1/store-owner/daily-reorder-queue/send-now` — the scheduler batches all queued items into a `SupplierPurchaseOrder` (`AUTO-SUP-...`) using each item's custom `AutoReorderQuantity`, attaches the generated PDF invoice, and emails it to the supplier.
  - Store owners track and advance each PO through **Mark Confirmed** (after supplier call), **Mark Received** (automatically refills store stock), and **Mark Payment Sent** (selecting Payment Type: `GPay`, `Cheque`, `Card`, or `Bank Pay`, plus Transaction Details), saving UTC timestamps and payment details (`EmailSentAtUtc`, `ConfirmedAtUtc`, `ReceivedAtUtc`, `PaymentSentAtUtc`, `PaymentType`, `PaymentTransactionDetails`) via `POST /api/v1/store-owner/purchase-orders/{id}/stage`.
  - Once payment is confirmed (`paid`), the store owner can click **Delete** on the PO row and choose in a plain-language pop-up between **Hide from List (Keep Records)** (soft delete via `IsDeleted` / `DeletedAtUtc`), **Delete Permanently** (hard delete), or **Cancel** (`DELETE /api/v1/store-owner/purchase-orders/{id}?mode=soft|hard`).
- **Multiple Suppliers & Monthly Rate-Chart Email Automation**:
  - Store owners can register multiple suppliers with email and contact number (`GET/POST /api/v1/store-owner/suppliers`), each maintaining a per-product rate chart (`SupplierProductRates`).
  - Monthly rate-chart Excel attachments (synced via IMAP `POST /api/v1/store-owner/suppliers/sync-emails` or uploaded directly via `POST /api/v1/store-owner/suppliers/{id}/upload-rate-chart`) automatically track price increases, price decreases, newly added products, and discontinued items.
  - If a supplier misses their monthly update (`SUPPLIER_RATE_UPDATE_INTERVAL_DAYS=30`), an **Overdue Supplier Alert** appears on `/store-dashboard`; the store owner can clear it by recording call comments and a promised email date (`POST /api/v1/store-owner/suppliers/{id}/promise-date`), which overrides the previous due date.

## Customer Dashboard Price Comparison

- **Compare Product Prices Across Stores**: On `/dashboard`, typing 3 or more characters of a product name displays matching products (`GET /api/v1/products?search=...`). Selecting a product calls `GET /api/v1/products/{product_id}/compare-stores` to list all stores offering that product sorted by price (highlighting **Best Price**, stock availability, and pickup reward %) with a one-click **Order from This Store** action.

## Running Tests

```powershell
# Backend tests
cd backend
.\.venv\Scripts\pytest.exe -v

# Frontend production build check
cd frontend
npx ng build
```
