import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Order } from '../../core/models/api.models';
import { AuthService } from '../../core/services/auth.service';
import { GroceryApiService } from '../../core/services/grocery-api.service';

@Component({
  selector: 'app-store-orders-grid',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>📋 All Orders Grid</h1>
          <p class="sub">
            Tabular view of all store orders. Filter by delivery status (including Delivered / Completed) or search by product name.
          </p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" (click)="loadOrders()" [disabled]="loading()">
          {{ loading() ? 'Refreshing...' : '↻ Refresh' }}
        </button>
      </div>

      @if (errorMsg()) {
        <div class="alert alert-error">{{ errorMsg() }}</div>
      }

      <!-- Filters Bar -->
      <section class="card filter-card">
        <div class="filter-head">
          <div>
            <h3>Filter &amp; Search Store Orders</h3>
            <p class="muted">Filter by delivery status (including Delivered / Completed) or search by product name.</p>
          </div>
          <span class="badge-filter-pill">
            Showing <strong>{{ filteredOrders().length }}</strong> of {{ orders().length }} orders · Total: <strong>INR {{ filteredTotal() | number:'1.2-2' }}</strong>
          </span>
        </div>

        <div class="filters-row">
          <label class="pro-field search-field">
            <span>Search by Product Name (or Order Ref)</span>
            <div class="search-inline">
              <input
                class="pro-input"
                type="search"
                [ngModel]="productSearch()"
                (ngModelChange)="productSearch.set($event)"
                placeholder="e.g. Milk, Onion, Paneer, ORD-..."
              />
              @if (productSearch()) {
                <button type="button" class="btn btn-secondary btn-sm" (click)="productSearch.set('')">
                  Clear
                </button>
              }
            </div>
          </label>

          <label class="pro-field status-field">
            <span>Filter by Status</span>
            <select
              class="pro-select"
              [ngModel]="statusFilter()"
              (ngModelChange)="statusFilter.set($event)"
            >
              <option value="all">All Statuses ({{ orders().length }})</option>
              <option value="active_only">Exclude Delivered (Active Only)</option>
              <option value="completed">Delivered / Completed ({{ statusCounts()['completed'] || 0 }})</option>
              <option value="placed">Placed ({{ statusCounts()['placed'] || 0 }})</option>
              <option value="preparing">Preparing ({{ statusCounts()['preparing'] || 0 }})</option>
              <option value="ready">Ready ({{ statusCounts()['ready'] || 0 }})</option>
              <option value="cancelled">Cancelled ({{ statusCounts()['cancelled'] || 0 }})</option>
            </select>
          </label>
        </div>
      </section>

      @if (auth.isStoreOwnerOrCoOwner() && filteredOrders().length > 0) {
        <div class="card bulk-bar">
          <label class="bulk-select-all">
            <input
              type="checkbox"
              [checked]="allFilteredSelected()"
              (change)="toggleSelectAllFiltered()"
            />
            <span>Select All Filtered ({{ filteredOrders().length }})</span>
          </label>
          <div class="bulk-actions">
            @if (selectedOrderIds().size > 0) {
              <button type="button" class="btn btn-secondary btn-sm" (click)="selectedOrderIds.set(emptySet())">
                Clear ({{ selectedOrderIds().size }})
              </button>
            }
            <button
              type="button"
              class="btn btn-danger btn-sm"
              [disabled]="selectedOrderIds().size === 0 || deleting()"
              (click)="deleteSelected()"
            >
              🗑 Delete Selected ({{ selectedOrderIds().size }})
            </button>
          </div>
        </div>
      }

      <!-- Orders Grid Table -->
      <section class="card table-card">
        @if (loading()) {
          <p class="muted">Loading orders...</p>
        } @else if (filteredOrders().length === 0) {
          <p class="muted">No orders match the current status or product search filter.</p>
        } @else {
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  @if (auth.isStoreOwnerOrCoOwner()) {
                    <th class="col-check"></th>
                  }
                  <th>Order Ref &amp; Date</th>
                  <th>Products</th>
                  <th>Fulfillment</th>
                  <th>Status</th>
                  <th class="num">Total</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (o of filteredOrders(); track o.order_id) {
                  <tr [class.row-selected]="selectedOrderIds().has(o.order_id)">
                    @if (auth.isStoreOwnerOrCoOwner()) {
                      <td class="col-check">
                        <input
                          type="checkbox"
                          [checked]="selectedOrderIds().has(o.order_id)"
                          (change)="toggleOrderSelection(o.order_id)"
                          [attr.aria-label]="'Select ' + o.order_reference"
                        />
                      </td>
                    }
                    <td>
                      <div class="ref">{{ o.order_reference }}</div>
                      <div class="muted">{{ o.created_at_utc | date:'medium' }}</div>
                    </td>
                    <td>
                      <ul class="prod-list">
                        @for (item of o.items; track item.order_item_id) {
                          <li [class.prod-match]="isProdMatch(item.product_name_snapshot)">
                            <span>{{ item.quantity }}× {{ item.product_name_snapshot }}</span>
                            <span class="muted">({{ item.unit_of_measure_snapshot }})</span>
                          </li>
                        }
                      </ul>
                    </td>
                    <td>
                      <span class="fulfill-tag">
                        {{ o.fulfillment_type === 'pickup' ? 'Self-Pickup' : 'Delivery' }}
                      </span>
                      @if (o.travel_mode === 'walk_or_cycle') {
                        <div class="eco-note">🚲 Walk/Cycle</div>
                      }
                    </td>
                    <td>
                      <span class="badge" [class]="'badge-' + o.status">
                        {{ formatStatusLabel(o.status) }}
                      </span>
                    </td>
                    <td class="num">
                      <strong>{{ o.currency_code }} {{ o.grand_total | number:'1.2-2' }}</strong>
                    </td>
                    <td>
                      <div class="row-actions">
                        @if (o.status === 'placed') {
                          <button type="button" class="btn btn-primary btn-sm" (click)="setStatus(o, 'preparing')">
                            Prepare
                          </button>
                        }
                        @if (o.status === 'preparing') {
                          <button type="button" class="btn btn-primary btn-sm" (click)="setStatus(o, 'ready')">
                            Ready
                          </button>
                        }
                        @if (o.status === 'ready') {
                          <button type="button" class="btn btn-secondary btn-sm" (click)="setStatus(o, 'completed')">
                            Mark Delivered
                          </button>
                        }
                        @if (auth.isStoreOwnerOrCoOwner()) {
                          <button
                            type="button"
                            class="btn btn-danger btn-sm"
                            [disabled]="deleting()"
                            (click)="deleteSingle(o)"
                          >
                            🗑 Delete
                          </button>
                        }
                      </div>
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
    .filter-card { border-left: 4px solid #0f766e; background: linear-gradient(180deg, #ffffff 0%, #f0fdfa 100%); }
    .filter-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.75rem; flex-wrap: wrap; }
    .filter-head h3 { margin: 0 0 0.2rem; font-size: 1.05rem; }
    .badge-filter-pill { background: #ccfbf1; color: #115e59; font-size: 0.8rem; font-weight: 600; padding: 0.3rem 0.75rem; border-radius: 999px; }
    .filters-row { display: flex; align-items: flex-end; gap: 0.85rem; flex-wrap: wrap; margin-top: 0.85rem; }
    .pro-field { display: flex; flex-direction: column; gap: 0.3rem; font-size: 0.8rem; font-weight: 600; color: #334155; }
    .search-field { flex: 1 1 320px; min-width: 260px; }
    .status-field { flex: 0 1 280px; min-width: 230px; }
    .search-inline { display: flex; align-items: center; gap: 0.45rem; }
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
    .bulk-bar { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.65rem 1rem; flex-wrap: wrap; }
    .bulk-select-all { display: inline-flex; align-items: center; gap: 0.5rem; font-weight: 600; font-size: 0.88rem; cursor: pointer; }
    .bulk-actions { display: flex; gap: 0.5rem; }
    .table-card { padding: 0.75rem 1rem; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
    th, td { text-align: left; padding: 0.6rem 0.5rem; border-bottom: 1px solid var(--border); vertical-align: top; }
    th.num, td.num { text-align: right; white-space: nowrap; }
    .col-check { width: 32px; text-align: center; }
    .ref { font-weight: 700; }
    .muted { color: var(--text-muted); font-size: 0.78rem; }
    .prod-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.2rem; }
    .prod-match { background: #fef9c3; padding: 0.05rem 0.25rem; border-radius: 4px; font-weight: 600; }
    .fulfill-tag { background: #eef2ff; color: #3730a3; padding: 0.15rem 0.45rem; border-radius: 999px; font-size: 0.75rem; font-weight: 600; }
    .eco-note { font-size: 0.75rem; color: #15803d; margin-top: 0.2rem; }
    .badge { display: inline-block; padding: 0.18rem 0.55rem; border-radius: 999px; font-size: 0.75rem; font-weight: 700; text-transform: capitalize; }
    .badge-placed { background: #fef3c7; color: #92400e; }
    .badge-preparing { background: #dbeafe; color: #1e40af; }
    .badge-ready { background: #e0e7ff; color: #3730a3; }
    .badge-completed { background: #dcfce7; color: #166534; }
    .badge-cancelled { background: #fee2e2; color: #991b1b; }
    .row-actions { display: flex; gap: 0.35rem; flex-wrap: wrap; }
    .row-selected { background: #fef2f2; }
  `],
})
export class StoreOrdersGridComponent implements OnInit {
  private readonly api = inject(GroceryApiService);
  readonly auth = inject(AuthService);

  readonly orders = signal<Order[]>([]);
  readonly loading = signal(true);
  readonly deleting = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly productSearch = signal('');
  readonly statusFilter = signal('all');
  readonly selectedOrderIds = signal<Set<number>>(new Set());

  readonly statusCounts = computed(() => {
    const counts: Record<string, number> = {};
    for (const o of this.orders()) {
      counts[o.status] = (counts[o.status] || 0) + 1;
    }
    return counts;
  });

  readonly filteredOrders = computed(() => {
    const status = this.statusFilter();
    const q = this.productSearch().trim().toLowerCase();
    return this.orders().filter((o) => {
      if (status === 'active_only') {
        if (o.status === 'completed' || o.status === 'cancelled') return false;
      } else if (status !== 'all') {
        if (o.status !== status) return false;
      }
      if (q) {
        const refMatch = o.order_reference.toLowerCase().includes(q);
        const prodMatch = o.items.some((i) =>
          i.product_name_snapshot.toLowerCase().includes(q)
        );
        if (!refMatch && !prodMatch) return false;
      }
      return true;
    });
  });

  readonly filteredTotal = computed(() =>
    this.filteredOrders().reduce((sum, o) => sum + Number(o.grand_total || 0), 0)
  );

  readonly allFilteredSelected = computed(() => {
    const list = this.filteredOrders();
    if (list.length === 0) return false;
    const sel = this.selectedOrderIds();
    return list.every((o) => sel.has(o.order_id));
  });

  ngOnInit(): void {
    this.loadOrders();
  }

  emptySet(): Set<number> {
    return new Set<number>();
  }

  loadOrders(): void {
    this.loading.set(true);
    this.errorMsg.set(null);
    this.api.getStoreOwnerOrders().subscribe({
      next: (list) => {
        this.orders.set(list);
        this.loading.set(false);
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to load store orders.');
        this.loading.set(false);
      },
    });
  }

  formatStatusLabel(status: string): string {
    return status === 'completed' ? 'Delivered' : status;
  }

  isProdMatch(name: string): boolean {
    const q = this.productSearch().trim().toLowerCase();
    return q.length > 0 && name.toLowerCase().includes(q);
  }

  toggleOrderSelection(orderId: number): void {
    const next = new Set(this.selectedOrderIds());
    if (next.has(orderId)) {
      next.delete(orderId);
    } else {
      next.add(orderId);
    }
    this.selectedOrderIds.set(next);
  }

  toggleSelectAllFiltered(): void {
    const next = new Set(this.selectedOrderIds());
    if (this.allFilteredSelected()) {
      for (const o of this.filteredOrders()) {
        next.delete(o.order_id);
      }
    } else {
      for (const o of this.filteredOrders()) {
        next.add(o.order_id);
      }
    }
    this.selectedOrderIds.set(next);
  }

  setStatus(order: Order, nextStatus: string): void {
    this.api.updateStoreOrderStatus(order.order_id, nextStatus).subscribe({
      next: (updated) => {
        this.orders.set(
          this.orders().map((o) => (o.order_id === updated.order_id ? updated : o))
        );
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to update order status.');
      },
    });
  }

  deleteSingle(order: Order): void {
    if (!window.confirm(`Delete order ${order.order_reference}?`)) return;
    this.deleting.set(true);
    this.api.deleteStoreOrder(order.order_id).subscribe({
      next: () => {
        this.orders.set(this.orders().filter((o) => o.order_id !== order.order_id));
        const next = new Set(this.selectedOrderIds());
        next.delete(order.order_id);
        this.selectedOrderIds.set(next);
        this.deleting.set(false);
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to delete order.');
        this.deleting.set(false);
      },
    });
  }

  deleteSelected(): void {
    const ids = Array.from(this.selectedOrderIds());
    if (ids.length === 0) return;
    if (!window.confirm(`Delete ${ids.length} selected order(s)?`)) return;
    this.deleting.set(true);
    this.api.bulkDeleteStoreOrders(ids).subscribe({
      next: (res) => {
        const delSet = new Set(res.deleted_order_ids);
        this.orders.set(this.orders().filter((o) => !delSet.has(o.order_id)));
        this.selectedOrderIds.set(new Set());
        this.deleting.set(false);
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to delete selected orders.');
        this.deleting.set(false);
      },
    });
  }
}
