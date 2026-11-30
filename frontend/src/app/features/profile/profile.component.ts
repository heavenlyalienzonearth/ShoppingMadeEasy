import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  DailyReorderQueueResponse,
  InventoryUploadResult,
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
          <div class="section-head">
            <div>
              <h2>Low-Stock Alert &amp; Supplier Restock Invoice</h2>
              <p class="sub">
                Products with fewer than <strong>{{ lowStockThreshold() }}</strong> items in stock.
                Adjust reorder quantities and generate a PDF invoice to send to your supplier.
              </p>
            </div>
            <div class="threshold-box">
              <label for="low-limit">Low-stock limit</label>
              <input
                id="low-limit"
                type="number"
                min="1"
                max="1000"
                class="form-control limit-input"
                [ngModel]="lowStockThreshold()"
                (ngModelChange)="lowStockThreshold.set(+$event || 10); loadInventory()"
              />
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

              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Category</th>
                      <th>Unit</th>
                      <th>Current Stock</th>
                      <th>Reorder Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (item of inv.low_stock_products; track item.product_id) {
                      <tr>
                        <td><strong>{{ item.product_name }}</strong></td>
                        <td>{{ item.category_name }}</td>
                        <td>{{ item.unit_of_measure }}</td>
                        <td><span class="low-pill">{{ item.available_quantity }} left</span></td>
                        <td>
                          <input
                            type="number"
                            min="1"
                            max="10000"
                            class="form-control qty-input"
                            [ngModel]="restockQuantities()[item.product_id] ?? inv.default_restock_quantity"
                            (ngModelChange)="setRestockQty(item.product_id, +$event)"
                            [attr.aria-label]="'Reorder quantity for ' + item.product_name"
                          />
                        </td>
                      </tr>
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
              Upload an Excel sheet with columns <code>product_name</code>, <code>category_name</code>,
              <code>unit_of_measure</code>, <code>quantity</code>, <code>unit_price</code>,
              <code>description</code>, and <code>is_seasonal</code>.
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
          <section class="card">
            <h2>All Available Products in Store ({{ inv.total_products_count }})</h2>
            <p class="sub">
              Mark fast-moving items as <strong>Daily Item</strong> to automatically generate and email a PDF
              invoice to your supplier the moment stock drops below {{ inv.low_stock_threshold }}.
            </p>
            @if (dailyToast()) {
              <div class="alert alert-success">{{ dailyToast() }}</div>
            }
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th>Unit</th>
                    <th>Price</th>
                    <th>Available Qty</th>
                    <th>Daily Item</th>
                    <th>Min Limit</th>
                    <th>Tags</th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of inv.available_products; track p.product_id) {
                    <tr>
                      <td><strong>{{ p.product_name }}</strong></td>
                      <td>{{ p.category_name }}</td>
                      <td>{{ p.unit_of_measure }}</td>
                      <td>{{ p.currency_code }} {{ p.unit_price | number:'1.2-2' }}</td>
                      <td>{{ p.available_quantity }}</td>
                      <td>
                        <label class="daily-toggle">
                          <input
                            type="checkbox"
                            [checked]="!!p.is_daily_item"
                            (change)="onToggleDailyItem(p, $event)"
                          />
                          <span>{{ p.is_daily_item ? 'Daily' : 'Standard' }}</span>
                        </label>
                      </td>
                      <td>
                        <input
                          type="number"
                          min="1"
                          max="10000"
                          class="form-control qty-input"
                          [ngModel]="p.min_stock_threshold ?? 10"
                          (change)="onMinThresholdChange(p, $event)"
                          [attr.aria-label]="'Minimum stock limit for ' + p.product_name"
                        />
                      </td>
                      <td>
                        @if (p.is_seasonal) {
                          <span class="tag-seasonal">Seasonal</span>
                        }
                        @if (p.available_quantity < (p.is_daily_item ? (p.min_stock_threshold ?? 10) : inv.low_stock_threshold)) {
                          <span class="low-pill">Low Stock</span>
                        } @else {
                          <span class="ok-pill">In Stock</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }

        @if (dailyQueue(); as dq) {
          <section class="card queue-card">
            <div class="section-head">
              <div>
                <h2>⏰ 5:00 PM Daily Reorder Sending Queue ({{ dq.queued_count }})</h2>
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
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Available Qty</th>
                      <th>Min Limit</th>
                      <th>Auto-Order Qty</th>
                      <th>Unit Price</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (q of dq.items; track q.product_id) {
                      <tr>
                        <td><strong>{{ q.product_name }}</strong> ({{ q.unit_of_measure }})</td>
                        <td><span class="low-pill">{{ q.available_quantity }}</span></td>
                        <td>{{ q.min_stock_threshold }}</td>
                        <td><strong>{{ q.reorder_quantity }}</strong></td>
                        <td>{{ q.currency_code }} {{ q.unit_price | number:'1.2-2' }}</td>
                      </tr>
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
                          <button type="button" class="btn btn-secondary btn-sm" (click)="advancePo(po, 'paid')">
                            Mark Payment Sent
                          </button>
                        }
                        @if (po.status === 'paid') {
                          <span class="ok-pill">Completed</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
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
    .threshold-box { display: flex; flex-direction: column; gap: 0.3rem; }
    .threshold-box label { font-size: 0.82rem; font-weight: 600; }
    .limit-input { width: 110px; }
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
    .badge-email_sent { background: var(--warning-soft); color: #7c4a00; }
    .badge-confirmed { background: #e3f2fd; color: #0d47a1; }
    .badge-received { background: var(--accent-soft); color: #9a4d09; }
    .badge-paid { background: var(--primary-soft); color: var(--primary); }
    .queue-card { border-left: 5px solid var(--accent); }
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

  readonly lowStockThreshold = signal(10);
  readonly loadingInv = signal(false);
  readonly inventorySummary = signal<StoreOwnerInventorySummary | null>(null);
  readonly restockQuantities = signal<Record<number, number | undefined>>({});
  readonly supplierName = signal('GreenBasket Wholesale Supplier');
  readonly supplierEmail = signal('');
  readonly generatingInvoice = signal(false);
  readonly invoiceError = signal<string | null>(null);

  readonly purchaseOrders = signal<SupplierPurchaseOrder[]>([]);
  readonly poError = signal<string | null>(null);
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

  readonly minPct = () => this.config.config()?.wallet_pickup_min_pct ?? 0.2;
  readonly maxPct = () => this.config.config()?.wallet_pickup_max_pct ?? 1.0;

  readonly form = this.fb.nonNullable.group({
    full_name: ['', [Validators.required, Validators.minLength(2)]],
    timezone: ['Asia/Kolkata', [Validators.required]],
  });

  ngOnInit(): void {
    const user = this.auth.currentUser();
    if (user) {
      this.form.patchValue({ full_name: user.full_name, timezone: user.timezone });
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
        this.loadPurchaseOrders();
        this.loadSuppliers();
        this.loadDailyQueue();
      }
    }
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

  onToggleDailyItem(item: StoreInventoryItem, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.dailyToast.set(null);
    this.api.toggleDailyItem(item.product_id, checked, item.min_stock_threshold).subscribe({
      next: (res) => {
        if (res.queued_for_5pm) {
          this.dailyToast.set(
            `${item.product_name} is below its minimum limit (${res.min_stock_threshold}) and added to the 5:00 PM sending queue.`
          );
        }
        this.loadInventory();
        this.loadDailyQueue();
      },
    });
  }

  onMinThresholdChange(item: StoreInventoryItem, event: Event): void {
    const val = Math.max(1, Number((event.target as HTMLInputElement).value) || 10);
    this.dailyToast.set(null);
    this.api.toggleDailyItem(item.product_id, !!item.is_daily_item, val).subscribe({
      next: (res) => {
        this.dailyToast.set(`Minimum stock limit for ${item.product_name} updated to ${res.min_stock_threshold}.`);
        this.loadInventory();
        this.loadDailyQueue();
      },
    });
  }

  advancePo(po: SupplierPurchaseOrder, stage: 'confirmed' | 'received' | 'paid'): void {
    this.poError.set(null);
    this.api.advancePurchaseOrderStage(po.purchase_order_id, stage).subscribe({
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

  loadInventory(): void {
    this.loadingInv.set(true);
    this.api.getStoreOwnerInventory(this.lowStockThreshold()).subscribe({
      next: (summary) => {
        this.inventorySummary.set(summary);
        const qtyMap: Record<number, number> = {};
        for (const item of summary.low_stock_products) {
          qtyMap[item.product_id] = item.recommended_order_qty;
        }
        this.restockQuantities.set(qtyMap);
        this.loadingInv.set(false);
      },
      error: () => {
        this.loadingInv.set(false);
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
