import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  InventoryUploadResult,
  StoreInventoryItem,
  StoreOwnerInventorySummary,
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

            <button
              type="button"
              class="btn btn-primary"
              [disabled]="savingStore()"
              (click)="saveStoreReward()"
            >
              {{ savingStore() ? 'Saving...' : 'Save Store Reward Setting' }}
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
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th>Unit</th>
                    <th>Price</th>
                    <th>Available Qty</th>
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
                        @if (p.is_seasonal) {
                          <span class="tag-seasonal">Seasonal</span>
                        }
                        @if (p.available_quantity < inv.low_stock_threshold) {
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
  readonly generatingInvoice = signal(false);
  readonly invoiceError = signal<string | null>(null);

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
      if (user.role === 'store_owner') {
        this.loadInventory();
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
    this.api.updateStoreSettings(this.pickupRewardPct()).subscribe({
      next: (store) => {
        this.savingStore.set(false);
        this.pickupRewardPct.set(Number(store.pickup_reward_pct));
        const cur = this.auth.currentUser();
        if (cur) {
          this.auth.currentUser.set({ ...cur, store_pickup_reward_pct: store.pickup_reward_pct });
        }
        this.storeSuccess.set(`Pickup wallet reward updated to ${store.pickup_reward_pct}%.`);
      },
      error: (err) => {
        this.savingStore.set(false);
        this.storeError.set(err?.error?.error?.message || 'Unable to update store reward setting.');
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
