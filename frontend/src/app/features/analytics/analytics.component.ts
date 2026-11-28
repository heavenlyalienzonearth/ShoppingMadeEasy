import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MonthlySpendingResponse, Store } from '../../core/models/api.models';
import { GroceryApiService } from '../../core/services/grocery-api.service';

@Component({
  selector: 'app-analytics',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="page">
      <div class="head">
        <div>
          <h1>Spending Analytics</h1>
          <p class="subtitle">Monthly spending trends, category breakdown, and per-order totals.</p>
        </div>
      </div>

      <section class="card filters">
        <div class="filter-field">
          <label for="a-month">Month</label>
          <select id="a-month" class="form-control" [ngModel]="selectedMonth()" (ngModelChange)="selectedMonth.set(+$event); load()">
            @for (m of months; track m.value) {
              <option [value]="m.value">{{ m.label }}</option>
            }
          </select>
        </div>
        <div class="filter-field">
          <label for="a-year">Year</label>
          <select id="a-year" class="form-control" [ngModel]="selectedYear()" (ngModelChange)="selectedYear.set(+$event); load()">
            @for (y of years; track y) {
              <option [value]="y">{{ y }}</option>
            }
          </select>
        </div>
        <div class="filter-field">
          <label for="a-store">Store</label>
          <select id="a-store" class="form-control" [ngModel]="selectedStoreId()" (ngModelChange)="selectedStoreId.set($event ? +$event : null); load()">
            <option [ngValue]="null">All Stores</option>
            @for (s of stores(); track s.store_id) {
              <option [value]="s.store_id">{{ s.store_name }}</option>
            }
          </select>
        </div>
      </section>

      @if (loading()) {
        <div class="card">Loading spending analytics...</div>
      } @else {
        @if (data(); as d) {
        <div class="alert alert-info">
          Showing analytics in timezone <strong>{{ d.timezone }}</strong>. Cancelled and deleted orders are excluded from spending totals.
        </div>

        <section class="kpi-grid">
          <div class="card">
            <div class="kpi-label">Selected Month Spend</div>
            <div class="kpi-value">{{ d.currency_code }} {{ d.current_month_spend | number:'1.2-2' }}</div>
          </div>
          <div class="card">
            <div class="kpi-label">Previous Month Spend</div>
            <div class="kpi-value">{{ d.currency_code }} {{ d.previous_month_spend | number:'1.2-2' }}</div>
            <div class="kpi-sub">
              @if (d.month_over_month_change_pct !== null) {
                {{ d.month_over_month_change_pct >= 0 ? '+' : '' }}{{ d.month_over_month_change_pct }}% vs previous month
              } @else {
                No previous month orders
              }
            </div>
          </div>
          <div class="card">
            <div class="kpi-label">Orders in Month</div>
            <div class="kpi-value">{{ d.selected_month_order_count }}</div>
          </div>
          <div class="card">
            <div class="kpi-label">Average Order Value</div>
            <div class="kpi-value">{{ d.currency_code }} {{ d.selected_month_average_order_value | number:'1.2-2' }}</div>
          </div>
        </section>

        <div class="charts-grid">
          <section class="card">
            <h2>6-Month Spending Trend</h2>
            <div class="bar-chart">
              @for (pt of d.monthly_breakdown; track pt.month_label) {
                <div class="bar-col">
                  <div class="bar-amount">{{ d.currency_code }} {{ pt.total_spend | number:'1.0-0' }}</div>
                  <div class="bar-track">
                    <div class="bar-fill" [style.height.%]="barHeightPct(pt.total_spend)"></div>
                  </div>
                  <div class="bar-label">{{ pt.month_label }}</div>
                  <div class="bar-count">{{ pt.order_count }} orders</div>
                </div>
              }
            </div>
          </section>

          <section class="card">
            <h2>Category Breakdown</h2>
            @if (d.category_breakdown.length === 0) {
              <p class="muted">No qualifying orders in this period.</p>
            } @else {
              <ul class="cat-list">
                @for (cat of d.category_breakdown; track cat.category_name) {
                  <li>
                    <div>
                      <strong>{{ cat.category_name }}</strong>
                      <span class="muted"> ({{ cat.item_count }} items)</span>
                    </div>
                    <strong>{{ d.currency_code }} {{ cat.total_spend | number:'1.2-2' }}</strong>
                  </li>
                }
              </ul>
            }
          </section>
        </div>

        <section class="card">
          <h2>Per-Order Spending Details</h2>
          @if (d.orders.length === 0) {
            <p class="muted">No qualifying orders for the selected filters.</p>
          } @else {
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Store</th>
                    <th>Date</th>
                    <th>Items</th>
                    <th>Subtotal</th>
                    <th>Tax</th>
                    <th>Grand Total</th>
                  </tr>
                </thead>
                <tbody>
                  @for (o of d.orders; track o.order_id) {
                    <tr>
                      <td><a [routerLink]="['/orders', o.order_id]">{{ o.order_reference }}</a></td>
                      <td>{{ o.store_name }}</td>
                      <td>{{ o.created_at_utc | date:'medium' }}</td>
                      <td>{{ o.item_count }}</td>
                      <td>{{ o.currency_code }} {{ o.subtotal | number:'1.2-2' }}</td>
                      <td>{{ o.currency_code }} {{ o.tax_total | number:'1.2-2' }}</td>
                      <td><strong>{{ o.currency_code }} {{ o.grand_total | number:'1.2-2' }}</strong></td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>
        }
      }
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1.25rem; }
    .head h1 { margin: 0 0 0.25rem; font-size: 1.5rem; }
    .subtitle { margin: 0; color: var(--text-muted); font-size: 0.92rem; }
    .filters { display: flex; gap: 1rem; flex-wrap: wrap; }
    .filter-field { min-width: 180px; display: flex; flex-direction: column; gap: 0.3rem; }
    .filter-field label { font-size: 0.82rem; font-weight: 600; color: var(--text-muted); }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem; }
    .kpi-label { font-size: 0.84rem; color: var(--text-muted); font-weight: 600; }
    .kpi-value { font-size: 1.5rem; font-weight: 800; margin: 0.3rem 0; }
    .kpi-sub { font-size: 0.8rem; color: var(--text-muted); }
    .charts-grid { display: grid; grid-template-columns: 1.4fr 1fr; gap: 1.25rem; }
    .charts-grid h2, section h2 { margin: 0 0 1rem; font-size: 1.1rem; }
    .bar-chart {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: 0.75rem;
      align-items: end;
      min-height: 210px;
    }
    .bar-col { display: flex; flex-direction: column; align-items: center; gap: 0.3rem; }
    .bar-amount { font-size: 0.75rem; font-weight: 700; }
    .bar-track {
      width: 100%;
      max-width: 44px;
      height: 130px;
      background: var(--surface-alt);
      border-radius: 6px;
      display: flex;
      align-items: flex-end;
      overflow: hidden;
    }
    .bar-fill { width: 100%; background: var(--primary); border-radius: 6px 6px 0 0; min-height: 4px; }
    .bar-label { font-size: 0.78rem; font-weight: 600; }
    .bar-count { font-size: 0.72rem; color: var(--text-muted); }
    .cat-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.75rem; }
    .cat-list li { display: flex; justify-content: space-between; border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; }
    .muted { color: var(--text-muted); font-size: 0.85rem; }
    @media (max-width: 900px) {
      .charts-grid { grid-template-columns: 1fr; }
    }
  `],
})
export class AnalyticsComponent implements OnInit {
  private readonly api = inject(GroceryApiService);

  private readonly now = new Date();
  readonly selectedMonth = signal(this.now.getMonth() + 1);
  readonly selectedYear = signal(this.now.getFullYear());
  readonly selectedStoreId = signal<number | null>(null);

  readonly stores = signal<Store[]>([]);
  readonly data = signal<MonthlySpendingResponse | null>(null);
  readonly loading = signal(true);

  readonly years = [this.now.getFullYear() - 1, this.now.getFullYear(), this.now.getFullYear() + 1];
  readonly months = [
    { value: 1, label: 'January' }, { value: 2, label: 'February' }, { value: 3, label: 'March' },
    { value: 4, label: 'April' }, { value: 5, label: 'May' }, { value: 6, label: 'June' },
    { value: 7, label: 'July' }, { value: 8, label: 'August' }, { value: 9, label: 'September' },
    { value: 10, label: 'October' }, { value: 11, label: 'November' }, { value: 12, label: 'December' },
  ];

  readonly maxMonthlySpend = computed(() => {
    const pts = this.data()?.monthly_breakdown ?? [];
    return Math.max(1, ...pts.map((p) => Number(p.total_spend)));
  });

  ngOnInit(): void {
    this.api.getStores().subscribe((s) => this.stores.set(s));
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.api
      .getMonthlySpending({
        year: this.selectedYear(),
        month: this.selectedMonth(),
        storeId: this.selectedStoreId(),
      })
      .subscribe({
        next: (res) => {
          this.data.set(res);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  barHeightPct(val: number): number {
    return Math.max(4, Math.round((Number(val) / this.maxMonthlySpend()) * 100));
  }
}
