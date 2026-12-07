# GreenBasket — Application Reference Document (Read-Only)

**Last Updated:** 2026-12-07  
**Stack:** Angular 19 (Standalone + Signals) · Python FastAPI · SQLAlchemy 2.0 · Alembic · Microsoft SQL Server

---

## 1. Role Hierarchy & Access Matrix

| Capability | `customer` | `supervisor` | `store_owner` | `co_owner` | `super_admin` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Browse Stores, Place/Repeat Orders, Favorites, Wallet | Yes | — | — | — | — |
| View Live Orders & Scheduled Dispatch (`/store-dashboard`) | — | Yes | Yes | Yes | — |
| View & Filter All Orders Grid (`/store-orders-grid`) | — | Yes | Yes | Yes | — |
| Update Order Status / Verify Walk-Cycle / WhatsApp Requests | — | Yes | Yes | Yes | — |
| Multi-System Concurrent Login under Same Store | Yes | Yes | Yes | Yes | Yes |
| Delete Orders (Single or Bulk, Any Delivery Status) | — | — | Yes | Yes | — |
| Manage Store Team: Supervisors & 18+ Co-Owners (`/store-team`) | — | — | Yes | Yes | — |
| Inventory, Batches, Profit/Sales Reports, POs, Audit Logs (`/profile`) | — | — | Yes | Yes | — |
| Onboard Stores & Add/Remove Store Owners (`/super-admin`) | — | — | — | — | Yes |

---

## 2. Database Schema & Migrations

Alembic migration chain (`backend/alembic/versions/`):
1. `b88fadb5b481` — Initial schema (`Users`, `Stores`, `ProductCategories`, `Products`, `StoreInventory`, `Orders`, `OrderItems`, `RefreshTokens`, `PasswordResetTokens`)
2. `2f56cd476995` — `Users.StoreId`
3. `f88513d9db6a` — Eco Wallet & Pickup Rewards
4. `a42196a42378` — `Orders.ScheduledDeliveryAtUtc`
5. `a1f98a545fed` — `Products.IsSeasonal`
6. `acb1a7fbbf96` — `StoreInventory.MinStockThreshold`
7. `379ac3422c24` — Auto Supplier POs & Daily Items
8. `3ecb3b85a244` — `Products.ProductType` & `BrandName`
9. `51c04243614b` — `Suppliers` & `SupplierProductRates`
10. `4aa913dfd8da` — PO Payment Type & Transaction Details
11. `c79ff6b048b3` — `StoreInventory.AutoReorderQuantity`
12. `690c93cc8b00` — PO Soft Delete (`IsDeleted`, `DeletedAtUtc`)
13. `b09d09b87044` — `WhatsAppOrderRequests` & `Users.PhoneNumber` / `WhatsAppOptIn`
14. `b3f7be58011b` — `CustomerFavoriteProducts`
15. `d0b0108230fe` — GST/HSN/CGST/SGST & Store `Gstin`
16. `d1bdefc3a208` — `InventoryBatches` & `ActivityAuditLogs`
17. `f53b493f1fa5` — `Users.CoOwnerRelationship` & `Users.AgeConfirmed18Plus`

---

## 3. Key API Endpoints (`/api/v1`)

### Auth & Customer
- `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`
- `GET /stores/nearby`, `GET /stores/{store_id}/inventory`, `GET /stores/{store_id}/inventory/paged`
- `GET /favorites`, `POST /favorites/{product_id}`, `DELETE /favorites/{product_id}`
- `POST /orders`, `POST /orders/repeat-last`, `GET /orders`, `GET /orders/{order_id}/tax-invoice`

### Store Operations (`store_owner`, `co_owner`, `supervisor`)
- `GET /store-owner/orders`
- `PATCH /store-owner/orders/{order_id}/status`
- `POST /store-owner/orders/{order_id}/verify-green-travel`
- `GET /store-owner/whatsapp-requests`, `POST /store-owner/whatsapp-requests/{id}/accept`, `POST /store-owner/whatsapp-requests/{id}/cancel`
- `WS /ws/store-orders?token=...`

### Owner & Co-Owner Only (`store_owner`, `co_owner`)
- **Order Deletion:** `DELETE /store-owner/orders/{order_id}`, `POST /store-owner/orders/bulk-delete`
- **Team Management:** `GET /store-owner/team`, `POST /store-owner/team`, `PATCH /store-owner/team/{user_id}`, `DELETE /store-owner/team/{user_id}`, `POST /store-owner/team/transfer-supervisor`
- **Inventory & Suppliers:** `GET /store-owner/inventory/paged`, `POST /store-owner/inventory/upload-excel`, `POST /store-owner/inventory/upload-pdf`, `PATCH /store-owner/inventory/{product_id}/daily-item`, `GET/POST /store-owner/suppliers`, `POST /store-owner/suppliers/{id}/upload-rate-chart`
- **Batches, Reports & Audit:** `GET /store-owner/batches/expiring`, `POST /store-owner/batches`, `POST /store-owner/batches/{id}/discount`, `POST /store-owner/batches/{id}/return`, `GET /store-owner/reports/item-sales`, `GET /store-owner/reports/profit-and-dead-stock`, `GET /store-owner/audit-logs`

### SuperAdmin Only (`super_admin`)
- `GET /super-admin/stores`
- `POST /super-admin/stores`
- `POST /super-admin/stores/{store_id}/owners`
- `DELETE /super-admin/stores/{store_id}/owners/{user_id}`

### Webhooks
- `GET /webhooks/whatsapp` (Meta verification)
- `POST /webhooks/whatsapp` (Inbound WhatsApp order logging & real-time WebSocket broadcast)

---

## 4. Operational Scripts

- **`deploy_hostinger.sh`**: Pulls `main`, installs backend package (`pip install -e .`), runs `alembic upgrade head`, runs `app.db.seed`, optionally runs `app.db.cleanup_test_orders --yes`, builds Angular production bundle, sets `www-data` ownership, restarts `greenbasket-api`, and checks `/ready`.
- **`backend/app/db/cleanup_test_orders.py`**: CLI tool to preview (`--dry-run` default) or clean test orders (`--yes`, `--store-id`, `--store-name`, `--hard-delete`, `--include-whatsapp`).
