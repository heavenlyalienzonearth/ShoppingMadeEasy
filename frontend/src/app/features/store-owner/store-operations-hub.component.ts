import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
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
import { GroceryApiService } from '../../core/services/grocery-api.service';

type HubTab =
  | 'products'
  | 'low_stock'
  | 'sales_report'
  | 'batches'
  | 'profit_report'
  | 'daily_auto'
  | 'suppliers_audit';

@Component({
  selector: 'app-store-operations-hub',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="page">
      @switch (activeTab()) {
        @case ('products') {
          <div class="cards-grid">
            <section class="card">
              <h2>Upload Excel (.xlsx) — Refill or Add Seasonal Products</h2>
              <p class="sub">
                Columns: <code>product_name</code>, <code>product_type</code>, <code>brand_name</code>,
                <code>category_name</code>, <code>unit_of_measure</code>, <code>quantity</code>,
                <code>unit_price</code>, <code>description</code>, <code>is_seasonal</code>.
              </p>
              <div class="upload-actions">
                <button type="button" class="btn btn-secondary btn-sm" (click)="downloadTemplate()">
                  ⬇ Download Sample Template (.xlsx)
                </button>
              </div>
              <div class="upload-row">
                <input type="file" accept=".xlsx,.xlsm" (change)="onExcelSelected($event)" aria-label="Choose Excel file" />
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
                Upload a paid supplier invoice PDF to automatically refill existing products and insert new or seasonal products.
              </p>
              <div class="upload-row">
                <input type="file" accept=".pdf" (change)="onPdfSelected($event)" aria-label="Choose Paid Invoice PDF" />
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
                    (ngModelChange)="onInventorySearchChange($event)"
                    aria-label="Filter store products"
                  />
                  <div class="filter-pills" role="group" aria-label="Inventory quick filters">
                    <button type="button" class="fpill" [class.active]="inventoryFilter() === 'all'" (click)="setInventoryFilter('all')">All</button>
                    <button type="button" class="fpill" [class.active]="inventoryFilter() === 'daily'" (click)="setInventoryFilter('daily')">Daily</button>
                    <button type="button" class="fpill" [class.active]="inventoryFilter() === 'low'" (click)="setInventoryFilter('low')">Low Stock</button>
                  </div>
                  <button type="button" class="btn btn-secondary btn-sm" (click)="toggleExpandAllProducts()">
                    {{ allProductGroupsExpanded() ? 'Collapse All' : 'Expand All' }}
                  </button>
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
                      <tr
                        class="group-header-row clickable-group"
                        [class.seasonal-group-row]="grp.has_seasonal"
                        (click)="toggleProductGroup(grp.product_type)"
                        [attr.aria-expanded]="isProductGroupExpanded(grp.product_type)"
                      >
                        <td colspan="9">
                          <div class="group-header-cell">
                            <span class="group-chev">{{ isProductGroupExpanded(grp.product_type) ? '▾' : '▸' }}</span>
                            <span class="group-title">{{ grp.product_type }}</span>
                            <span class="cat-chip" [class.seasonal-chip]="grp.has_seasonal">{{ grp.category_name }}</span>
                            @if (grp.has_seasonal) {
                              <span class="tag-seasonal">✨ Seasonal &amp; New</span>
                            }
                            <span class="group-count">{{ grp.items.length }} {{ grp.items.length === 1 ? 'variant' : 'variants' }}</span>
                          </div>
                        </td>
                      </tr>
                      @if (isProductGroupExpanded(grp.product_type)) {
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
                              <input type="checkbox" [checked]="!!p.is_daily_item" (change)="onToggleDailyItem(p, $event)" />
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
                    }
                  </tbody>
                </table>
              </div>
              @if (pagedTotal() > 0) {
                <div class="pager-bar">
                  <span class="sub" style="margin:0;">Showing {{ pagedProducts().length }} of {{ pagedTotal() }} SKUs (server-side lazy loading)</span>
                  @if (pagedHasMore()) {
                    <button type="button" class="btn btn-secondary btn-sm" [disabled]="loadingPaged()" (click)="loadNextInventoryPage()">
                      {{ loadingPaged() ? 'Loading...' : 'Load More SKUs (+25)' }}
                    </button>
                  }
                </div>
              }
            </section>
          }
        }

        @case ('low_stock') {
          <section class="card">
            <div class="section-head">
              <div>
                <h2>Low Stock &amp; Quick Restock</h2>
                <p class="sub">
                  Non-daily products below their per-product minimum stock limit. Adjust reorder quantities and generate a PDF invoice.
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
                  <button type="button" class="btn btn-primary" [disabled]="generatingInvoice()" (click)="generateSupplierInvoice()">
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
        }

        @case ('sales_report') {
          <section class="card">
            <div class="grid-toolbar">
              <div>
                <h2>📊 Item-Wise Product Sales Report (Highest → Lowest)</h2>
                <p class="sub grid-sub">Founder-ready color report ranking every product sold from highest to lowest revenue.</p>
              </div>
              <div class="grid-controls">
                <div class="filter-pills" role="group" aria-label="Sales report period">
                  <button type="button" class="fpill" [class.active]="salesPeriod() === 'today'" (click)="setSalesPeriod('today')">Today</button>
                  <button type="button" class="fpill" [class.active]="salesPeriod() === '7d'" (click)="setSalesPeriod('7d')">7 Days</button>
                  <button type="button" class="fpill" [class.active]="salesPeriod() === '30d'" (click)="setSalesPeriod('30d')">30 Days</button>
                  <button type="button" class="fpill" [class.active]="salesPeriod() === 'all'" (click)="setSalesPeriod('all')">All Time</button>
                </div>
                <button type="button" class="btn btn-primary btn-sm" (click)="downloadSalesPdf()">📄 Download Color PDF</button>
                <button type="button" class="btn btn-secondary btn-sm" (click)="downloadSalesExcel()">📊 Download Color Excel (.xlsx)</button>
                <button type="button" class="btn btn-primary btn-sm" (click)="downloadClosingPnlExcel()">🌙 Today's Closing P&amp;L (.xlsx)</button>
              </div>
            </div>

            @if (salesReport(); as sr) {
              <div class="pill-row">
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
        }

        @case ('batches') {
          <section class="card">
            <div class="grid-toolbar">
              <div>
                <h2>⏰ Expiring Soon (Next 5 Days)</h2>
                <p class="sub grid-sub">Track Milk, Paneer, and Produce batches expiring soon so you can discount or return them before wastage.</p>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" (click)="showAddBatch.set(!showAddBatch())">
                {{ showAddBatch() ? 'Close' : '+ Add Batch' }}
              </button>
            </div>

            @if (showAddBatch()) {
              <div class="batch-form">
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
                        <td class="po-actions">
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
        }

        @case ('profit_report') {
          <div class="subtab-bar" role="tablist" aria-label="Profit Margin, Dead-Stock and Wastage Sub-tabs">
            <button
              type="button"
              role="tab"
              class="subtab-btn subtab-profit"
              [class.active]="profitSubTab() === 'margin'"
              (click)="profitSubTab.set('margin')"
            >
              💰 Profit Margin ({{ profitReport()?.margin_items?.length ?? 0 }})
            </button>
            <button
              type="button"
              role="tab"
              class="subtab-btn subtab-dead"
              [class.active]="profitSubTab() === 'dead_stock'"
              (click)="profitSubTab.set('dead_stock')"
            >
              📦 Dead-Stock ({{ profitReport()?.dead_stock_count ?? 0 }})
            </button>
            <button
              type="button"
              role="tab"
              class="subtab-btn subtab-waste"
              [class.active]="profitSubTab() === 'wastage'"
              (click)="profitSubTab.set('wastage')"
            >
              🗑️ Wastage ({{ profitReport()?.wastage_items?.length ?? 0 }})
            </button>
          </div>

          @if (profitReport(); as pr) {
            @switch (profitSubTab()) {
              @case ('margin') {
                <section class="card report-card report-profit">
                  <div class="section-head">
                    <div>
                      <h2>💰 Profit Margin Report ({{ pr.days }} Days)</h2>
                      <p class="sub">Compares Supplier Rate-Chart cost vs. Store Selling Price to show real profit per brand &amp; weight.</p>
                    </div>
                    <span class="badge-profit">Realized Profit</span>
                  </div>
                  <div class="kpi-strip">
                    <div class="kpi-box kpi-green">
                      <span class="kpi-lbl">Total Realized Profit</span>
                      <strong class="kpi-val">{{ pr.currency_code }} {{ pr.total_realized_profit | number:'1.2-2' }}</strong>
                    </div>
                    <div class="kpi-box kpi-slate">
                      <span class="kpi-lbl">Products Analyzed</span>
                      <strong class="kpi-val">{{ pr.margin_items.length }} SKUs</strong>
                    </div>
                  </div>
                  <div class="table-wrap pro-table-wrap">
                    <table class="pro-table">
                      <thead>
                        <tr>
                          <th>Product &amp; Brand</th>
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
                        @for (m of pr.margin_items; track m.product_id) {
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

              @case ('dead_stock') {
                <section class="card report-card report-dead">
                  <div class="section-head">
                    <div>
                      <h2>📦 Dead-Stock &amp; Slow-Moving Capital ({{ pr.days }} Days)</h2>
                      <p class="sub">Active shelf inventory with 0–1 units sold in the last {{ pr.days }} days, tying up working capital.</p>
                    </div>
                    <span class="badge-dead">Slow-Moving Capital</span>
                  </div>
                  <div class="kpi-strip">
                    <div class="kpi-box kpi-amber">
                      <span class="kpi-lbl">Dead-Stock SKUs</span>
                      <strong class="kpi-val">{{ pr.dead_stock_count }} SKUs</strong>
                    </div>
                    <div class="kpi-box kpi-amber">
                      <span class="kpi-lbl">Capital Tied Up (at Cost)</span>
                      <strong class="kpi-val">{{ pr.currency_code }} {{ pr.dead_stock_capital | number:'1.2-2' }}</strong>
                    </div>
                  </div>
                  @if (pr.dead_stock_items.length === 0) {
                    <p class="sub">Great news! No dead-stock items found for this period.</p>
                  } @else {
                    <div class="table-wrap pro-table-wrap">
                      <table class="pro-table">
                        <thead>
                          <tr>
                            <th>Product &amp; Brand</th>
                            <th>Unit</th>
                            <th class="num-col">In Stock</th>
                            <th class="num-col">Sold ({{ pr.days }}d)</th>
                            <th class="num-col">Supplier Cost</th>
                            <th class="num-col">Selling Price</th>
                            <th class="num-col">Tied-Up Capital</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (d of pr.dead_stock_items; track d.product_id) {
                            <tr class="pro-row">
                              <td><strong>{{ d.brand_name }} — {{ d.product_name }}</strong></td>
                              <td>{{ d.unit_of_measure }}</td>
                              <td class="num-col"><strong>{{ d.available_quantity }}</strong></td>
                              <td class="num-col">{{ d.units_sold }}</td>
                              <td class="num-col">{{ pr.currency_code }} {{ d.supplier_cost | number:'1.2-2' }}</td>
                              <td class="num-col">{{ pr.currency_code }} {{ d.selling_price | number:'1.2-2' }}</td>
                              <td class="num-col"><span class="warn-pill">{{ pr.currency_code }} {{ d.tied_up_capital | number:'1.2-2' }}</span></td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  }
                </section>
              }

              @case ('wastage') {
                <section class="card report-card report-waste">
                  <div class="section-head">
                    <div>
                      <h2>🗑️ Wastage &amp; Write-Off Report ({{ pr.days }} Days)</h2>
                      <p class="sub">Expired or returned perishable batches and total cost lost to wastage.</p>
                    </div>
                    <span class="badge-waste">Wastage Cost</span>
                  </div>
                  <div class="kpi-strip">
                    <div class="kpi-box kpi-rose">
                      <span class="kpi-lbl">Wasted Units</span>
                      <strong class="kpi-val">{{ pr.wastage_units }} units</strong>
                    </div>
                    <div class="kpi-box kpi-rose">
                      <span class="kpi-lbl">Total Wastage Cost</span>
                      <strong class="kpi-val">{{ pr.currency_code }} {{ pr.wastage_cost | number:'1.2-2' }}</strong>
                    </div>
                  </div>
                  @if (!pr.wastage_items || pr.wastage_items.length === 0) {
                    <p class="sub">Zero wastage recorded! No expired or returned batches.</p>
                  } @else {
                    <div class="table-wrap pro-table-wrap">
                      <table class="pro-table">
                        <thead>
                          <tr>
                            <th>Product &amp; Brand</th>
                            <th>Batch #</th>
                            <th>Unit</th>
                            <th>Status</th>
                            <th>Expiry Date</th>
                            <th class="num-col">Wasted Qty</th>
                            <th class="num-col">Unit Cost</th>
                            <th class="num-col">Wastage Cost</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (w of pr.wastage_items; track w.batch_id) {
                            <tr class="pro-row">
                              <td><strong>{{ w.brand_name }} — {{ w.product_name }}</strong></td>
                              <td><code>{{ w.batch_number }}</code></td>
                              <td>{{ w.unit_of_measure }}</td>
                              <td><span class="low-pill">{{ w.status }}</span></td>
                              <td>{{ w.expiry_date_utc | date:'mediumDate' }}</td>
                              <td class="num-col">{{ w.remaining_quantity }}</td>
                              <td class="num-col">{{ pr.currency_code }} {{ w.unit_cost | number:'1.2-2' }}</td>
                              <td class="num-col"><span class="low-pill">{{ pr.currency_code }} {{ w.wastage_cost | number:'1.2-2' }}</span></td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  }
                </section>
              }
            }
          } @else {
            <div class="card">Loading Profit Margin, Dead-Stock &amp; Wastage Report...</div>
          }
        }

        @case ('daily_auto') {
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
                          @if (po.email_sent_at_utc) { <div><strong>Emailed:</strong> {{ po.email_sent_at_utc | date:'short' }}</div> }
                          @if (po.confirmed_at_utc) { <div><strong>Confirmed:</strong> {{ po.confirmed_at_utc | date:'short' }}</div> }
                          @if (po.received_at_utc) { <div><strong>Received:</strong> {{ po.received_at_utc | date:'short' }}</div> }
                          @if (po.payment_sent_at_utc) { <div><strong>Paid:</strong> {{ po.payment_sent_at_utc | date:'short' }}</div> }
                          @if (po.payment_type) { <div><strong>Payment:</strong> {{ po.payment_type }} {{ po.payment_transaction_details ? '— ' + po.payment_transaction_details : '' }}</div> }
                        </td>
                        <td class="po-actions">
                          @if (po.status === 'email_sent') {
                            <button type="button" class="btn btn-primary btn-sm" (click)="advancePo(po, 'confirmed')">Mark Confirmed</button>
                          }
                          @if (po.status === 'email_sent' || po.status === 'confirmed') {
                            <button type="button" class="btn btn-primary btn-sm" (click)="advancePo(po, 'received')">Mark Received</button>
                          }
                          @if (po.status === 'received') {
                            <div class="po-pay-box">
                              <select class="po-pay-select" [ngModel]="getPoPaymentType(po.purchase_order_id)" (ngModelChange)="setPoPaymentType(po.purchase_order_id, $event)">
                                @for (pt of paymentTypes; track pt) { <option [value]="pt">{{ pt }}</option> }
                              </select>
                              <input type="text" class="po-pay-input" placeholder="Transaction details / Ref #" [ngModel]="getPoPaymentDetails(po.purchase_order_id)" (ngModelChange)="setPoPaymentDetails(po.purchase_order_id, $event)" />
                              <button type="button" class="btn btn-secondary btn-sm" (click)="markPoPaid(po)">Mark Payment Sent</button>
                            </div>
                          }
                          @if (po.status === 'paid') {
                            <span class="ok-pill">Completed</span>
                            <button type="button" class="btn btn-primary btn-sm" (click)="downloadPoExcel(po)">⬇ Refill Excel (.xlsx)</button>
                            <button type="button" class="btn btn-danger-outline btn-sm" (click)="openDeletePoModal(po)">Delete</button>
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
                  <p class="modal-sub">Choose how you would like to remove this completed order from your list:</p>
                  <div class="modal-actions">
                    <button type="button" class="btn btn-secondary btn-sm" [disabled]="deletingPo()" (click)="closeDeletePoModal()">Cancel</button>
                    <button type="button" class="btn btn-primary btn-sm" [disabled]="deletingPo()" (click)="confirmDeletePo('soft')">Hide from List (Keep Records)</button>
                    <button type="button" class="btn btn-danger btn-sm" [disabled]="deletingPo()" (click)="confirmDeletePo('hard')">Delete Permanently</button>
                  </div>
                </div>
              </div>
            }
          </section>
        }

        @case ('suppliers_audit') {
          <section class="card">
            <div class="section-head">
              <div>
                <h2>Suppliers &amp; Monthly Rate Charts</h2>
                <p class="sub">Manage multiple suppliers, sync monthly Excel rate-chart emails, and track price changes.</p>
              </div>
              <div class="sup-top-actions">
                <button type="button" class="btn btn-secondary btn-sm" (click)="downloadRateChartTemplate()">⬇ Rate-Chart Template (.xlsx)</button>
                <button type="button" class="btn btn-primary btn-sm" (click)="syncSupplierEmails()">✉ Sync Supplier Emails</button>
              </div>
            </div>
            @if (supplierToast()) { <div class="alert alert-success">{{ supplierToast() }}</div> }
            @if (supplierError()) { <div class="alert alert-error">{{ supplierError() }}</div> }
            <div class="add-supplier-row">
              <input type="text" class="form-control" placeholder="Supplier Name" [ngModel]="newSupName()" (ngModelChange)="newSupName.set($event)" />
              <input type="email" class="form-control" placeholder="Supplier Email" [ngModel]="newSupEmail()" (ngModelChange)="newSupEmail.set($event)" />
              <input type="text" class="form-control" placeholder="Contact Number" [ngModel]="newSupPhone()" (ngModelChange)="newSupPhone.set($event)" />
              <button type="button" class="btn btn-primary btn-sm" [disabled]="!newSupName() || !newSupEmail() || !newSupPhone()" (click)="addSupplier()">+ Add Supplier</button>
            </div>
            @for (sup of suppliers(); track sup.supplier_id) {
              <div class="supplier-card">
                <div class="sup-header">
                  <div>
                    <strong>{{ sup.supplier_name }}</strong>
                    @if (sup.is_overdue) { <span class="low-pill">Overdue Rate Chart</span> }
                    <div class="sup-meta">{{ sup.email }} · {{ sup.contact_number }}</div>
                  </div>
                  <div class="sup-controls">
                    <input type="file" accept=".xlsx,.xlsm" (change)="onRateChartSelected(sup.supplier_id, $event)" />
                    <button type="button" class="btn btn-secondary btn-sm" (click)="expandedSupplierId.set(expandedSupplierId() === sup.supplier_id ? null : sup.supplier_id)">
                      {{ expandedSupplierId() === sup.supplier_id ? 'Hide Rate Chart' : 'View Rate Chart (' + sup.rate_chart.length + ')' }}
                    </button>
                  </div>
                </div>
                @if (expandedSupplierId() === sup.supplier_id) {
                  <div class="table-wrap rate-table">
                    <table>
                      <thead><tr><th>Product</th><th>Unit</th><th>Current Rate</th><th>Previous Rate</th><th>Status</th></tr></thead>
                      <tbody>
                        @for (r of sup.rate_chart; track r.supplier_rate_id) {
                          <tr>
                            <td>{{ r.product_name }}</td>
                            <td>{{ r.unit_of_measure }}</td>
                            <td><strong>{{ sup.currency_code }} {{ r.supplier_unit_price | number:'1.2-2' }}</strong></td>
                            <td>{{ r.previous_unit_price !== null ? (sup.currency_code + ' ' + r.previous_unit_price) : '—' }}</td>
                            <td><span [class]="r.is_available ? 'ok-pill' : 'low-pill'">{{ r.is_available ? 'Available' : 'Discontinued' }}</span></td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
              </div>
            }
          </section>

          <section class="card">
            <div class="section-head">
              <div>
                <h2>📜 Activity Audit Log</h2>
                <p class="sub">Tracks who changed stock, min limits, expiry discounts, or deleted Orders / POs.</p>
              </div>
            </div>
            @if (auditLogs().length === 0) {
              <p class="sub">No activity recorded yet.</p>
            } @else {
              <div class="table-wrap pro-table-wrap">
                <table class="pro-table">
                  <thead><tr><th>When (UTC)</th><th>Actor</th><th>Action</th><th>Details</th></tr></thead>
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
        }
      }
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1rem; }
    .page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; }
    h1 { margin: 0; font-size: 1.45rem; }
    h2 { margin: 0 0 0.65rem; font-size: 1.15rem; }
    .sub { margin: 0 0 0.75rem; color: var(--text-muted); font-size: 0.9rem; }
    .hub-tabs { display: flex; gap: 0.45rem; flex-wrap: wrap; border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; }
    .hub-tab { border: 1px solid var(--border); background: var(--surface); padding: 0.5rem 0.85rem; border-radius: 8px; font-weight: 600; font-size: 0.84rem; cursor: pointer; }
    .hub-tab.active { background: var(--primary); color: #fff; border-color: var(--primary); }
    .cards-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 1rem; }
    .pill-row { display: flex; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 0.85rem; }
    .pager-bar { margin-top: 0.75rem; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.5rem; }
    .batch-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.5rem; margin-bottom: 0.85rem; padding: 0.75rem; background: #f8fafc; border-radius: 8px; }
    .section-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap; }
    .supplier-bar { display: flex; align-items: flex-end; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .supplier-input { min-width: 260px; margin-bottom: 0; }
    .low-pill { background: var(--danger-soft); color: var(--danger); padding: 0.15rem 0.55rem; border-radius: 999px; font-size: 0.78rem; font-weight: 700; }
    .ok-pill { background: var(--primary-soft); color: var(--primary); padding: 0.15rem 0.55rem; border-radius: 999px; font-size: 0.78rem; font-weight: 700; }
    .tag-seasonal { background: var(--accent-soft); color: #9a4d09; padding: 0.15rem 0.55rem; border-radius: 999px; font-size: 0.78rem; font-weight: 700; }
    .upload-actions { margin-bottom: 0.75rem; }
    .upload-row { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
    .po-item { font-size: 0.82rem; }
    .audit-cell { font-size: 0.78rem; color: var(--text-muted); }
    .po-actions { display: flex; gap: 0.35rem; flex-wrap: wrap; }
    .po-pay-box { display: flex; flex-direction: column; gap: 0.35rem; min-width: 190px; }
    .po-pay-select, .po-pay-input { padding: 0.35rem 0.5rem; border: 1px solid var(--border); border-radius: 6px; font-size: 0.82rem; background: #fff; }
    .btn-danger-outline { background: #fff; color: #c62828; border: 1px solid #ef9a9a; }
    .btn-danger { background: #c62828; color: #fff; border: 1px solid #b71c1c; }
    .modal-backdrop { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.45); display: flex; align-items: center; justify-content: center; padding: 1rem; z-index: 1000; }
    .modal-card { background: #fff; border-radius: 12px; max-width: 500px; width: 100%; padding: 1.35rem 1.5rem; }
    .modal-actions { display: flex; justify-content: flex-end; gap: 0.5rem; flex-wrap: wrap; margin-top: 1rem; }
    .badge-email_sent { background: var(--warning-soft); color: #7c4a00; }
    .badge-confirmed { background: #e3f2fd; color: #0d47a1; }
    .badge-received { background: var(--accent-soft); color: #9a4d09; }
    .badge-paid { background: var(--primary-soft); color: var(--primary); }
    .queue-card { border-left: 5px solid var(--accent); }
    .muted { color: var(--text-muted); }
    .daily-row { background: linear-gradient(90deg, #fff6ed 0%, #ecf9f1 100%); box-shadow: inset 4px 0 0 #ff5722; }
    .grid-toolbar { display: flex; justify-content: space-between; align-items: flex-end; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem; }
    .grid-sub { margin-bottom: 0; }
    .grid-controls { display: flex; align-items: center; gap: 0.65rem; flex-wrap: wrap; }
    .inline-saved { background: var(--primary-soft); color: var(--primary); padding: 0.3rem 0.7rem; border-radius: 999px; font-size: 0.8rem; font-weight: 700; }
    .grid-search { width: 230px; padding: 0.45rem 0.75rem; font-size: 0.86rem; }
    .filter-pills { display: inline-flex; background: var(--surface-alt); padding: 0.2rem; border-radius: var(--radius-sm); gap: 0.2rem; }
    .fpill { border: none; background: transparent; padding: 0.35rem 0.75rem; border-radius: 6px; font-size: 0.8rem; font-weight: 600; color: var(--text-muted); cursor: pointer; }
    .fpill.active { background: var(--surface); color: var(--primary); box-shadow: 0 1px 3px rgba(0,0,0,0.08); }
    .pro-table-wrap { border: 1px solid var(--border); border-radius: var(--radius-sm); overflow-x: auto; }
    .pro-table th { position: sticky; top: 0; z-index: 2; background: #f3f6f4; font-size: 0.74rem; letter-spacing: 0.05em; }
    .num-col { text-align: right; font-variant-numeric: tabular-nums; }
    .prod-name-cell { display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap; }
    .cat-chip { display: inline-block; background: var(--surface-alt); color: var(--text-muted); padding: 0.16rem 0.55rem; border-radius: 6px; font-size: 0.78rem; font-weight: 600; }
    .unit-cell { color: var(--text-muted); font-size: 0.84rem; }
    .price-cell { font-weight: 700; color: var(--text); }
    .stock-num { font-weight: 700; }
    .stock-low-num { color: var(--danger); }
    .pro-qty-input { width: 78px; margin-left: auto; text-align: center; padding: 0.3rem 0.4rem; font-weight: 600; font-size: 0.86rem; }
    .switch-toggle { display: inline-flex; align-items: center; gap: 0.45rem; cursor: pointer; position: relative; }
    .switch-toggle input { position: absolute; opacity: 0; width: 0; height: 0; }
    .switch-track { width: 34px; height: 18px; border-radius: 999px; background: #cbd5cf; position: relative; transition: background 0.18s ease; }
    .switch-track::after { content: ''; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: transform 0.18s ease; }
    .switch-toggle input:checked + .switch-track { background: var(--primary); }
    .switch-toggle input:checked + .switch-track::after { transform: translateX(16px); }
    .std-label { font-size: 0.82rem; color: var(--text-muted); font-weight: 500; }
    .flashy-daily { display: inline-block; padding: 0.05rem 0.5rem; border-radius: 6px; background: linear-gradient(90deg, #ff5722, #e07a22, #147a4b); color: #fff; font-weight: 800; }
    .sup-top-actions { display: flex; gap: 0.5rem; flex-wrap: wrap; }
    .add-supplier-row { display: grid; grid-template-columns: 1fr 1fr 180px auto; gap: 0.6rem; margin-bottom: 1rem; }
    .supplier-card { border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 0.85rem 1rem; margin-bottom: 0.75rem; }
    .sup-header { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
    .sup-meta { font-size: 0.82rem; color: var(--text-muted); margin-top: 0.2rem; }
    .sup-controls { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
    .rate-table { margin-top: 0.75rem; }
    .group-header-row td { background: #f8fafc; padding: 0.6rem 0.85rem; border-top: 1px solid #e2e8f0; border-bottom: 1px solid #e2e8f0; }
    .clickable-group { cursor: pointer; transition: background 0.15s ease; }
    .clickable-group:hover td { background: #eef6f0; }
    .seasonal-group-row td {
      background: linear-gradient(90deg, #fffbeb 0%, #fef3c7 100%);
      box-shadow: inset 4px 0 0 #f59e0b;
    }
    .seasonal-group-row:hover td {
      background: linear-gradient(90deg, #fef3c7 0%, #fde68a 100%);
    }
    .seasonal-chip { background: #fde68a; color: #92400e; }
    .group-chev { font-size: 0.9rem; color: var(--primary); width: 14px; display: inline-block; }
    .group-header-cell { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
    .group-title { font-weight: 700; font-size: 0.95rem; color: #0f172a; }
    .group-count { font-size: 0.78rem; color: var(--text-muted); font-weight: 600; }
    .prod-brand-indent { padding-left: 0.65rem; display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; }
    .subtab-bar { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.25rem; }
    .subtab-btn { border: 1px solid var(--border); background: #fff; padding: 0.5rem 0.95rem; border-radius: 8px; font-weight: 600; font-size: 0.85rem; cursor: pointer; color: #334155; transition: all 0.15s ease; }
    .subtab-profit.active { background: #059669; color: #fff; border-color: #059669; }
    .subtab-dead.active { background: #d97706; color: #fff; border-color: #d97706; }
    .subtab-waste.active { background: #e11d48; color: #fff; border-color: #e11d48; }
    .report-profit { border-top: 3px solid #059669; background: linear-gradient(180deg, #ffffff 0%, #f0fdf4 100%); }
    .report-dead { border-top: 3px solid #d97706; background: linear-gradient(180deg, #ffffff 0%, #fffbeb 100%); }
    .report-waste { border-top: 3px solid #e11d48; background: linear-gradient(180deg, #ffffff 0%, #fff1f2 100%); }
    .badge-profit { background: #d1fae5; color: #065f46; font-size: 0.76rem; font-weight: 700; padding: 0.25rem 0.65rem; border-radius: 999px; }
    .badge-dead { background: #fef3c7; color: #92400e; font-size: 0.76rem; font-weight: 700; padding: 0.25rem 0.65rem; border-radius: 999px; }
    .badge-waste { background: #ffe4e6; color: #9f1239; font-size: 0.76rem; font-weight: 700; padding: 0.25rem 0.65rem; border-radius: 999px; }
    .kpi-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 0.85rem; margin-bottom: 1rem; }
    .kpi-box { border-radius: 10px; padding: 0.75rem 1rem; border: 1px solid var(--border); background: #fff; display: flex; flex-direction: column; gap: 0.2rem; }
    .kpi-lbl { font-size: 0.78rem; color: var(--text-muted); font-weight: 600; }
    .kpi-val { font-size: 1.2rem; color: #0f172a; }
    .kpi-green { border-left: 4px solid #059669; }
    .kpi-slate { border-left: 4px solid #475569; }
    .kpi-amber { border-left: 4px solid #d97706; }
    .kpi-rose { border-left: 4px solid #e11d48; }
    .warn-pill { background: #fef3c7; color: #92400e; padding: 0.15rem 0.55rem; border-radius: 999px; font-size: 0.78rem; font-weight: 700; }
    @media (max-width: 820px) { .add-supplier-row { grid-template-columns: 1fr; } }
  `],
})
export class StoreOperationsHubComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly api = inject(GroceryApiService);
  private readonly route = inject(ActivatedRoute);

  readonly activeTab = signal<HubTab>('products');
  readonly profitSubTab = signal<'margin' | 'dead_stock' | 'wastage'>('margin');

  readonly loadingInv = signal(false);
  readonly inventorySummary = signal<StoreOwnerInventorySummary | null>(null);
  readonly inventorySearch = signal('');
  readonly inventoryFilter = signal<'all' | 'daily' | 'low'>('all');
  readonly expandedProductTypes = signal<Set<string>>(new Set());

  readonly filteredProducts = computed(() => {
    return this.pagedProducts();
  });

  readonly groupedFilteredProducts = computed(() => this.groupByType(this.filteredProducts()));
  readonly allProductGroupsExpanded = computed(() => {
    const groups = this.groupedFilteredProducts();
    return groups.length > 0 && groups.every((g) => this.expandedProductTypes().has(g.product_type));
  });
  readonly groupedLowStockProducts = computed(() =>
    this.groupByType(this.inventorySummary()?.low_stock_products ?? [])
  );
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

  ngOnInit(): void {
    const tabMap: Record<string, HubTab> = {
      products: 'products',
      'low-stock': 'low_stock',
      'sales-report': 'sales_report',
      batches: 'batches',
      'profit-report': 'profit_report',
      'daily-auto': 'daily_auto',
      'suppliers-audit': 'suppliers_audit',
    };
    this.route.paramMap.subscribe((params) => {
      const slug = params.get('tab') || 'products';
      const nextTab = tabMap[slug] || 'products';
      this.activeTab.set(nextTab);
      if (nextTab === 'products' || nextTab === 'low_stock') {
        this.refreshInventoryPreserveCount();
      } else if (nextTab === 'daily_auto') {
        this.loadPurchaseOrders();
        this.loadDailyQueue();
      }
    });

    const user = this.auth.currentUser();
    if (user?.store_supplier_name) {
      this.supplierName.set(user.store_supplier_name);
    }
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

  private groupByType(items: StoreInventoryItem[]) {
    const groups = new Map<
      string,
      { product_type: string; category_name: string; has_seasonal: boolean; items: StoreInventoryItem[] }
    >();
    for (const p of items) {
      const pType = p.product_type || p.product_name;
      const isSeasonalItem = p.category_name === 'Seasonal & New' || !!p.is_seasonal;
      let grp = groups.get(pType);
      if (!grp) {
        grp = {
          product_type: pType,
          category_name: p.category_name,
          has_seasonal: isSeasonalItem,
          items: [],
        };
        groups.set(pType, grp);
      } else if (isSeasonalItem) {
        grp.has_seasonal = true;
      }
      grp.items.push(p);
    }
    return Array.from(groups.values());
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

  refreshInventoryPreserveCount(): void {
    const pageSize = Math.min(100, Math.max(25, this.pagedProducts().length));
    this.api
      .getStoreOwnerInventoryPaged(1, pageSize, this.inventorySearch(), this.inventoryFilter())
      .subscribe({
        next: (res) => {
          this.pagedProducts.set(res.items);
          this.pagedTotal.set(res.total);
          this.pagedPage.set(Math.max(1, Math.ceil(res.items.length / 25)));
          this.pagedHasMore.set(res.items.length < res.total);
        },
      });
    this.loadInventory(true);
  }

  onInventorySearchChange(val: string): void {
    this.inventorySearch.set(val);
    this.loadPagedInventory(true);
  }

  setInventoryFilter(filter: 'all' | 'daily' | 'low'): void {
    this.inventoryFilter.set(filter);
    this.loadPagedInventory(true);
  }

  isProductGroupExpanded(productType: string): boolean {
    return this.expandedProductTypes().has(productType);
  }

  toggleProductGroup(productType: string): void {
    const next = new Set(this.expandedProductTypes());
    if (next.has(productType)) {
      next.delete(productType);
    } else {
      next.add(productType);
    }
    this.expandedProductTypes.set(next);
  }

  toggleExpandAllProducts(): void {
    if (this.allProductGroupsExpanded()) {
      this.expandedProductTypes.set(new Set());
    } else {
      this.expandedProductTypes.set(
        new Set(this.groupedFilteredProducts().map((g) => g.product_type))
      );
    }
  }

  loadExpiringBatches(): void {
    this.api.getExpiringBatches(5).subscribe({ next: (list) => this.expiringBatches.set(list) });
  }

  submitNewBatch(): void {
    const pid = this.newBatchProductId();
    const bNum = this.newBatchNumber().trim();
    const exp = this.newBatchExpiry();
    if (!pid || !bNum || !exp) return;
    this.api
      .createBatch({ product_id: pid, batch_number: bNum, quantity: this.newBatchQty(), expiry_date_utc: new Date(exp).toISOString() })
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
    this.api.getProfitAndDeadStockReport(30).subscribe({ next: (res) => this.profitReport.set(res) });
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
    this.api.getItemSalesReport(this.salesPeriod()).subscribe({ next: (res) => this.salesReport.set(res) });
  }

  downloadSalesPdf(): void {
    const p = this.salesPeriod();
    this.api.downloadItemSalesPdf(p).subscribe({ next: (blob) => this.triggerDownload(blob, `item_sales_report_${p}.pdf`) });
  }

  downloadSalesExcel(): void {
    const p = this.salesPeriod();
    this.api.downloadItemSalesExcel(p).subscribe({ next: (blob) => this.triggerDownload(blob, `item_sales_report_${p}.xlsx`) });
  }

  downloadClosingPnlExcel(): void {
    this.api.downloadDailyClosingPnlExcel().subscribe({
      next: (blob) => this.triggerDownload(blob, `daily_closing_pnl_${new Date().toISOString().slice(0, 10)}.xlsx`),
    });
  }

  loadPurchaseOrders(): void {
    this.api.getSupplierPurchaseOrders().subscribe({ next: (list) => this.purchaseOrders.set(list) });
  }

  loadDailyQueue(): void {
    this.api.getDailyReorderQueue().subscribe({ next: (q) => this.dailyQueue.set(q) });
  }

  sendDailyQueueNow(): void {
    this.sendingQueue.set(true);
    this.dailyToast.set(null);
    this.api.sendDailyReorderNow().subscribe({
      next: (res) => {
        this.sendingQueue.set(false);
        if (res.sent && res.purchase_order) {
          this.dailyToast.set(`Scheduled batch sent! Invoice ${res.purchase_order.invoice_reference} emailed to ${res.purchase_order.supplier_email}.`);
          this.loadPurchaseOrders();
          this.loadDailyQueue();
        }
      },
      error: () => this.sendingQueue.set(false),
    });
  }

  loadSuppliers(): void {
    this.api.getStoreSuppliers().subscribe({ next: (list) => this.suppliers.set(list) });
  }

  addSupplier(): void {
    this.supplierError.set(null);
    this.supplierToast.set(null);
    this.api.createStoreSupplier({ supplier_name: this.newSupName(), email: this.newSupEmail(), contact_number: this.newSupPhone() }).subscribe({
      next: (sup) => {
        this.newSupName.set('');
        this.newSupEmail.set('');
        this.newSupPhone.set('');
        this.supplierToast.set(`Supplier "${sup.supplier_name}" added with baseline rate chart.`);
        this.loadSuppliers();
      },
      error: (err) => this.supplierError.set(err?.error?.error?.message || 'Unable to add supplier.'),
    });
  }

  downloadRateChartTemplate(): void {
    this.api.downloadRateChartTemplate().subscribe((blob) => this.triggerDownload(blob, 'supplier_rate_chart_template.xlsx'));
  }

  onRateChartSelected(supplierId: number, event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.api.uploadSupplierRateChart(supplierId, file).subscribe({
      next: (res: SupplierRateUploadResult) => {
        this.supplierToast.set(`Rate chart updated for ${res.supplier_name}: +${res.price_increased} increased, ${res.price_decreased} decreased.`);
        this.loadSuppliers();
      },
      error: (err) => this.supplierError.set(err?.error?.error?.message || 'Failed to upload supplier rate chart.'),
    });
  }

  syncSupplierEmails(): void {
    this.api.syncSupplierEmails().subscribe({
      next: (res) => {
        this.supplierToast.set(res.message || `Synced ${res.synced_suppliers ?? 0} supplier rate-chart email(s).`);
        this.loadSuppliers();
      },
      error: (err) => this.supplierError.set(err?.error?.error?.message || 'Failed to sync supplier emails.'),
    });
  }

  private patchLocalProduct(productId: number, patch: Partial<StoreInventoryItem>): void {
    const cur = this.inventorySummary();
    if (cur) {
      const target = cur.available_products.find((p) => p.product_id === productId);
      if (target) Object.assign(target, patch);
    }
    this.pagedProducts.set(
      this.pagedProducts().map((p) => (p.product_id === productId ? { ...p, ...patch } : p))
    );
  }

  onToggleDailyItem(item: StoreInventoryItem, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const minVal = item.min_stock_threshold && item.min_stock_threshold > 0 ? item.min_stock_threshold : 1;
    const reorderVal = checked ? (item.auto_reorder_quantity && item.auto_reorder_quantity > 0 ? item.auto_reorder_quantity : 1) : 0;
    this.patchLocalProduct(item.product_id, { is_daily_item: checked, min_stock_threshold: minVal, auto_reorder_quantity: reorderVal });
    this.api.toggleDailyItem(item.product_id, checked, minVal, reorderVal).subscribe({
      next: (res) => {
        if (res.queued_for_5pm) {
          this.dailyToast.set(`${item.product_name} queued for 5:00 PM auto-order (qty: ${res.auto_reorder_quantity}).`);
        }
        this.loadInventory(true);
        this.loadDailyQueue();
      },
    });
  }

  onMinThresholdChange(item: StoreInventoryItem, event: Event): void {
    const val = Math.max(1, Number((event.target as HTMLInputElement).value) || 1);
    this.patchLocalProduct(item.product_id, { min_stock_threshold: val });
    this.api.toggleDailyItem(item.product_id, !!item.is_daily_item, val, item.auto_reorder_quantity).subscribe({
      next: () => {
        this.loadInventory(true);
        this.loadDailyQueue();
      },
    });
  }

  onAutoReorderQtyChange(item: StoreInventoryItem, event: Event): void {
    const val = Math.max(1, Number((event.target as HTMLInputElement).value) || 1);
    this.patchLocalProduct(item.product_id, { auto_reorder_quantity: val });
    this.api.toggleDailyItem(item.product_id, !!item.is_daily_item, item.min_stock_threshold, val).subscribe({
      next: () => {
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

  advancePo(po: SupplierPurchaseOrder, stage: 'confirmed' | 'received' | 'paid', paymentType?: PoPaymentType, paymentTransactionDetails?: string): void {
    this.poError.set(null);
    this.api.advancePurchaseOrderStage(po.purchase_order_id, stage, paymentType, paymentTransactionDetails).subscribe({
      next: (updated) => {
        this.purchaseOrders.set(this.purchaseOrders().map((p) => (p.purchase_order_id === updated.purchase_order_id ? updated : p)));
        if (stage === 'received' || stage === 'paid') {
          this.refreshInventoryPreserveCount();
        }
        if (stage === 'paid') {
          this.downloadPoExcel(updated);
        }
      },
      error: (err) => this.poError.set(err?.error?.error?.message || 'Unable to update purchase order stage.'),
    });
  }

  downloadPoExcel(po: SupplierPurchaseOrder): void {
    this.api.downloadPurchaseOrderExcel(po.purchase_order_id).subscribe({
      next: (blob) => this.triggerDownload(blob, `${po.invoice_reference}_refill.xlsx`),
      error: (err) => this.poError.set(err?.error?.error?.message || 'Unable to download PO refill Excel.'),
    });
  }

  openDeletePoModal(po: SupplierPurchaseOrder): void {
    this.poToDelete.set(po);
  }

  closeDeletePoModal(): void {
    if (!this.deletingPo()) this.poToDelete.set(null);
  }

  confirmDeletePo(mode: 'soft' | 'hard'): void {
    const po = this.poToDelete();
    if (!po) return;
    this.deletingPo.set(true);
    this.api.deletePurchaseOrder(po.purchase_order_id, mode).subscribe({
      next: () => {
        this.purchaseOrders.set(this.purchaseOrders().filter((p) => p.purchase_order_id !== po.purchase_order_id));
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
    if (!silent) this.loadingInv.set(true);
    this.api.getStoreOwnerInventory().subscribe({
      next: (summary) => {
        this.inventorySummary.set(summary);
        const qtyMap: Record<number, number | undefined> = {};
        for (const item of summary.low_stock_products) qtyMap[item.product_id] = item.recommended_order_qty;
        this.restockQuantities.set(qtyMap);
        if (!silent) this.loadingInv.set(false);
      },
      error: () => { if (!silent) this.loadingInv.set(false); },
    });
  }

  setRestockQty(productId: number, qty: number): void {
    this.restockQuantities.set({ ...this.restockQuantities(), [productId]: Math.max(1, qty || 1) });
  }

  generateSupplierInvoice(): void {
    const summary = this.inventorySummary();
    if (!summary || summary.low_stock_products.length === 0) return;
    const items = summary.low_stock_products.map((p) => ({
      product_id: p.product_id,
      order_quantity: this.restockQuantities()[p.product_id] ?? summary.default_restock_quantity,
    }));
    this.generatingInvoice.set(true);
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
    this.api.downloadExcelTemplate().subscribe((blob) => this.triggerDownload(blob, 'greenbasket_inventory_template.xlsx'));
  }

  onExcelSelected(event: Event): void {
    this.selectedExcel.set((event.target as HTMLInputElement).files?.[0] ?? null);
  }

  onPdfSelected(event: Event): void {
    this.selectedPdf.set((event.target as HTMLInputElement).files?.[0] ?? null);
  }

  uploadExcel(): void {
    const file = this.selectedExcel();
    if (!file) return;
    this.uploadingExcel.set(true);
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
