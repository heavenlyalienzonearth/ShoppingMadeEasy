# GreenBasket — Healthier You. Greener Earth.

**Core promise:** Healthy groceries with a lower environmental impact.  
**Sustainability mission:** Work towards zero-carbon grocery shopping.  
**Customer promise:** Better food choices, less waste, responsible delivery.

A full-stack Grocery Management web application built with **Angular 19**, **Python FastAPI**, and **Microsoft SQL Server**.

---

## Architecture

- **Frontend (`frontend/`)**: Angular 19 standalone application with feature-oriented modules (`auth`, `dashboard`, `new-order`, `orders`, `analytics`, `stores`, `store-owner`, `super-admin`, `profile`), signals, reactive forms, role-based route guards (`superAdminGuard`, `ownerOnlyGuard`, `storeOwnerGuard`, `customerGuard`), in-memory access tokens, HttpOnly cookie refresh with CSRF protection, Web Audio API buzz alerts, and runtime public configuration from `/api/v1/config/public`.
- **Backend (`backend/`)**: FastAPI REST & WebSocket API (`/api/v1`) with Pydantic Settings validation, SQLAlchemy 2.0 ORM, Alembic migrations, Argon2id password hashing, JWT access tokens, rotating refresh tokens, WebSocket real-time store order notifications (`/api/v1/ws/store-orders`), Meta WhatsApp Cloud API integration, Haversine nearby-store search within a configurable radius (default `2 km`), server-side order total & GST calculation, and timezone-aware analytics.
- **Database**: Microsoft SQL Server (`GroceryManagement`).

---

## Role-Based Access Control (RBAC) & Seeded Accounts

The seed script (`python -m app.db.seed`) creates platform and per-store accounts (idempotent):

| Role | Scope & Permissions | Seeded Accounts | Password |
| :--- | :--- | :--- | :--- |
| **SuperAdmin** (`super_admin`) | Platform owner. Dedicated `/super-admin` screen to onboard new stores and add/remove Store Owners. | `superadmin@freshcart.example.com` | `SuperAdmin1234!` |
| **Owner** (`store_owner`) | Full store control: orders, single/bulk order delete (any status), inventory, batches, profit/sales reports, audit logs, supplier POs, and Team Management (`/store-team`). | `owner.indiranagar@freshcart.example.com` (FreshMart Indiranagar)<br>`owner.domlur@freshcart.example.com` (DailyHarvest Domlur)<br>`owner.ulsoor@freshcart.example.com` (GreenBasket Ulsoor)<br>`owner.koramangala@freshcart.example.com` (UrbanPantry Koramangala)<br>`owner.whitefield@freshcart.example.com` (MetroFresh Whitefield) | `StoreOwner1234!` |
| **Co-Owner** (`co_owner`) | Spouse/Wife, Best Friend, or Adult Child (18+ confirmed). Has **all** Owner permissions for their store, including `/store-team`. | Created by Store Owner in `/store-team` | *(Owner-defined)* |
| **Supervisor** (`supervisor`) | Per-store operational access (`/store-dashboard`, `/store-orders-grid`, WhatsApp requests). Supports concurrent logins across multiple systems under the same store. Cannot delete orders or manage Team/SuperAdmin. | `supervisor.indiranagar@freshcart.example.com` (FreshMart Indiranagar)<br>`supervisor.domlur@freshcart.example.com` (DailyHarvest Domlur)<br>`supervisor.ulsoor@freshcart.example.com` (GreenBasket Ulsoor)<br>`supervisor.koramangala@freshcart.example.com` (UrbanPantry Koramangala)<br>`supervisor.whitefield@freshcart.example.com` (MetroFresh Whitefield) | `Supervisor1234!` |

---

## Prerequisites

- Python 3.11+ (`uv` recommended)
- Node.js 20+ & npm
- Microsoft SQL Server (2019+) with ODBC Driver 18 for SQL Server

---

## Configuration

1. Copy `.env.example` to `.env` at the repository root and update values for your environment (never commit `.env`).
2. Key settings:
   - `DB_HOST`, `DB_NAME`, `DB_TRUSTED_CONNECTION` (or `DB_USER` / `DB_PASSWORD`)
   - `AUTH_SECRET_KEY` (must be changed from placeholder, min 16 chars)
   - `NEARBY_STORE_SEARCH_RADIUS_KM=2` (configurable search radius)
   - `APP_TIMEZONE=Asia/Kolkata`
   - `WHATSAPP_ENABLED`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` (for Meta WhatsApp Cloud API)

---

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

---

## Implemented Features

### Customer Experience
- **Full Store Catalog & Category Counts (`/new-order`)**: Displays all store products (100+ SKUs), per-category item counts in category chips, wider brand filter dropdown, favorites toggle, and **1-Click "Repeat Last Order"**.
- **Healthy Lifestyle & Eco Wallet Rewards**: Configurable self-pickup cashback (`0.2% – 1.0%`), wallet redemption at checkout, and `+0.3%` Walk/Cycle bonus (`POST /api/v1/store-owner/orders/{order_id}/verify-green-travel`).
- **Scheduled Delivery & 3-Hour Edit Cutoff**: Schedule future deliveries; edits are blocked within 3 hours of scheduled delivery (`ORDER_EDIT_CUTOFF_HOURS=3`).
- **GST-Compliant Tax Invoices**: Automatic HSN code, CGST/SGST split, and store GSTIN on customer orders (`GET /api/v1/orders/{order_id}/tax-invoice`) and supplier POs.
- **Compare Product Prices Across Stores (`/dashboard`)**: Search products and compare prices, stock, and pickup rewards across stores.

### Store Operations & Management
- **Live Store Orders & Dispatch Queue (`/store-dashboard`)**: Real-time WebSocket order alerts with buzz sound, 4-bucket Scheduled Dispatch Queue, WhatsApp Order Requests table (logs every incoming WhatsApp message irrespective of item availability, with sender phone, address, time, accept/cancel), and **Single & Bulk Order Delete** (Owner/Co-Owner only, irrespective of delivery status).
- **All Orders Grid (`/store-orders-grid`)**: Full-width tabular order view with status filtering (`All`, `Exclude Delivered`, `Delivered / Completed`, `Placed`, `Preparing`, `Ready`, `Cancelled`) and real-time **Product Name** search.
- **Team & Roles Management (`/store-team`, Owner/Co-Owner only)**: Add, update, and delete Supervisors and Co-Owners (with relationship & 18+ confirmation), assign/remove supervisor role, and transfer supervisor role from one user to another.
- **Inventory, Suppliers, POs & Enterprise Ops (`/profile`)**:
  - **Item-Wise Product Sales Report (Highest → Lowest)** in color-coded PDF and Excel formats.
  - **Batch & Expiry Tracking**: Alerts 3–5 days before perishable items expire with 1-click `20%` clearance discount or return/write-off.
  - **Profit Margin, Dead-Stock & Wastage Report**: Compares Supplier Rate-Chart cost vs. Store Selling Price, slow-moving stock capital, and batch wastage.
  - **Server-Side Pagination (2,000+ SKUs)** (`Load More SKUs (+25)`) & **Activity Audit Log** tracking price/stock edits, batch actions, PO deletions, order deletions, and team changes.
  - **Daily 5:00 PM Auto-Reorder Scheduler**, Excel/PDF inventory uploads, multi-supplier rate charts, and IMAP email sync.

### SuperAdmin Console
- **Stores & Owners (`/super-admin`, SuperAdmin only)**: Onboard new stores (with optional initial Owner) and add or remove Store Owners.

---

## Hostinger Deployment & Maintenance Scripts

### Consolidated Deployment (Hostinger Web Console)
```bash
cd /opt/apps/greenbasket && git pull origin main && bash deploy_hostinger.sh
```
Pass `--clean-test-orders` to also soft-delete test orders during deployment (`bash deploy_hostinger.sh --clean-test-orders`).

### Test Order Cleanup Utility
```bash
cd /opt/apps/greenbasket/backend
.venv/bin/python -m app.db.cleanup_test_orders          # Dry-run preview
.venv/bin/python -m app.db.cleanup_test_orders --yes    # Soft-delete active test orders
# Add --hard-delete and/or --include-whatsapp if permanent removal is needed
```

---

## Running Tests & Production Build

```powershell
# Backend tests (27 tests)
cd backend
.\.venv\Scripts\python.exe -m pytest -v

# Frontend production build
cd frontend
npx ng build --configuration production
```
