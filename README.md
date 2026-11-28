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

## Running Tests

```powershell
# Backend tests
cd backend
.\.venv\Scripts\pytest.exe -v

# Frontend production build check
cd frontend
npx ng build
```
