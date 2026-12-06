import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  ActivityAuditLogItem,
  DailyReorderQueueItem,
  DailyReorderQueueResponse,
  InventoryBatchItem,
  InventoryUploadResult,
  ItemSalesReportResponse,
  PoPaymentType,
  ProfitAndDeadStockReport,
  StoreInventoryItem,
  StoreOwnerInventorySummary,
  SupplierPurchaseOrder,
  SupplierRateUploadResult,
  SupplierRecord,
} from '../../core/models/api.models';
import { AuthService } from '../../core/services/auth.service';
import { ConfigService } from '../../core/services/config.service';
import { GroceryApiService } from '../../core/services/grocery-api.service';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule],
  template: `
    <div class="page">
      <h1>Profile &amp; Settings</h1>

      <div class="cards-grid">
        <div class="card profile-card">
          <h2>Account Details</h2>
          @if (successMsg()) {
            <div class="alert alert-success">{{ successMsg() }}</div>
          }
          @if (errorMsg()) {
            <div class="alert alert-error">{{ errorMsg() }}</div>
          }
          <form [formGroup]="form" (ngSubmit)="save()">
            <div class="form-group">
              <label for="p-name">Full name</label>
              <input id="p-name" type="text" class="form-control" formControlName="full_name" />
            </div>
            <div class="form-group">
              <label for="p-tz">Timezone</label>
              <select id="p-tz" class="form-control" formControlName="timezone">
                <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                <option value="UTC">UTC</option>
                <option value="America/New_York">America/New_York</option>
                <option value="Europe/London">Europe/London</option>
                <option value="Asia/Singapore">Asia/Singapore</option>
              </select>
            </div>
            <div class="form-group">
              <label for="p-phone">WhatsApp Mobile Number (with country code)</label>
              <input id="p-phone" type="tel" class="form-control" placeholder="+919876543210" formControlName="phone_number" />
            </div>
            <div class="form-group">
              <label class="daily-toggle">
                <input type="checkbox" formControlName="whatsapp_opt_in" />
                <span>Receive automated WhatsApp order status updates</span>
              </label>
            </div>
            <button type="submit" class="btn btn-primary" [disabled]="saving() || form.invalid">
              {{ saving() ? 'Saving...' : 'Save Profile' }}
            </button>
          </form>
        </div>

        @if (auth.currentUser()?.role === 'store_owner') {
          <div class="card profile-card">
            <h2>Healthy Lifestyle Pickup Reward</h2>
            <p class="sub">
              Configure the wallet cashback percentage for customers who pick up their groceries in person
              ({{ minPct() }}% to {{ maxPct() }}%). Customers who walk or cycle earn an additional
              +{{ config.config()?.wallet_green_travel_bonus_pct ?? 0.3 }}% after security verification.
            </p>

            @if (storeSuccess()) {
              <div class="alert alert-success">{{ storeSuccess() }}</div>
            }
            @if (storeError()) {
              <div class="alert alert-error">{{ storeError() }}</div>
            }

            <div class="form-group">
              <label for="pickup-pct">
                Pickup Wallet Reward (%): <strong>{{ pickupRewardPct() | number:'1.1-2' }}%</strong>
              </label>
              <input
                id="pickup-pct"
                type="range"
                [min]="minPct()"
                [max]="maxPct()"
                step="0.1"
                [ngModel]="pickupRewardPct()"
                (ngModelChange)="pickupRewardPct.set(+$event)"
              />
              <div class="range-labels">
                <span>{{ minPct() }}%</span>
                <span>{{ maxPct() }}%</span>
              </div>
            </div>

            <div class="form-group">
              <label for="sup-default-name">Default Supplier Name (for Auto-Reorder)</label>
              <input
                id="sup-default-name"
                type="text"
                class="form-control"
                [ngModel]="supplierName()"
                (ngModelChange)="supplierName.set($event)"
              />
            </div>

            <div class="form-group">
              <label for="sup-default-email">Supplier Email ID (Auto-Receives PDF Invoices)</label>
              <input
                id="sup-default-email"
                type="email"
                class="form-control"
                placeholder="supplier@example.com"
                [ngModel]="supplierEmail()"
                (ngModelChange)="supplierEmail.set($event)"
              />
            </div>

            <button
              type="button"
              class="btn btn-primary"
              [disabled]="savingStore()"
              (click)="saveStoreReward()"
            >
              {{ savingStore() ? 'Saving...' : 'Save Store & Supplier Settings' }}
            </button>
          </div>
        }
      </div>

      @if (auth.currentUser()?.role === 'store_owner') {
        <section class="card">
          <div class="grid-toolbar">
            <div>
              <h2>📊 Item-Wise Product Sales Report (Highest → Lowest)</h2>
              <p class="sub grid-sub">
                Founder-ready color report ranking every product sold from highest to lowest revenue.
              </p>
            </div>
            <div class="grid-controls">
              <div class="filter-pills" role="group" aria-label="Sales report period">
                <button type="button" class="fpill" [class.active]="salesPeriod() === 'today'" (click)="setSalesPeriod('today')">Today</button>
                <button type="button" class="fpill" [class.active]="salesPeriod() === '7d'" (click)="setSalesPeriod('7d')">7 Days</button>
                <button type="button" class="fpill" [class.active]="salesPeriod() === '30d'" (click)="setSalesPeriod('30d')">30 Days</button>
                <button type="button" class="fpill" [class.active]="salesPeriod() === 'all'" (click)="setSalesPeriod('all')">All Time</button>
              </div>
              <button type="button" class="btn btn-primary btn-sm" (click)="downloadSalesPdf()">
                📄 Download Color PDF
              </button>
              <button type="button" class="btn btn-secondary btn-sm" (click)="downloadSalesExcel()">
                📊 Download Color Excel (.xlsx)
              </button>
            </div>
          </div>

          @if (salesReport(); as sr) {
            <div style="display:flex; gap:1rem; flex-wrap:wrap; margin-bottom:0.85rem; font-size:0.9rem;">
              <span class="ok-pill">Total Revenue: <strong>{{ sr.currency_code }} {{ sr.total_revenue | number:'1.2-2' }}</strong></span>
              <span class="cat-chip">Units Sold: <strong>{{ sr.total_units_sold }}</strong></span>
              <span class="cat-chip">Products Sold: <strong>{{ sr.total_distinct_items }}</strong></span>
            </div>

            @if (sr.items.length === 0) {
              <p class="sub">No qualifying sales found for {{ sr.period_label }}.</p>
            } @else {
              <div class="table-wrap pro-table-wrap">
                <table class="pro-table">
                  <thead>
                    <tr>
                      <th class="num-col">Rank</th>
                      <th>Product &amp; Brand</th>
                      <th>Unit</th>
                      <th class="num-col">Qty Sold</th>
                      <th class="num-col">Orders</th>
                      <th class="num-col">Revenue</th>
                      <th>Share &amp; Tier</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (it of sr.items; track it.rank) {
                      <tr class="pro-row" [style.border-left]="'4px solid ' + it.hex_color">
                        <td class="num-col"><strong [style.color]="it.hex_color">#{{ it.rank }}</strong></td>
                        <td><strong>{{ it.product_name }}</strong></td>
                        <td class="unit-cell">{{ it.unit_of_measure }}</td>
                        <td class="num-col"><strong>{{ it.total_quantity_sold }}</strong></td>
                        <td class="num-col">{{ it.order_count }}</td>
                        <td class="num-col price-cell">{{ sr.currency_code }} {{ it.total_revenue | number:'1.2-2' }}</td>
                        <td>
                          <span
                            class="ok-pill"
                            [style.background]="it.color_tier === 'top' ? '#dcfce7' : it.color_tier === 'mid' ? '#dbeafe' : '#fef3c7'"
                            [style.color]="it.hex_color"
                          >
                            {{ it.revenue_share_pct }}% · {{ it.tier_label }}
                          </span>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          }
        </section>

        <section class="card">
          <div class="section-head">
            <div>
              <h2>Low-Stock Alert &amp; Supplier Restock Invoice</h2>
              <p class="sub">
                Non-daily products below their per-product minimum stock limit.
                Adjust reorder quantities and generate a PDF invoice to send to your supplier.
              </p>
            </div>
          </div>

          @if (invoiceError()) {
            <div class="alert alert-error">{{ invoiceError() }}</div>
          }

          @if (loadingInv()) {
            <p>Loading store inventory...</p>
          } @else {
            @if (inventorySummary(); as inv) {
            @if (inv.low_stock_products.length === 0) {
              <div class="alert alert-success">
                All {{ inv.total_products_count }} products have {{ inv.low_stock_threshold }} or more items in stock.
              </div>
            } @else {
              <div class="supplier-bar">
                <div class="form-group supplier-input">
                  <label for="sup-name">Supplier Name</label>
                  <input
                    id="sup-name"
                    type="text"
                    class="form-control"
                    [ngModel]="supplierName()"
                    (ngModelChange)="supplierName.set($event)"
                  />
                </div>
                <button
                  type="button"
                  class="btn btn-primary"
                  [disabled]="generatingInvoice()"
                  (click)="generateSupplierInvoice()"
                >
                  {{ generatingInvoice() ? 'Generating PDF...' : '📄 Generate Supplier Invoice (PDF)' }}
                </button>
              </div>

              <div class="table-wrap pro-table-wrap">
                <table class="pro-table">
                  <thead>
                    <tr>
                      <th>Product / Brand</th>
                      <th>Category</th>
                      <th>Weight / Unit</th>
                      <th class="num-col">Price</th>
                      <th class="num-col">In Stock</th>
                      <th class="num-col">Min Limit</th>
                      <th class="num-col">Reorder Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (grp of groupedLowStockProducts(); track grp.product_type) {
                      <tr class="group-header-row">
                        <td colspan="7">
                          <div class="group-header-cell">
                            <span class="group-title">{{ grp.product_type }}</span>
                            <span class="cat-chip">{{ grp.category_name }}</span>
                            <span class="group-count">{{ grp.items.length }} {{ grp.items.length === 1 ? 'variant' : 'variants' }}</span>
                          </div>
                        </td>
                      </tr>
                      @for (item of grp.items; track item.product_id) {
                        <tr class="pro-row">
                          <td>
                            <div class="prod-name-cell prod-brand-indent">
                              <strong>{{ item.brand_name || 'Standard' }} — {{ item.product_name }}</strong>
                              @if (item.is_seasonal) {
                                <span class="tag-seasonal">Seasonal</span>
                              }
                            </div>
                          </td>
                          <td><span class="cat-chip">{{ item.category_name }}</span></td>
                          <td class="unit-cell"><strong>{{ item.unit_of_measure }}</strong></td>
                          <td class="num-col price-cell">{{ item.currency_code }} {{ item.unit_price | number:'1.2-2' }}</td>
                          <td class="num-col"><span class="low-pill">{{ item.available_quantity }} left</span></td>
                          <td class="num-col">{{ item.min_stock_threshold ?? inv.low_stock_threshold }}</td>
                          <td class="num-col">
                            <input
                              type="number"
                              min="1"
                              max="10000"
                              class="form-control pro-qty-input"
                              [ngModel]="restockQuantities()[item.product_id] ?? inv.default_restock_quantity"
                              (ngModelChange)="setRestockQty(item.product_id, +$event)"
                              [attr.aria-label]="'Reorder quantity for ' + item.brand_name + ' ' + item.product_name + ' ' + item.unit_of_measure"
                            />
                          </td>
                        </tr>
                      }
                    }
                  </tbody>
                </table>
              </div>
            }
            }
          }
        </section>

        <div class="cards-grid">
          <section class="card">
            <h2>Upload Excel (.xlsx) — Refill or Add Seasonal Products</h2>
            <p class="sub">
              Upload an Excel sheet with columns <code>product_name</code>, <code>product_type</code>,
              <code>brand_name</code>, <code>category_name</code>, <code>unit_of_measure</code>,
              <code>quantity</code>, <code>unit_price</code>, <code>description</code>, and <code>is_seasonal</code>.
            </p>
            <div class="upload-actions">
              <button type="button" class="btn btn-secondary btn-sm" (click)="downloadTemplate()">
                ⬇ Download Sample Template (.xlsx)
              </button>
            </div>
            <div class="upload-row">
              <input
                type="file"
                accept=".xlsx,.xlsm"
                (change)="onExcelSelected($event)"
                aria-label="Choose Excel file"
              />
              <button
                type="button"
                class="btn btn-primary btn-sm"
                [disabled]="!selectedExcel() || uploadingExcel()"
                (click)="uploadExcel()"
              >
                {{ uploadingExcel() ? 'Uploading...' : 'Upload Excel' }}
              </button>
            </div>
          </section>

          <section class="card">
            <h2>Upload Paid Supplier Invoice (.pdf)</h2>
            <p class="sub">
              Upload a paid supplier invoice PDF to automatically refill existing products and insert new or
              seasonal products into your store inventory.
            </p>
            <div class="upload-row">
              <input
                type="file"
                accept=".pdf"
                (change)="onPdfSelected($event)"
                aria-label="Choose Paid Invoice PDF"
              />
              <button
                type="button"
                class="btn btn-primary btn-sm"
                [disabled]="!selectedPdf() || uploadingPdf()"
                (click)="uploadPdf()"
              >
                {{ uploadingPdf() ? 'Processing PDF...' : 'Upload Paid Invoice PDF' }}
              </button>
            </div>
          </section>
        </div>

        @if (uploadError()) {
          <div class="alert alert-error">{{ uploadError() }}</div>
        }
        @if (uploadResult(); as res) {
          <div class="alert alert-success">
            <strong>Inventory Updated:</strong> {{ res.refilled_count }} existing product(s) refilled,
            {{ res.created_count }} new/seasonal product(s) inserted ({{ res.total_processed }} total).
          </div>
        }

        @if (inventorySummary(); as inv) {
          <section class="card inventory-grid-card">
            <div class="grid-toolbar">
              <div>
                <h2>All Available Products in Store ({{ inv.total_products_count }})</h2>
                <p class="sub grid-sub">
                  Configure per-product minimum limits and mark fast-moving items as <strong>Daily</strong>
                  for automated 5:00 PM supplier reordering.
                </p>
              </div>
              <div class="grid-controls">
                @if (dailyToast()) {
                  <span class="inline-saved" role="status">✓ {{ dailyToast() }}</span>
                }
                <input
                  type="search"
                  class="form-control grid-search"
                  placeholder="Filter products or category..."
                  [ngModel]="inventorySearch()"
                  (ngModelChange)="inventorySearch.set($event)"
                  aria-label="Filter store products"
                />
                <div class="filter-pills" role="group" aria-label="Inventory quick filters">
                  <button type="button" class="fpill" [class.active]="inventoryFilter() === 'all'" (click)="inventoryFilter.set('all')">All</button>
                  <button type="button" class="fpill" [class.active]="inventoryFilter() === 'daily'" (click)="inventoryFilter.set('daily')">Daily</button>
                  <button type="button" class="fpill" [class.active]="inventoryFilter() === 'low'" (click)="inventoryFilter.set('low')">Low Stock</button>
                </div>
              </div>
            </div>
            <div class="table-wrap pro-table-wrap">
              <table class="pro-table">
                <thead>
                  <tr>
                    <th>Product / Brand</th>
                    <th>Category</th>
                    <th>Weight / Unit</th>
                    <th class="num-col">Price</th>
                    <th class="num-col">In Stock</th>
                    <th>Reorder Mode</th>
                    <th class="num-col">Min Limit</th>
                    <th class="num-col">Auto-Order Qty</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  @for (grp of groupedFilteredProducts(); track grp.product_type) {
                    <tr class="group-header-row">
                      <td colspan="9">
                        <div class="group-header-cell">
                          <span class="group-title">{{ grp.product_type }}</span>
                          <span class="cat-chip">{{ grp.category_name }}</span>
                          <span class="group-count">{{ grp.items.length }} {{ grp.items.length === 1 ? 'variant' : 'variants' }}</span>
                        </div>
                      </td>
                    </tr>
                    @for (p of grp.items; track p.product_id) {
                      <tr class="pro-row" [class.daily-row]="p.is_daily_item">
                        <td>
                          <div class="prod-name-cell prod-brand-indent">
                            <strong>{{ p.brand_name || 'Standard' }} — {{ p.product_name }}</strong>
                            @if (p.is_seasonal) {
                              <span class="tag-seasonal">Seasonal</span>
                            }
                          </div>
                        </td>
                        <td><span class="cat-chip">{{ p.category_name }}</span></td>
                        <td class="unit-cell"><strong>{{ p.unit_of_measure }}</strong></td>
                        <td class="num-col price-cell">{{ p.currency_code }} {{ p.unit_price | number:'1.2-2' }}</td>
                        <td class="num-col">
                          <span class="stock-num" [class.stock-low-num]="p.available_quantity < (p.min_stock_threshold ?? 10)">
                            {{ p.available_quantity }}
                          </span>
                        </td>
                        <td>
                          <label class="switch-toggle">
                            <input
                              type="checkbox"
                              [checked]="!!p.is_daily_item"
                              (change)="onToggleDailyItem(p, $event)"
                            />
                            <span class="switch-track" aria-hidden="true"></span>
                            @if (p.is_daily_item) {
                              <span class="flashy-daily">Daily</span>
                            } @else {
                              <span class="std-label">Standard</span>
                            }
                          </label>
                        </td>
                        <td class="num-col">
                          <input
                            type="number"
                            min="1"
                            max="10000"
                            class="form-control pro-qty-input"
                            [ngModel]="p.min_stock_threshold || 1"
                            (change)="onMinThresholdChange(p, $event)"
                            [attr.aria-label]="'Minimum stock limit for ' + p.product_name + ' ' + p.brand_name + ' ' + p.unit_of_measure"
                          />
                        </td>
                        <td class="num-col">
                          @if (p.is_daily_item) {
                            <input
                              type="number"
                              min="1"
                              max="10000"
                              class="form-control pro-qty-input"
                              [ngModel]="p.auto_reorder_quantity || 1"
                              (change)="onAutoReorderQtyChange(p, $event)"
                              [attr.aria-label]="'Auto-order quantity for ' + p.product_name + ' ' + p.brand_name + ' ' + p.unit_of_measure"
                            />
                          } @else {
                            <span class="muted">—</span>
                          }
                        </td>
                        <td>
                          @if (p.available_quantity < (p.min_stock_threshold ?? 10)) {
                            <span class="low-pill">Low Stock</span>
                          } @else {
                            <span class="ok-pill">In Stock</span>
                          }
                        </td>
                      </tr>
                    }
                  }
                </tbody>
              </table>
            </div>
            @if (pagedHasMore()) {
              <div style="margin-top:0.75rem; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
                <span class="sub" style="margin:0;">Showing {{ pagedProducts().length }} of {{ pagedTotal() }} SKUs (server-side lazy loading)</span>
                <button type="button" class="btn btn-secondary btn-sm" [disabled]="loadingPaged()" (click)="loadNextInventoryPage()">
                  {{ loadingPaged() ? 'Loading...' : 'Load More SKUs (+25)' }}
                </button>
              </div>
            }
          </section>
        }

        <section class="card">
          <div class="grid-toolbar">
            <div>
              <h2>⏰ Perishable Batch &amp; Expiry Alerts (Next 5 Days)</h2>
              <p class="sub grid-sub">
                Track Milk, Paneer, and Produce batches expiring soon so you can discount or return them before wastage.
              </p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" (click)="showAddBatch.set(!showAddBatch())">
              {{ showAddBatch() ? 'Close' : '+ Add Batch' }}
            </button>
          </div>

          @if (showAddBatch()) {
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap:0.5rem; margin-bottom:0.85rem; padding:0.75rem; background:#f8fafc; border-radius:8px;">
              <select class="form-control" [ngModel]="newBatchProductId()" (ngModelChange)="newBatchProductId.set(+$event)">
                @for (prod of inventorySummary()?.available_products ?? []; track prod.product_id) {
                  <option [value]="prod.product_id">{{ prod.brand_name }} — {{ prod.product_name }} ({{ prod.unit_of_measure }})</option>
                }
              </select>
              <input type="text" class="form-control" placeholder="Batch # (e.g. B-105)" [ngModel]="newBatchNumber()" (ngModelChange)="newBatchNumber.set($event)" />
              <input type="number" min="1" class="form-control" placeholder="Qty" [ngModel]="newBatchQty()" (ngModelChange)="newBatchQty.set(+$event)" />
              <input type="date" class="form-control" [ngModel]="newBatchExpiry()" (ngModelChange)="newBatchExpiry.set($event)" />
              <button type="button" class="btn btn-primary btn-sm" (click)="submitNewBatch()">Save Batch</button>
            </div>
          }

          @if (expiringBatches().length === 0) {
            <p class="sub">No active perishable batches expiring within the next 5 days.</p>
          } @else {
            <div class="table-wrap pro-table-wrap">
              <table class="pro-table">
                <thead>
                  <tr>
                    <th>Product &amp; Brand</th>
                    <th>Batch #</th>
                    <th class="num-col">Remaining</th>
                    <th>Expiry</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (b of expiringBatches(); track b.batch_id) {
                    <tr class="pro-row">
                      <td><strong>{{ b.brand_name }} — {{ b.product_name }}</strong> ({{ b.unit_of_measure }})</td>
                      <td><code>{{ b.batch_number }}</code></td>
                      <td class="num-col">{{ b.remaining_quantity }}</td>
                      <td>
                        {{ b.expiry_date_utc | date:'mediumDate' }}
                        @if (b.is_expired) {
                          <span class="low-pill">Expired</span>
                        } @else {
                          <span class="low-pill">{{ b.days_until_expiry }}d left</span>
                        }
                      </td>
                      <td><span class="cat-chip">{{ b.status }}@if (b.discount_pct > 0) { ({{ b.discount_pct }}% off) }</span></td>
                      <td style="display:flex; gap:0.35rem; flex-wrap:wrap;">
                        <button type="button" class="btn btn-primary btn-sm" (click)="applyBatchDiscount(b)">20% Clearance</button>
                        <button type="button" class="btn btn-danger-outline btn-sm" (click)="markBatchReturned(b)">Return / Write-Off</button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>

        @if (profitReport(); as pr) {
          <section class="card">
            <div class="section-head">
              <div>
                <h2>💰 Profit Margin, Dead-Stock &amp; Wastage Report ({{ pr.days }} Days)</h2>
                <p class="sub">
                  Compares Supplier Rate-Chart cost vs. Store Selling Price, slow-moving capital, and batch wastage cost.
                </p>
              </div>
            </div>
            <div style="display:flex; gap:0.75rem; flex-wrap:wrap; margin-bottom:0.85rem;">
              <span class="ok-pill">Realized Profit: <strong>{{ pr.currency_code }} {{ pr.total_realized_profit | number:'1.2-2' }}</strong></span>
              <span class="cat-chip">Dead-Stock SKUs: <strong>{{ pr.dead_stock_count }}</strong> ({{ pr.currency_code }} {{ pr.dead_stock_capital | number:'1.2-2' }} tied up)</span>
              <span class="low-pill">Wastage Cost: <strong>{{ pr.currency_code }} {{ pr.wastage_cost | number:'1.2-2' }}</strong> ({{ pr.wastage_units }} units)</span>
            </div>

            <div class="table-wrap pro-table-wrap">
              <table class="pro-table">
                <thead>
                  <tr>
                    <th>Top Margin Products</th>
                    <th>Unit</th>
                    <th class="num-col">Supplier Cost</th>
                    <th class="num-col">Selling Price</th>
                    <th class="num-col">Unit Profit</th>
                    <th class="num-col">Margin %</th>
                    <th class="num-col">Sold ({{ pr.days }}d)</th>
                    <th class="num-col">Realized Profit</th>
                  </tr>
                </thead>
                <tbody>
                  @for (m of pr.margin_items.slice(0, 12); track m.product_id) {
                    <tr class="pro-row">
                      <td><strong>{{ m.brand_name }} — {{ m.product_name }}</strong></td>
                      <td>{{ m.unit_of_measure }}</td>
                      <td class="num-col">{{ pr.currency_code }} {{ m.supplier_cost | number:'1.2-2' }}</td>
                      <td class="num-col">{{ pr.currency_code }} {{ m.selling_price | number:'1.2-2' }}</td>
                      <td class="num-col">{{ pr.currency_code }} {{ m.unit_profit | number:'1.2-2' }}</td>
                      <td class="num-col"><span class="ok-pill">{{ m.margin_pct }}%</span></td>
                      <td class="num-col">{{ m.units_sold }}</td>
                      <td class="num-col price-cell">{{ pr.currency_code }} {{ m.realized_profit | number:'1.2-2' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }

        <section class="card">
          <div class="section-head">
            <div>
              <h2>📜 Activity Audit Log</h2>
              <p class="sub">Tracks who changed stock, min limits, expiry discounts, or deleted Purchase Orders.</p>
            </div>
          </div>
          @if (auditLogs().length === 0) {
            <p class="sub">No activity recorded yet.</p>
          } @else {
            <div class="table-wrap pro-table-wrap">
              <table class="pro-table">
                <thead>
                  <tr>
                    <th>When (UTC)</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  @for (log of auditLogs(); track log.audit_log_id) {
                    <tr class="pro-row">
                      <td class="audit-cell">{{ log.created_at_utc | date:'short' }}</td>
                      <td><strong>{{ log.user_name }}</strong><br /><small class="muted">{{ log.user_email }}</small></td>
                      <td><span class="cat-chip">{{ log.action_type }}</span></td>
                      <td>{{ log.details }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (auditHasMore()) {
              <div style="margin-top:0.65rem; display:flex; justify-content:flex-end;">
                <button type="button" class="btn btn-secondary btn-sm" (click)="loadMoreAuditLogs()">Load More Activity</button>
              </div>
            }
          }
        </section>

        @if (dailyQueue(); as dq) {
          <section class="card queue-card">
            <div class="section-head">
              <div>
                <h2>
                  ⏰ Automatic Order-Triggering of "<span class="flashy-daily">Daily</span>" Consumed Items -at 5:00 PM EveryDay. ({{ dq.queued_count }})
                </h2>
                <p class="sub">
                  Daily Items below their per-product minimum limit wait here and are automatically batched,
                  converted to a PDF invoice, and emailed to your supplier at
                  <strong>{{ dq.schedule_time }} ({{ dq.timezone }})</strong>.
                </p>
              </div>
              <button
                type="button"
                class="btn btn-primary btn-sm"
                [disabled]="dq.queued_count === 0 || sendingQueue()"
                (click)="sendDailyQueueNow()"
              >
                {{ sendingQueue() ? 'Sending...' : '✉ Send Scheduled Batch Now' }}
              </button>
            </div>
            @if (dq.items.length === 0) {
              <p class="sub">No Daily Items are currently below their minimum limit.</p>
            } @else {
              <div class="table-wrap pro-table-wrap">
                <table class="pro-table">
                  <thead>
                    <tr>
                      <th>Product / Brand</th>
                      <th>Category</th>
                      <th>Weight / Unit</th>
                      <th class="num-col">Available Qty</th>
                      <th class="num-col">Min Limit</th>
                      <th class="num-col">Auto-Order Qty</th>
                      <th class="num-col">Unit Price</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (grp of groupedDailyQueueItems(); track grp.product_type) {
                      <tr class="group-header-row">
                        <td colspan="7">
                          <div class="group-header-cell">
                            <span class="group-title">{{ grp.product_type }}</span>
                            @if (grp.category_name) {
                              <span class="cat-chip">{{ grp.category_name }}</span>
                            }
                            <span class="group-count">{{ grp.items.length }} {{ grp.items.length === 1 ? 'variant' : 'variants' }}</span>
                          </div>
                        </td>
                      </tr>
                      @for (q of grp.items; track q.product_id) {
                        <tr class="pro-row daily-row">
                          <td>
                            <div class="prod-name-cell prod-brand-indent">
                              <strong>{{ q.brand_name || 'Standard' }} — {{ q.product_name }}</strong>
                            </div>
                          </td>
                          <td>
                            @if (q.category_name) {
                              <span class="cat-chip">{{ q.category_name }}</span>
                            } @else {
                              <span class="muted">—</span>
                            }
                          </td>
                          <td class="unit-cell"><strong>{{ q.unit_of_measure }}</strong></td>
                          <td class="num-col"><span class="low-pill">{{ q.available_quantity }}</span></td>
                          <td class="num-col">{{ q.min_stock_threshold }}</td>
                          <td class="num-col"><strong>{{ q.reorder_quantity }}</strong></td>
                          <td class="num-col price-cell">{{ q.currency_code }} {{ q.unit_price | number:'1.2-2' }}</td>
                        </tr>
                      }
                    }
                  </tbody>
                </table>
              </div>
            }
          </section>
        }

        <section class="card">
          <h2>Automated Supplier Purchase Orders &amp; Payment Tracking</h2>
          <p class="sub">
            Track auto-emailed supplier invoices from email dispatch through supplier call confirmation,
            stock receipt, and payment completion with full date &amp; time audit history.
          </p>
          @if (poError()) {
            <div class="alert alert-error">{{ poError() }}</div>
          }
          @if (purchaseOrders().length === 0) {
            <p class="sub">No automated supplier purchase orders yet.</p>
          } @else {
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Invoice ID</th>
                    <th>Supplier</th>
                    <th>Items &amp; Total</th>
                    <th>Status</th>
                    <th>Audit Timestamps</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (po of purchaseOrders(); track po.purchase_order_id) {
                    <tr>
                      <td><strong>{{ po.invoice_reference }}</strong></td>
                      <td>
                        <div>{{ po.supplier_name }}</div>
                        <small>{{ po.supplier_email }}</small>
                      </td>
                      <td>
                        @for (it of po.items; track it.product_id) {
                          <div class="po-item">{{ it.order_quantity }}× {{ it.product_name }}</div>
                        }
                        <strong>{{ po.currency_code }} {{ po.total_amount | number:'1.2-2' }}</strong>
                      </td>
                      <td><span class="badge" [class]="'badge-' + po.status">{{ po.status }}</span></td>
                      <td class="audit-cell">
                        @if (po.email_sent_at_utc) {
                          <div><strong>Emailed:</strong> {{ po.email_sent_at_utc | date:'short' }}</div>
                        }
                        @if (po.confirmed_at_utc) {
                          <div><strong>Confirmed:</strong> {{ po.confirmed_at_utc | date:'short' }}</div>
                        }
                        @if (po.received_at_utc) {
                          <div><strong>Received:</strong> {{ po.received_at_utc | date:'short' }}</div>
                        }
                        @if (po.payment_sent_at_utc) {
                          <div><strong>Paid:</strong> {{ po.payment_sent_at_utc | date:'short' }}</div>
                        }
                        @if (po.payment_type) {
                          <div>
                            <strong>Payment:</strong> {{ po.payment_type }}
                            @if (po.payment_transaction_details) {
                              <span>— {{ po.payment_transaction_details }}</span>
                            }
                          </div>
                        }
                      </td>
                      <td class="po-actions">
                        @if (po.status === 'email_sent') {
                          <button type="button" class="btn btn-primary btn-sm" (click)="advancePo(po, 'confirmed')">
                            Mark Confirmed
                          </button>
                        }
                        @if (po.status === 'email_sent' || po.status === 'confirmed') {
                          <button type="button" class="btn btn-primary btn-sm" (click)="advancePo(po, 'received')">
                            Mark Received
                          </button>
                        }
                        @if (po.status === 'received') {
                          <div class="po-pay-box">
                            <select
                              class="po-pay-select"
                              aria-label="Payment Type"
                              [ngModel]="getPoPaymentType(po.purchase_order_id)"
                              (ngModelChange)="setPoPaymentType(po.purchase_order_id, $event)"
                            >
                              @for (pt of paymentTypes; track pt) {
                                <option [value]="pt">{{ pt }}</option>
                              }
                            </select>
                            <input
                              type="text"
                              class="po-pay-input"
                              placeholder="Transaction details / Ref #"
                              aria-label="Transaction Details"
                              [ngModel]="getPoPaymentDetails(po.purchase_order_id)"
                              (ngModelChange)="setPoPaymentDetails(po.purchase_order_id, $event)"
                            />
                            <button type="button" class="btn btn-secondary btn-sm" (click)="markPoPaid(po)">
                              Mark Payment Sent
                            </button>
                          </div>
                        }
                        @if (po.status === 'paid') {
                          <span class="ok-pill">Completed</span>
                          <button
                            type="button"
                            class="btn btn-danger-outline btn-sm"
                            (click)="openDeletePoModal(po)"
                          >
                            Delete
                          </button>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }

          @if (poToDelete(); as targetPo) {
            <div class="modal-backdrop" (click)="closeDeletePoModal()">
              <div class="modal-card" (click)="$event.stopPropagation()">
                <h3>Remove Paid Order ({{ targetPo.invoice_reference }})?</h3>
                <p class="modal-sub">
                  Choose how you would like to remove this completed order from your list:
                </p>

                <div class="delete-choice-list">
                  <div class="delete-choice">
                    <strong>Hide from list (Keep for records)</strong>
                    <p>
                      Removes this order from your screen, but safely keeps the invoice and payment
                      details saved in the database for future reference.
                    </p>
                  </div>
                  <div class="delete-choice delete-choice-danger">
                    <strong>Delete permanently</strong>
                    <p>
                      Completely erases this order and its payment record forever. This cannot be undone.
                    </p>
                  </div>
                </div>

                <div class="modal-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    [disabled]="deletingPo()"
                    (click)="closeDeletePoModal()"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    [disabled]="deletingPo()"
                    (click)="confirmDeletePo('soft')"
                  >
                    Hide from List (Keep Records)
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    [disabled]="deletingPo()"
                    (click)="confirmDeletePo('hard')"
                  >
                    Delete Permanently
                  </button>
                </div>
              </div>
            </div>
          }
        </section>

        <section class="card">
          <div class="section-head">
            <div>
              <h2>Suppliers &amp; Monthly Rate Charts</h2>
              <p class="sub">
                Manage multiple suppliers (email &amp; contact number), sync monthly Excel rate-chart emails,
                and track price increases, decreases, newly added, and discontinued products.
              </p>
            </div>
            <div class="sup-top-actions">
              <button type="button" class="btn btn-secondary btn-sm" (click)="downloadRateChartTemplate()">
                ⬇ Rate-Chart Template (.xlsx)
              </button>
              <button type="button" class="btn btn-primary btn-sm" (click)="syncSupplierEmails()">
                ✉ Sync Supplier Emails
              </button>
            </div>
          </div>

          @if (supplierToast()) {
            <div class="alert alert-success">{{ supplierToast() }}</div>
          }
          @if (supplierError()) {
            <div class="alert alert-error">{{ supplierError() }}</div>
          }

          <div class="add-supplier-row">
            <input type="text" class="form-control" placeholder="Supplier Name" [ngModel]="newSupName()" (ngModelChange)="newSupName.set($event)" />
            <input type="email" class="form-control" placeholder="Supplier Email" [ngModel]="newSupEmail()" (ngModelChange)="newSupEmail.set($event)" />
            <input type="text" class="form-control" placeholder="Contact Number" [ngModel]="newSupPhone()" (ngModelChange)="newSupPhone.set($event)" />
            <button type="button" class="btn btn-primary btn-sm" [disabled]="!newSupName() || !newSupEmail() || !newSupPhone()" (click)="addSupplier()">
              + Add Supplier
            </button>
          </div>

          @for (sup of suppliers(); track sup.supplier_id) {
            <div class="supplier-card">
              <div class="sup-header">
                <div>
                  <strong>{{ sup.supplier_name }}</strong>
                  @if (sup.is_overdue) {
                    <span class="low-pill">Overdue Rate Chart</span>
                  }
                  <div class="sup-meta">
                    {{ sup.email }} · {{ sup.contact_number }} ·
                    Last Rate Chart: {{ sup.last_rate_chart_uploaded_at_utc ? (sup.last_rate_chart_uploaded_at_utc | date:'mediumDate') : 'Never' }}
                    @if (sup.promised_next_email_date_utc) {
                      · Promised: {{ sup.promised_next_email_date_utc | date:'mediumDate' }} ({{ sup.owner_comment }})
                    }
                  </div>
                </div>
                <div class="sup-controls">
                  <input type="file" accept=".xlsx,.xlsm" (change)="onRateChartSelected(sup.supplier_id, $event)" [attr.aria-label]="'Upload rate chart for ' + sup.supplier_name" />
                  <button type="button" class="btn btn-secondary btn-sm" (click)="expandedSupplierId.set(expandedSupplierId() === sup.supplier_id ? null : sup.supplier_id)">
                    {{ expandedSupplierId() === sup.supplier_id ? 'Hide Rate Chart' : 'View Rate Chart (' + sup.rate_chart.length + ')' }}
                  </button>
                </div>
              </div>

              @if (expandedSupplierId() === sup.supplier_id) {
                <div class="table-wrap rate-table">
                  <table>
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Unit</th>
                        <th>Current Rate</th>
                        <th>Previous Rate</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (r of sup.rate_chart; track r.supplier_rate_id) {
                        <tr>
                          <td>{{ r.product_name }}</td>
                          <td>{{ r.unit_of_measure }}</td>
                          <td><strong>{{ sup.currency_code }} {{ r.supplier_unit_price | number:'1.2-2' }}</strong></td>
                          <td>
                            @if (r.previous_unit_price !== null) {
                              {{ sup.currency_code }} {{ r.previous_unit_price | number:'1.2-2' }}
                              @if (r.price_change_pct !== null) {
                                <small [class]="r.price_change_pct > 0 ? 'price-up' : 'price-down'">
                                  ({{ r.price_change_pct > 0 ? '+' : '' }}{{ r.price_change_pct }}%)
                                </small>
                              }
                            } @else {
                              —
                            }
                          </td>
                          <td>
                            @if (r.is_available) {
                              <span class="ok-pill">Available</span>
                            } @else {
                              <span class="low-pill">Discontinued</span>
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </div>
          }
        </section>
      }
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1.25rem; }
    h1 { margin: 0; font-size: 1.5rem; }
    h2 { margin: 0 0 0.65rem; font-size: 1.15rem; }
    .sub { margin: 0 0 1rem; color: var(--text-muted); font-size: 0.9rem; }
    .cards-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 1.25rem; }
    .profile-card { max-width: 100%; }
    .range-labels { display: flex; justify-content: space-between; font-size: 0.8rem; color: var(--text-muted); }
    .section-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap; }
    .supplier-bar { display: flex; align-items: flex-end; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .supplier-input { min-width: 260px; margin-bottom: 0; }
    .qty-input { width: 95px; padding: 0.35rem 0.5rem; }
    .low-pill {
      background: var(--danger-soft);
      color: var(--danger);
      padding: 0.15rem 0.55rem;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 700;
    }
    .ok-pill {
      background: var(--primary-soft);
      color: var(--primary);
      padding: 0.15rem 0.55rem;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 700;
    }
    .tag-seasonal {
      background: var(--accent-soft);
      color: #9a4d09;
      padding: 0.15rem 0.55rem;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 700;
      margin-right: 0.35rem;
    }
    .upload-actions { margin-bottom: 0.75rem; }
    .upload-row { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
    .daily-toggle { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.84rem; cursor: pointer; }
    .po-item { font-size: 0.82rem; }
    .audit-cell { font-size: 0.78rem; color: var(--text-muted); }
    .po-actions { display: flex; gap: 0.35rem; flex-wrap: wrap; }
    .po-pay-box {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      min-width: 190px;
    }
    .po-pay-select,
    .po-pay-input {
      padding: 0.35rem 0.5rem;
      border: 1px solid var(--border);
      border-radius: 6px;
      font-size: 0.82rem;
      background: #fff;
    }
    .btn-danger-outline {
      background: #fff;
      color: #c62828;
      border: 1px solid #ef9a9a;
    }
    .btn-danger-outline:hover { background: #ffebee; }
    .btn-danger {
      background: #c62828;
      color: #fff;
      border: 1px solid #b71c1c;
    }
    .btn-danger:hover { background: #b71c1c; }
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 1000;
    }
    .modal-card {
      background: #fff;
      border-radius: 12px;
      max-width: 500px;
      width: 100%;
      padding: 1.35rem 1.5rem;
      box-shadow: 0 20px 45px rgba(15, 23, 42, 0.25);
    }
    .modal-card h3 { margin: 0 0 0.4rem; font-size: 1.1rem; }
    .modal-sub { margin: 0 0 0.9rem; color: var(--text-muted); font-size: 0.9rem; }
    .delete-choice-list { display: flex; flex-direction: column; gap: 0.65rem; margin-bottom: 1.15rem; }
    .delete-choice {
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 0.65rem 0.8rem;
      background: #f8fafc;
    }
    .delete-choice strong { display: block; font-size: 0.9rem; margin-bottom: 0.2rem; }
    .delete-choice p { margin: 0; font-size: 0.82rem; color: var(--text-muted); }
    .delete-choice-danger { border-color: #fecaca; background: #fef2f2; }
    .delete-choice-danger strong { color: #b91c1c; }
    .modal-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .badge-email_sent { background: var(--warning-soft); color: #7c4a00; }
    .badge-confirmed { background: #e3f2fd; color: #0d47a1; }
    .badge-received { background: var(--accent-soft); color: #9a4d09; }
    .badge-paid { background: var(--primary-soft); color: var(--primary); }
    .queue-card { border-left: 5px solid var(--accent); }
    .muted { color: var(--text-muted); }
    .daily-row {
      background: linear-gradient(90deg, #fff6ed 0%, #ecf9f1 100%);
      box-shadow: inset 4px 0 0 #ff5722;
    }
    .grid-toolbar {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 1rem;
      flex-wrap: wrap;
      margin-bottom: 1rem;
    }
    .grid-sub { margin-bottom: 0; }
    .grid-controls { display: flex; align-items: center; gap: 0.65rem; flex-wrap: wrap; }
    .inline-saved {
      background: var(--primary-soft);
      color: var(--primary);
      padding: 0.3rem 0.7rem;
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 700;
    }
    .grid-search { width: 230px; padding: 0.45rem 0.75rem; font-size: 0.86rem; }
    .filter-pills { display: inline-flex; background: var(--surface-alt); padding: 0.2rem; border-radius: var(--radius-sm); gap: 0.2rem; }
    .fpill {
      border: none;
      background: transparent;
      padding: 0.35rem 0.75rem;
      border-radius: 6px;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--text-muted);
      cursor: pointer;
    }
    .fpill.active { background: var(--surface); color: var(--primary); box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
    .pro-table-wrap { border: 1px solid var(--border); border-radius: var(--radius-sm); overflow-x: auto; }
    .pro-table th { position: sticky; top: 0; z-index: 2; background: #f3f6f4; font-size: 0.74rem; letter-spacing: 0.05em; }
    .pro-row { transition: background 0.12s ease; }
    .pro-row:hover { background: #f8fbf9; }
    .pro-row.daily-row:hover { background: linear-gradient(90deg, #ffefe0 0%, #e1f5e9 100%); }
    .num-col { text-align: right; font-variant-numeric: tabular-nums; }
    .prod-name-cell { display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap; }
    .cat-chip {
      display: inline-block;
      background: var(--surface-alt);
      color: var(--text-muted);
      padding: 0.16rem 0.55rem;
      border-radius: 6px;
      font-size: 0.78rem;
      font-weight: 600;
    }
    .unit-cell { color: var(--text-muted); font-size: 0.84rem; }
    .price-cell { font-weight: 700; color: var(--text); }
    .stock-num { font-weight: 700; }
    .stock-low-num { color: var(--danger); }
    .pro-qty-input {
      width: 78px;
      margin-left: auto;
      text-align: center;
      padding: 0.3rem 0.4rem;
      font-weight: 600;
      font-size: 0.86rem;
    }
    .switch-toggle { display: inline-flex; align-items: center; gap: 0.45rem; cursor: pointer; position: relative; }
    .switch-toggle input { position: absolute; opacity: 0; width: 0; height: 0; }
    .switch-track {
      width: 34px;
      height: 18px;
      border-radius: 999px;
      background: #cbd5cf;
      position: relative;
      transition: background 0.18s ease;
    }
    .switch-track::after {
      content: '';
      position: absolute;
      top: 2px;
      left: 2px;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #fff;
      transition: transform 0.18s ease;
      box-shadow: 0 1px 2px rgba(0,0,0,0.2);
    }
    .switch-toggle input:checked + .switch-track { background: var(--primary); }
    .switch-toggle input:checked + .switch-track::after { transform: translateX(16px); }
    .std-label { font-size: 0.82rem; color: var(--text-muted); font-weight: 500; }
    .flashy-daily {
      display: inline-block;
      padding: 0.05rem 0.5rem;
      border-radius: 6px;
      background: linear-gradient(90deg, #ff5722, #e07a22, #147a4b, #ff5722);
      background-size: 240% 100%;
      animation: dailyFlash 4s ease infinite;
      color: #ffffff;
      font-weight: 800;
      box-shadow: 0 2px 10px rgba(255, 87, 34, 0.35);
    }
    @keyframes dailyFlash {
      0% { background-position: 0% 50%; }
      50% { background-position: 100% 50%; }
      100% { background-position: 0% 50%; }
    }
    .sup-top-actions { display: flex; gap: 0.5rem; flex-wrap: wrap; }
    .add-supplier-row {
      display: grid;
      grid-template-columns: 1fr 1fr 180px auto;
      gap: 0.6rem;
      margin-bottom: 1rem;
    }
    .supplier-card {
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 0.85rem 1rem;
      margin-bottom: 0.75rem;
    }
    .sup-header { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
    .sup-meta { font-size: 0.82rem; color: var(--text-muted); margin-top: 0.2rem; }
    .sup-controls { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
    .rate-table { margin-top: 0.75rem; }
    .price-up { color: var(--danger); font-weight: 700; }
    .price-down { color: var(--primary); font-weight: 700; }
    .group-header-row td {
      background: #f1f5f9;
      padding: 0.5rem 0.75rem;
      border-top: 2px solid #cbd5e1;
      border-bottom: 1px solid #e2e8f0;
    }
    .group-header-cell {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      flex-wrap: wrap;
    }
    .group-title { font-weight: 700; font-size: 0.95rem; color: #0f172a; }
    .group-count { font-size: 0.78rem; color: var(--text-muted); font-weight: 600; }
    .prod-brand-indent { padding-left: 0.65rem; display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; }
    .prod-sublabel { font-size: 0.78rem; color: var(--text-muted); }
    @media (max-width: 820px) {
      .add-supplier-row { grid-template-columns: 1fr; }
    }
  `],
})
export class ProfileComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  readonly auth = inject(AuthService);
  readonly config = inject(ConfigService);
  private readonly api = inject(GroceryApiService);

  readonly saving = signal(false);
  readonly successMsg = signal<string | null>(null);
  readonly errorMsg = signal<string | null>(null);

  readonly pickupRewardPct = signal(1.0);
  readonly savingStore = signal(false);
  readonly storeSuccess = signal<string | null>(null);
  readonly storeError = signal<string | null>(null);

  readonly loadingInv = signal(false);
  readonly inventorySummary = signal<StoreOwnerInventorySummary | null>(null);
  readonly inventorySearch = signal('');
  readonly inventoryFilter = signal<'all' | 'daily' | 'low'>('all');

  readonly filteredProducts = computed(() => {
    const items = this.inventorySummary()?.available_products ?? [];
    const q = this.inventorySearch().trim().toLowerCase();
    const filter = this.inventoryFilter();
    return items.filter((p) => {
      if (filter === 'daily' && !p.is_daily_item) return false;
      if (filter === 'low' && p.available_quantity >= (p.min_stock_threshold ?? 10)) return false;
      if (q) {
        return (
          p.product_name.toLowerCase().includes(q) ||
          (p.product_type ?? '').toLowerCase().includes(q) ||
          (p.brand_name ?? '').toLowerCase().includes(q) ||
          p.unit_of_measure.toLowerCase().includes(q) ||
          p.category_name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  });
  readonly groupedFilteredProducts = computed(() => {
    const groups = new Map<string, { product_type: string; category_name: string; items: StoreInventoryItem[] }>();
    for (const p of this.filteredProducts()) {
      const pType = p.product_type || p.product_name;
      let grp = groups.get(pType);
      if (!grp) {
        grp = { product_type: pType, category_name: p.category_name, items: [] };
        groups.set(pType, grp);
      }
      grp.items.push(p);
    }
    return Array.from(groups.values());
  });
  readonly groupedLowStockProducts = computed(() => {
    const groups = new Map<string, { product_type: string; category_name: string; items: StoreInventoryItem[] }>();
    for (const p of this.inventorySummary()?.low_stock_products ?? []) {
      const pType = p.product_type || p.product_name;
      let grp = groups.get(pType);
      if (!grp) {
        grp = { product_type: pType, category_name: p.category_name, items: [] };
        groups.set(pType, grp);
      }
      grp.items.push(p);
    }
    return Array.from(groups.values());
  });
  readonly groupedDailyQueueItems = computed(() => {
    const groups = new Map<string, { product_type: string; category_name: string; items: DailyReorderQueueItem[] }>();
    for (const q of this.dailyQueue()?.items ?? []) {
      const pType = q.product_type || q.product_name;
      let grp = groups.get(pType);
      if (!grp) {
        grp = { product_type: pType, category_name: q.category_name ?? '', items: [] };
        groups.set(pType, grp);
      }
      grp.items.push(q);
    }
    return Array.from(groups.values());
  });
  readonly restockQuantities = signal<Record<number, number | undefined>>({});
  readonly supplierName = signal('GreenBasket Wholesale Supplier');
  readonly supplierEmail = signal('');
  readonly generatingInvoice = signal(false);
  readonly invoiceError = signal<string | null>(null);

  readonly purchaseOrders = signal<SupplierPurchaseOrder[]>([]);
  readonly poError = signal<string | null>(null);
  readonly paymentTypes: PoPaymentType[] = ['GPay', 'Cheque', 'Card', 'Bank Pay'];
  readonly poPaymentTypes = signal<Record<number, PoPaymentType>>({});
  readonly poPaymentDetails = signal<Record<number, string>>({});
  readonly poToDelete = signal<SupplierPurchaseOrder | null>(null);
  readonly deletingPo = signal(false);
  readonly dailyToast = signal<string | null>(null);
  readonly dailyQueue = signal<DailyReorderQueueResponse | null>(null);
  readonly sendingQueue = signal(false);

  readonly suppliers = signal<SupplierRecord[]>([]);
  readonly expandedSupplierId = signal<number | null>(null);
  readonly newSupName = signal('');
  readonly newSupEmail = signal('');
  readonly newSupPhone = signal('');
  readonly supplierToast = signal<string | null>(null);
  readonly supplierError = signal<string | null>(null);

  readonly selectedExcel = signal<File | null>(null);
  readonly selectedPdf = signal<File | null>(null);
  readonly uploadingExcel = signal(false);
  readonly uploadingPdf = signal(false);
  readonly uploadResult = signal<InventoryUploadResult | null>(null);
  readonly uploadError = signal<string | null>(null);
  readonly salesPeriod = signal<'today' | '7d' | '30d' | 'all'>('all');
  readonly salesReport = signal<ItemSalesReportResponse | null>(null);
  readonly expiringBatches = signal<InventoryBatchItem[]>([]);
  readonly showAddBatch = signal(false);
  readonly newBatchProductId = signal(1);
  readonly newBatchNumber = signal('');
  readonly newBatchQty = signal(10);
  readonly newBatchExpiry = signal('');
  readonly profitReport = signal<ProfitAndDeadStockReport | null>(null);
  readonly auditLogs = signal<ActivityAuditLogItem[]>([]);
  readonly auditPage = signal(1);
  readonly auditHasMore = signal(false);
  readonly pagedProducts = signal<StoreInventoryItem[]>([]);
  readonly pagedTotal = signal(0);
  readonly pagedPage = signal(1);
  readonly pagedHasMore = signal(false);
  readonly loadingPaged = signal(false);

  readonly minPct = () => this.config.config()?.wallet_pickup_min_pct ?? 0.2;
  readonly maxPct = () => this.config.config()?.wallet_pickup_max_pct ?? 1.0;

  readonly form = this.fb.nonNullable.group({
    full_name: ['', [Validators.required, Validators.minLength(2)]],
    timezone: ['Asia/Kolkata', [Validators.required]],
    phone_number: [''],
    whatsapp_opt_in: [true],
  });

  ngOnInit(): void {
    const user = this.auth.currentUser();
    if (user) {
      this.form.patchValue({
        full_name: user.full_name,
        timezone: user.timezone,
        phone_number: user.phone_number ?? '',
        whatsapp_opt_in: user.whatsapp_opt_in ?? true,
      });
      if (user.store_pickup_reward_pct != null) {
        this.pickupRewardPct.set(Number(user.store_pickup_reward_pct));
      }
      if (user.store_supplier_name) {
        this.supplierName.set(user.store_supplier_name);
      }
      if (user.store_supplier_email) {
        this.supplierEmail.set(user.store_supplier_email);
      }
      if (user.role === 'store_owner') {
        this.loadInventory();
        this.loadPagedInventory(true);
        this.loadPurchaseOrders();
        this.loadSuppliers();
        this.loadDailyQueue();
        this.loadItemSalesReport();
        this.loadExpiringBatches();
        this.loadProfitReport();
        this.loadAuditLogs(true);
      }
    }
  }

  loadPagedInventory(reset = false): void {
    const nextPage = reset ? 1 : this.pagedPage() + 1;
    this.loadingPaged.set(true);
    this.api
      .getStoreOwnerInventoryPaged(nextPage, 25, this.inventorySearch(), this.inventoryFilter())
      .subscribe({
        next: (res) => {
          this.pagedProducts.set(reset ? res.items : [...this.pagedProducts(), ...res.items]);
          this.pagedTotal.set(res.total);
          this.pagedPage.set(res.page);
          this.pagedHasMore.set(res.has_more);
          this.loadingPaged.set(false);
        },
        error: () => this.loadingPaged.set(false),
      });
  }

  loadNextInventoryPage(): void {
    this.loadPagedInventory(false);
  }

  loadExpiringBatches(): void {
    this.api.getExpiringBatches(5).subscribe({
      next: (list) => this.expiringBatches.set(list),
    });
  }

  submitNewBatch(): void {
    const pid = this.newBatchProductId();
    const bNum = this.newBatchNumber().trim();
    const exp = this.newBatchExpiry();
    if (!pid || !bNum || !exp) return;
    this.api
      .createBatch({
        product_id: pid,
        batch_number: bNum,
        quantity: this.newBatchQty(),
        expiry_date_utc: new Date(exp).toISOString(),
      })
      .subscribe({
        next: () => {
          this.showAddBatch.set(false);
          this.newBatchNumber.set('');
          this.loadExpiringBatches();
          this.loadAuditLogs(true);
        },
      });
  }

  applyBatchDiscount(b: InventoryBatchItem): void {
    this.api.discountBatch(b.batch_id, 20).subscribe({
      next: () => {
        this.loadExpiringBatches();
        this.loadInventory(true);
        this.loadAuditLogs(true);
      },
    });
  }

  markBatchReturned(b: InventoryBatchItem): void {
    this.api.returnBatch(b.batch_id).subscribe({
      next: () => {
        this.loadExpiringBatches();
        this.loadInventory(true);
        this.loadProfitReport();
        this.loadAuditLogs(true);
      },
    });
  }

  loadProfitReport(): void {
    this.api.getProfitAndDeadStockReport(30).subscribe({
      next: (res) => this.profitReport.set(res),
    });
  }

  loadAuditLogs(reset = false): void {
    const page = reset ? 1 : this.auditPage() + 1;
    this.api.getAuditLogs(page, 20).subscribe({
      next: (res) => {
        this.auditLogs.set(reset ? res.items : [...this.auditLogs(), ...res.items]);
        this.auditPage.set(res.page);
        this.auditHasMore.set(res.has_more);
      },
    });
  }

  loadMoreAuditLogs(): void {
    this.loadAuditLogs(false);
  }

  setSalesPeriod(period: 'today' | '7d' | '30d' | 'all'): void {
    this.salesPeriod.set(period);
    this.loadItemSalesReport();
  }

  loadItemSalesReport(): void {
    this.api.getItemSalesReport(this.salesPeriod()).subscribe({
      next: (res) => this.salesReport.set(res),
    });
  }

  downloadSalesPdf(): void {
    const p = this.salesPeriod();
    this.api.downloadItemSalesPdf(p).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `item_sales_report_${p}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      },
    });
  }

  downloadSalesExcel(): void {
    const p = this.salesPeriod();
    this.api.downloadItemSalesExcel(p).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `item_sales_report_${p}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
      },
    });
  }

  save(): void {
    if (this.form.invalid) return;
    this.saving.set(true);
    this.successMsg.set(null);
    this.errorMsg.set(null);
    this.auth.updateProfile(this.form.getRawValue()).subscribe({
      next: () => {
        this.saving.set(false);
        this.successMsg.set('Profile updated successfully.');
      },
      error: (err) => {
        this.saving.set(false);
        this.errorMsg.set(err?.error?.error?.message || 'Unable to update profile.');
      },
    });
  }

  saveStoreReward(): void {
    this.savingStore.set(true);
    this.storeSuccess.set(null);
    this.storeError.set(null);
    this.api
      .updateStoreSettings(this.pickupRewardPct(), this.supplierName(), this.supplierEmail())
      .subscribe({
        next: (store) => {
          this.savingStore.set(false);
          this.pickupRewardPct.set(Number(store.pickup_reward_pct));
          const cur = this.auth.currentUser();
          if (cur) {
            this.auth.currentUser.set({
              ...cur,
              store_pickup_reward_pct: store.pickup_reward_pct,
              store_supplier_name: store.supplier_name,
              store_supplier_email: store.supplier_email,
            });
          }
          this.storeSuccess.set(`Store reward (${store.pickup_reward_pct}%) & supplier settings saved.`);
        },
        error: (err) => {
          this.savingStore.set(false);
          this.storeError.set(err?.error?.error?.message || 'Unable to update store settings.');
        },
      });
  }

  loadPurchaseOrders(): void {
    this.api.getSupplierPurchaseOrders().subscribe({
      next: (list) => this.purchaseOrders.set(list),
    });
  }

  loadDailyQueue(): void {
    this.api.getDailyReorderQueue().subscribe({
      next: (q) => this.dailyQueue.set(q),
    });
  }

  sendDailyQueueNow(): void {
    this.sendingQueue.set(true);
    this.dailyToast.set(null);
    this.api.sendDailyReorderNow().subscribe({
      next: (res) => {
        this.sendingQueue.set(false);
        if (res.sent && res.purchase_order) {
          this.dailyToast.set(
            `Scheduled batch sent! Invoice ${res.purchase_order.invoice_reference} emailed to ${res.purchase_order.supplier_email}.`
          );
          this.loadPurchaseOrders();
          this.loadDailyQueue();
        }
      },
      error: () => {
        this.sendingQueue.set(false);
      },
    });
  }

  loadSuppliers(): void {
    this.api.getStoreSuppliers().subscribe({
      next: (list) => this.suppliers.set(list),
    });
  }

  addSupplier(): void {
    this.supplierError.set(null);
    this.supplierToast.set(null);
    this.api
      .createStoreSupplier({
        supplier_name: this.newSupName(),
        email: this.newSupEmail(),
        contact_number: this.newSupPhone(),
      })
      .subscribe({
        next: (sup) => {
          this.newSupName.set('');
          this.newSupEmail.set('');
          this.newSupPhone.set('');
          this.supplierToast.set(`Supplier "${sup.supplier_name}" added with baseline rate chart.`);
          this.loadSuppliers();
        },
        error: (err) => {
          this.supplierError.set(err?.error?.error?.message || 'Unable to add supplier.');
        },
      });
  }

  downloadRateChartTemplate(): void {
    this.api.downloadRateChartTemplate().subscribe((blob) => {
      this.triggerDownload(blob, 'supplier_rate_chart_template.xlsx');
    });
  }

  onRateChartSelected(supplierId: number, event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.supplierError.set(null);
    this.supplierToast.set(null);
    this.api.uploadSupplierRateChart(supplierId, file).subscribe({
      next: (res: SupplierRateUploadResult) => {
        this.supplierToast.set(
          `Rate chart updated for ${res.supplier_name}: +${res.price_increased} increased, ${res.price_decreased} decreased, ${res.newly_added} new, ${res.discontinued} discontinued.`
        );
        this.loadSuppliers();
      },
      error: (err) => {
        this.supplierError.set(err?.error?.error?.message || 'Failed to upload supplier rate chart.');
      },
    });
  }

  syncSupplierEmails(): void {
    this.supplierError.set(null);
    this.supplierToast.set(null);
    this.api.syncSupplierEmails().subscribe({
      next: (res) => {
        this.supplierToast.set(
          res.message || `Synced ${res.synced_suppliers ?? 0} supplier rate-chart email(s).`
        );
        this.loadSuppliers();
      },
      error: (err) => {
        this.supplierError.set(err?.error?.error?.message || 'Failed to sync supplier emails.');
      },
    });
  }

  private patchLocalProduct(
    productId: number,
    patch: Partial<StoreInventoryItem>
  ): void {
    const cur = this.inventorySummary();
    if (!cur) return;
    const target = cur.available_products.find((p) => p.product_id === productId);
    if (target) {
      Object.assign(target, patch);
    }
  }

  onToggleDailyItem(item: StoreInventoryItem, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.dailyToast.set(null);
    const minVal = item.min_stock_threshold && item.min_stock_threshold > 0 ? item.min_stock_threshold : 1;
    const reorderVal = checked ? (item.auto_reorder_quantity && item.auto_reorder_quantity > 0 ? item.auto_reorder_quantity : 1) : 0;

    // Update UI immediately without flickering the grid
    this.patchLocalProduct(item.product_id, {
      is_daily_item: checked,
      min_stock_threshold: minVal,
      auto_reorder_quantity: reorderVal,
    });

    this.api
      .toggleDailyItem(item.product_id, checked, minVal, reorderVal)
      .subscribe({
        next: (res) => {
          if (res.queued_for_5pm) {
            this.dailyToast.set(
              `${item.product_name} is below its minimum limit (${res.min_stock_threshold}) and added to the 5:00 PM sending queue (qty: ${res.auto_reorder_quantity}).`
            );
          }
          this.loadInventory(true);
          this.loadDailyQueue();
        },
      });
  }

  onMinThresholdChange(item: StoreInventoryItem, event: Event): void {
    const val = Math.max(1, Number((event.target as HTMLInputElement).value) || 1);
    this.dailyToast.set(null);
    this.patchLocalProduct(item.product_id, { min_stock_threshold: val });

    this.api
      .toggleDailyItem(item.product_id, !!item.is_daily_item, val, item.auto_reorder_quantity)
      .subscribe({
        next: (res) => {
          this.dailyToast.set(`Minimum stock limit for ${item.product_name} updated to ${res.min_stock_threshold}.`);
          this.loadInventory(true);
          this.loadDailyQueue();
        },
      });
  }

  onAutoReorderQtyChange(item: StoreInventoryItem, event: Event): void {
    const val = Math.max(1, Number((event.target as HTMLInputElement).value) || 1);
    this.dailyToast.set(null);
    this.patchLocalProduct(item.product_id, { auto_reorder_quantity: val });

    this.api
      .toggleDailyItem(item.product_id, !!item.is_daily_item, item.min_stock_threshold, val)
      .subscribe({
        next: (res) => {
          this.dailyToast.set(`Auto-order quantity for ${item.product_name} updated to ${res.auto_reorder_quantity}.`);
          this.loadInventory(true);
          this.loadDailyQueue();
        },
      });
  }

  getPoPaymentType(poId: number): PoPaymentType {
    return this.poPaymentTypes()[poId] ?? 'GPay';
  }

  setPoPaymentType(poId: number, paymentType: PoPaymentType): void {
    this.poPaymentTypes.update((cur) => ({ ...cur, [poId]: paymentType }));
  }

  getPoPaymentDetails(poId: number): string {
    return this.poPaymentDetails()[poId] ?? '';
  }

  setPoPaymentDetails(poId: number, details: string): void {
    this.poPaymentDetails.update((cur) => ({ ...cur, [poId]: details }));
  }

  markPoPaid(po: SupplierPurchaseOrder): void {
    const paymentType = this.getPoPaymentType(po.purchase_order_id);
    const details = this.getPoPaymentDetails(po.purchase_order_id).trim();
    if (!details) {
      this.poError.set(`Please enter transaction details for ${paymentType}.`);
      return;
    }
    this.advancePo(po, 'paid', paymentType, details);
  }

  advancePo(
    po: SupplierPurchaseOrder,
    stage: 'confirmed' | 'received' | 'paid',
    paymentType?: PoPaymentType,
    paymentTransactionDetails?: string
  ): void {
    this.poError.set(null);
    this.api
      .advancePurchaseOrderStage(po.purchase_order_id, stage, paymentType, paymentTransactionDetails)
      .subscribe({
      next: (updated) => {
        this.purchaseOrders.set(
          this.purchaseOrders().map((p) =>
            p.purchase_order_id === updated.purchase_order_id ? updated : p
          )
        );
        if (stage === 'received') {
          this.loadInventory();
        }
      },
      error: (err) => {
        this.poError.set(err?.error?.error?.message || 'Unable to update purchase order stage.');
      },
    });
  }

  openDeletePoModal(po: SupplierPurchaseOrder): void {
    this.poError.set(null);
    this.poToDelete.set(po);
  }

  closeDeletePoModal(): void {
    if (this.deletingPo()) return;
    this.poToDelete.set(null);
  }

  confirmDeletePo(mode: 'soft' | 'hard'): void {
    const po = this.poToDelete();
    if (!po) return;
    this.deletingPo.set(true);
    this.poError.set(null);
    this.api.deletePurchaseOrder(po.purchase_order_id, mode).subscribe({
      next: () => {
        this.purchaseOrders.set(
          this.purchaseOrders().filter((p) => p.purchase_order_id !== po.purchase_order_id)
        );
        this.deletingPo.set(false);
        this.poToDelete.set(null);
      },
      error: (err) => {
        this.deletingPo.set(false);
        this.poError.set(err?.error?.error?.message || 'Unable to remove purchase order.');
      },
    });
  }

  loadInventory(silent = false): void {
    if (!silent) {
      this.loadingInv.set(true);
    }
    this.api.getStoreOwnerInventory().subscribe({
      next: (summary) => {
        if (silent) {
          const cur = this.inventorySummary();
          if (cur) {
            cur.low_stock_count = summary.low_stock_count;
            cur.low_stock_products = summary.low_stock_products;
          } else {
            this.inventorySummary.set(summary);
          }
        } else {
          this.inventorySummary.set(summary);
        }
        const qtyMap: Record<number, number | undefined> = {};
        for (const item of summary.low_stock_products) {
          qtyMap[item.product_id] = item.recommended_order_qty;
        }
        this.restockQuantities.set(qtyMap);
        if (!silent) {
          this.loadingInv.set(false);
        }
      },
      error: () => {
        if (!silent) {
          this.loadingInv.set(false);
        }
      },
    });
  }

  setRestockQty(productId: number, qty: number): void {
    const next = { ...this.restockQuantities(), [productId]: Math.max(1, qty || 1) };
    this.restockQuantities.set(next);
  }

  generateSupplierInvoice(): void {
    const summary = this.inventorySummary();
    if (!summary || summary.low_stock_products.length === 0) return;

    const items = summary.low_stock_products.map((p) => ({
      product_id: p.product_id,
      order_quantity: this.restockQuantities()[p.product_id] ?? summary.default_restock_quantity,
    }));

    this.generatingInvoice.set(true);
    this.invoiceError.set(null);
    this.api.downloadSupplierInvoicePdf(this.supplierName(), items).subscribe({
      next: (blob) => {
        this.generatingInvoice.set(false);
        this.triggerDownload(blob, 'supplier_restock_invoice.pdf');
      },
      error: (err) => {
        this.generatingInvoice.set(false);
        this.invoiceError.set(err?.error?.error?.message || 'Failed to generate supplier invoice.');
      },
    });
  }

  downloadTemplate(): void {
    this.api.downloadExcelTemplate().subscribe((blob) => {
      this.triggerDownload(blob, 'greenbasket_inventory_template.xlsx');
    });
  }

  onExcelSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.selectedExcel.set(input.files?.[0] ?? null);
  }

  onPdfSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.selectedPdf.set(input.files?.[0] ?? null);
  }

  uploadExcel(): void {
    const file = this.selectedExcel();
    if (!file) return;
    this.uploadingExcel.set(true);
    this.uploadError.set(null);
    this.uploadResult.set(null);
    this.api.uploadInventoryExcel(file).subscribe({
      next: (res) => {
        this.uploadingExcel.set(false);
        this.uploadResult.set(res);
        this.selectedExcel.set(null);
        this.loadInventory();
      },
      error: (err) => {
        this.uploadingExcel.set(false);
        this.uploadError.set(err?.error?.error?.message || 'Failed to process Excel file.');
      },
    });
  }

  uploadPdf(): void {
    const file = this.selectedPdf();
    if (!file) return;
    this.uploadingPdf.set(true);
    this.uploadError.set(null);
    this.uploadResult.set(null);
    this.api.uploadInventoryPdf(file).subscribe({
      next: (res) => {
        this.uploadingPdf.set(false);
        this.uploadResult.set(res);
        this.selectedPdf.set(null);
        this.loadInventory();
      },
      error: (err) => {
        this.uploadingPdf.set(false);
        this.uploadError.set(err?.error?.error?.message || 'Failed to process PDF invoice.');
      },
    });
  }

  private triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
}
