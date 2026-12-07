import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { StoreInventoryItem } from '../../core/models/api.models';
import { GroceryApiService } from '../../core/services/grocery-api.service';

interface DiscontinuingItem {
  product_id: number;
  product_name: string;
  product_type: string;
  brand_name: string;
  category_name: string;
  unit_of_measure: string;
  available_quantity: number;
  unit_price: number;
  discontinue_discount_pct: number;
  discounted_price: number;
  units_sold_7d: number;
  is_slow_moving: boolean;
  is_out_of_shelf: boolean;
  discontinued_at_utc: string | null;
  currency_code: string;
}

@Component({
  selector: 'app-discontinuing-monitor',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>🏷️ Discontinuing Products Clearance Monitor</h1>
          <p class="sub">
            Continuously monitor manufacturer-discontinued products. Increase discount % if moving slow, and delete all product records once the shelf is empty.
          </p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" (click)="loadAll()">↻ Refresh</button>
      </div>

      @if (errorMsg()) {
        <div class="alert alert-error">{{ errorMsg() }}</div>
      }
      @if (successMsg()) {
        <div class="alert alert-ok">{{ successMsg() }}</div>
      }

      <!-- Mark an existing product as discontinuing -->
      <section class="card mark-card">
        <div class="mark-head">
          <div>
            <h3>Mark Product as Discontinuing (Manufacturer Stopped)</h3>
            <p class="muted">Select a product to apply maximum clearance discount and move it to shelf clearance.</p>
          </div>
          <span class="badge-clearance">Clearance Setup</span>
        </div>
        <div class="mark-row">
          <label class="pro-field product-select-field">
            <span>Select Product</span>
            <div class="select-wrap">
              <select class="pro-select" [(ngModel)]="selectedProductId">
                <option [ngValue]="0">— Choose a store product to discontinue —</option>
                @for (p of allProducts(); track p.product_id) {
                  <option [ngValue]="p.product_id">
                    {{ p.product_type || p.product_name }} · {{ p.brand_name || 'Standard' }} — {{ p.product_name }} ({{ p.unit_of_measure }} · Stock: {{ p.available_quantity }} · {{ p.currency_code }} {{ p.unit_price | number:'1.2-2' }})
                  </option>
                }
              </select>
            </div>
          </label>
          <label class="pro-field disc-input-wrap">
            <span>Max Discount %</span>
            <input class="pro-input disc-num" type="number" min="0" max="95" [(ngModel)]="initialDiscountPct" />
          </label>
          <button
            type="button"
            class="btn btn-primary mark-btn"
            [disabled]="!selectedProductId"
            (click)="markAsDiscontinuing()"
          >
            🏷️ Mark for Clearance
          </button>
        </div>
      </section>

      <section class="card">
        <div class="monitor-toolbar">
          <div>
            <h2>Discontinuing Shelf Monitor ({{ filteredItems().length }})</h2>
            <p class="muted">Search by product name, brand, or category and adjust discount % as needed.</p>
          </div>
          <div class="search-bar">
            <input
              type="search"
              class="pro-input search-input"
              placeholder="Search discontinuing product, brand, or category..."
              [(ngModel)]="searchInput"
              (keyup.enter)="applySearch()"
            />
            <button type="button" class="btn btn-primary btn-sm" (click)="applySearch()">
              🔍 Search
            </button>
            @if (appliedSearch()) {
              <button type="button" class="btn btn-secondary btn-sm" (click)="clearSearch()">
                Clear
              </button>
            }
          </div>
        </div>

        @if (loading()) {
          <p class="muted">Loading discontinuing products...</p>
        } @else if (filteredItems().length === 0) {
          <p class="muted">No discontinuing products match your search.</p>
        } @else {
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product &amp; Brand</th>
                  <th>Unit</th>
                  <th class="num">Shelf Stock</th>
                  <th class="num">7d Sold / Velocity</th>
                  <th class="num">Original Price</th>
                  <th>Discount % (Editable)</th>
                  <th class="num">Clearance Price</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (it of filteredItems(); track it.product_id) {
                  <tr [class.row-empty]="it.is_out_of_shelf" [class.row-slow]="it.is_slow_moving">
                    <td>
                      <strong>{{ it.brand_name }} — {{ it.product_name }}</strong>
                      <div class="muted">{{ it.category_name }}</div>
                    </td>
                    <td>{{ it.unit_of_measure }}</td>
                    <td class="num">
                      @if (it.is_out_of_shelf) {
                        <span class="pill-empty">0 (Out of Shelf)</span>
                      } @else {
                        <strong>{{ it.available_quantity }}</strong>
                      }
                    </td>
                    <td class="num">
                      <span>{{ it.units_sold_7d }} sold</span>
                      @if (it.is_slow_moving) {
                        <div class="pill-slow">Slow-Moving</div>
                      }
                    </td>
                    <td class="num">{{ it.currency_code }} {{ it.unit_price | number:'1.2-2' }}</td>
                    <td>
                      <div class="disc-edit">
                        <input
                          type="number"
                          min="0"
                          max="95"
                          class="pro-input disc-num"
                          [ngModel]="discountDrafts()[it.product_id] !== undefined ? discountDrafts()[it.product_id] : it.discontinue_discount_pct"
                          (ngModelChange)="setDraft(it.product_id, +$event)"
                        />
                        <button type="button" class="btn btn-primary btn-sm" (click)="saveDiscount(it)">
                          Save %
                        </button>
                        <button type="button" class="btn btn-secondary btn-sm" (click)="bumpDiscount(it, 10)">
                          +10%
                        </button>
                      </div>
                    </td>
                    <td class="num">
                      <strong>{{ it.currency_code }} {{ it.discounted_price | number:'1.2-2' }}</strong>
                    </td>
                    <td class="actions-cell">
                      <button
                        type="button"
                        class="btn btn-danger btn-sm"
                        (click)="purgeProduct(it)"
                        title="Delete product & related details from all store tables"
                      >
                        🗑 Delete Product
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1rem; }
    .page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap; }
    .sub { color: var(--text-muted); margin: 0.25rem 0 0; font-size: 0.9rem; }
    .mark-card { border-left: 4px solid #e11d48; background: linear-gradient(180deg, #ffffff 0%, #fff1f2 100%); }
    .mark-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.75rem; flex-wrap: wrap; }
    .mark-head h3 { margin: 0 0 0.2rem; font-size: 1.05rem; }
    .badge-clearance { background: #ffe4e6; color: #9f1239; font-size: 0.75rem; font-weight: 700; padding: 0.2rem 0.6rem; border-radius: 999px; }
    .mark-row { display: flex; align-items: flex-end; gap: 0.85rem; flex-wrap: wrap; margin-top: 0.85rem; }
    .pro-field { display: flex; flex-direction: column; gap: 0.3rem; font-size: 0.8rem; font-weight: 600; color: #334155; }
    .product-select-field { flex: 1 1 360px; min-width: 280px; }
    .select-wrap { position: relative; }
    .pro-select, .pro-input {
      width: 100%;
      padding: 0.55rem 0.75rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #0f172a;
      font-size: 0.88rem;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    .pro-select:focus, .pro-input:focus {
      outline: none;
      border-color: #0f766e;
      box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.15);
    }
    .disc-num { width: 86px; text-align: center; }
    .mark-btn { height: 38px; padding: 0 1rem; white-space: nowrap; }
    .monitor-toolbar { display: flex; justify-content: space-between; align-items: flex-end; gap: 1rem; flex-wrap: wrap; margin-bottom: 0.85rem; }
    .monitor-toolbar h2 { margin: 0 0 0.2rem; }
    .search-bar { display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap; }
    .search-input { width: 280px; }
    .disc-edit { display: flex; align-items: center; gap: 0.35rem; }
    .table-wrap { overflow-x: auto; margin-top: 0.5rem; }
    table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
    th, td { text-align: left; padding: 0.65rem 0.5rem; border-bottom: 1px solid var(--border); }
    th.num, td.num { text-align: right; }
    .muted { color: var(--text-muted); font-size: 0.78rem; margin: 0; }
    .pill-slow { display: inline-block; background: #fef3c7; color: #92400e; padding: 0.12rem 0.45rem; border-radius: 999px; font-size: 0.72rem; font-weight: 700; margin-top: 0.2rem; }
    .pill-empty { display: inline-block; background: #dcfce7; color: #166534; padding: 0.15rem 0.5rem; border-radius: 999px; font-size: 0.75rem; font-weight: 700; }
    .row-empty { background: #f0fdf4; }
    .row-slow { background: #fffbeb; }
    .alert-ok { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; padding: 0.65rem 0.9rem; border-radius: 8px; }
  `],
})
export class DiscontinuingMonitorComponent implements OnInit {
  private readonly api = inject(GroceryApiService);

  readonly items = signal<DiscontinuingItem[]>([]);
  readonly allProducts = signal<StoreInventoryItem[]>([]);
  readonly loading = signal(true);
  readonly errorMsg = signal<string | null>(null);
  readonly successMsg = signal<string | null>(null);
  readonly discountDrafts = signal<Record<number, number>>({});
  readonly appliedSearch = signal('');

  searchInput = '';
  selectedProductId = 0;
  initialDiscountPct = 50;

  readonly filteredItems = computed(() => {
    const q = this.appliedSearch().trim().toLowerCase();
    if (!q) return this.items();
    return this.items().filter(
      (it) =>
        it.product_name.toLowerCase().includes(q) ||
        it.brand_name.toLowerCase().includes(q) ||
        it.category_name.toLowerCase().includes(q) ||
        it.unit_of_measure.toLowerCase().includes(q)
    );
  });

  ngOnInit(): void {
    this.loadAll();
  }

  applySearch(): void {
    this.appliedSearch.set(this.searchInput);
  }

  clearSearch(): void {
    this.searchInput = '';
    this.appliedSearch.set('');
  }

  loadAll(): void {
    this.loading.set(true);
    this.api.getDiscontinuingProducts().subscribe({
      next: (list) => {
        this.items.set(list);
        this.loading.set(false);
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to load discontinuing products.');
        this.loading.set(false);
      },
    });
    this.api.getStoreOwnerInventory().subscribe({
      next: (summary) => this.allProducts.set(summary.available_products),
    });
  }

  setDraft(productId: number, val: number): void {
    this.discountDrafts.set({ ...this.discountDrafts(), [productId]: val });
  }

  markAsDiscontinuing(): void {
    if (!this.selectedProductId) return;
    this.errorMsg.set(null);
    this.successMsg.set(null);
    this.api
      .updateDiscontinuingProduct(this.selectedProductId, true, this.initialDiscountPct)
      .subscribe({
        next: () => {
          this.selectedProductId = 0;
          this.successMsg.set('Product marked as discontinuing with clearance discount.');
          this.loadAll();
        },
        error: (err) => {
          this.errorMsg.set(err?.error?.error?.message || 'Unable to mark product.');
        },
      });
  }

  saveDiscount(it: DiscontinuingItem): void {
    const pct = this.discountDrafts()[it.product_id] ?? it.discontinue_discount_pct;
    this.api.updateDiscontinuingProduct(it.product_id, true, pct).subscribe({
      next: () => {
        this.successMsg.set(`Updated clearance discount for ${it.product_name} to ${pct}%.`);
        this.loadAll();
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to update discount.');
      },
    });
  }

  bumpDiscount(it: DiscontinuingItem, delta: number): void {
    const current = this.discountDrafts()[it.product_id] ?? it.discontinue_discount_pct;
    const nextPct = Math.min(95, Math.max(0, current + delta));
    this.setDraft(it.product_id, nextPct);
    this.api.updateDiscontinuingProduct(it.product_id, true, nextPct).subscribe({
      next: () => {
        this.successMsg.set(`Increased clearance discount for ${it.product_name} to ${nextPct}%.`);
        this.loadAll();
      },
    });
  }

  purgeProduct(it: DiscontinuingItem): void {
    const msg = it.is_out_of_shelf
      ? `Delete out-of-shelf product "${it.product_name}" and all related details from store tables?`
      : `"${it.product_name}" still has ${it.available_quantity} unit(s) on shelf. Delete product and all related details anyway?`;
    if (!window.confirm(msg)) return;
    this.api.purgeDiscontinuedProduct(it.product_id).subscribe({
      next: () => {
        this.successMsg.set(`Deleted "${it.product_name}" and its store records.`);
        this.loadAll();
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to delete product.');
      },
    });
  }
}
