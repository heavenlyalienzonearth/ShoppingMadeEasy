import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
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
          <h1>🏷 Discontinuing Products Clearance Monitor</h1>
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
        <h3>Mark Product as Discontinuing (Manufacturer Stopped)</h3>
        <div class="mark-row">
          <select class="input" [(ngModel)]="selectedProductId">
            <option [ngValue]="0">Select a store product...</option>
            @for (p of allProducts(); track p.product_id) {
              <option [ngValue]="p.product_id">
                {{ p.brand_name || 'Standard' }} — {{ p.product_name }} ({{ p.unit_of_measure }}, Stock: {{ p.available_quantity }})
              </option>
            }
          </select>
          <label class="disc-input-wrap">
            <span>Initial Max Discount %</span>
            <input class="input disc-num" type="number" min="0" max="95" [(ngModel)]="initialDiscountPct" />
          </label>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            [disabled]="!selectedProductId"
            (click)="markAsDiscontinuing()"
          >
            Mark for Clearance
          </button>
        </div>
      </section>

      <section class="card">
        <h2>Discontinuing Shelf Monitor ({{ items().length }})</h2>
        @if (loading()) {
          <p class="muted">Loading discontinuing products...</p>
        } @else if (items().length === 0) {
          <p class="muted">No products are currently marked as discontinuing.</p>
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
                @for (it of items(); track it.product_id) {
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
                          class="input disc-num"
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
    .mark-row { display: flex; align-items: flex-end; gap: 0.75rem; flex-wrap: wrap; margin-top: 0.6rem; }
    .mark-row select { min-width: 280px; flex: 1; }
    .disc-input-wrap { display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.8rem; font-weight: 600; }
    .disc-num { width: 82px; text-align: center; }
    .disc-edit { display: flex; align-items: center; gap: 0.35rem; }
    .table-wrap { overflow-x: auto; margin-top: 0.65rem; }
    table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
    th, td { text-align: left; padding: 0.6rem 0.5rem; border-bottom: 1px solid var(--border); }
    th.num, td.num { text-align: right; }
    .muted { color: var(--text-muted); font-size: 0.78rem; }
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

  selectedProductId = 0;
  initialDiscountPct = 50;

  ngOnInit(): void {
    this.loadAll();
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
