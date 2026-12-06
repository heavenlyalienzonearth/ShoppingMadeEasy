import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ConfigService } from '../../core/services/config.service';
import { DraftCartService } from '../../core/services/draft-cart.service';
import { GroceryApiService } from '../../core/services/grocery-api.service';
import {
  DashboardData,
  FavoriteProductItem,
  OrderSummary,
  ProductSearchItem,
  ProductStoreComparison,
  StorePriceComparisonItem,
} from '../../core/models/api.models';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog.component';
import { PickupReminderModalComponent } from '../../shared/components/pickup-reminder-modal.component';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, ConfirmDialogComponent, PickupReminderModalComponent],
  template: `
    <div class="page">
      @if (loading()) {
        <div class="card">Loading your dashboard...</div>
      } @else if (errorMsg()) {
        <div class="alert alert-error">{{ errorMsg() }}</div>
      } @else {
        @if (data(); as d) {
        <section class="welcome-banner card">
          <div>
            <div class="eco-slogan">A HEALTHIER BASKET TODAY. A HEALTHIER PLANET TOMORROW.</div>
            <h1>Welcome back, {{ d.user_full_name }}</h1>
            <div class="flashy-promise">
              <span class="pulse-dot" aria-hidden="true"></span>
              <span>Healthy groceries with a lower environmental impact · Better food choices, less waste, responsible delivery.</span>
            </div>
            <p class="clock-line">
              <span>{{ liveClock() }}</span>
              <span class="tz-pill">{{ d.timezone }}</span>
            </p>
          </div>
          <div style="display:flex; gap:0.6rem; flex-wrap:wrap;">
            @if (d.recent_orders.length > 0) {
              <button
                type="button"
                class="btn btn-secondary"
                [disabled]="repeatingLast()"
                (click)="repeatLastOrder()"
              >
                {{ repeatingLast() ? 'Loading Basket...' : '🔁 Repeat Last Order' }}
              </button>
            }
            <a routerLink="/new-order" class="btn btn-primary">+ Place a New Order</a>
          </div>
        </section>

        <section class="kpi-grid" aria-label="Spending overview">
          <div class="card kpi-card">
            <div class="kpi-label">{{ d.spending_overview.current_month_label }} Spend</div>
            <div class="kpi-value">
              {{ d.spending_overview.currency_code }} {{ d.spending_overview.current_month_spend | number:'1.2-2' }}
            </div>
            <div class="kpi-sub">{{ d.spending_overview.current_month_orders }} qualifying orders</div>
          </div>

          <div class="card kpi-card">
            <div class="kpi-label">{{ d.spending_overview.previous_month_label }} Spend</div>
            <div class="kpi-value">
              {{ d.spending_overview.currency_code }} {{ d.spending_overview.previous_month_spend | number:'1.2-2' }}
            </div>
            <div class="kpi-sub">
              @if (d.spending_overview.month_over_month_change_pct !== null) {
                {{ d.spending_overview.month_over_month_change_pct >= 0 ? '+' : '' }}{{ d.spending_overview.month_over_month_change_pct }}% vs previous month
              } @else {
                No previous month baseline
              }
            </div>
          </div>

          <div class="card kpi-card">
            <div class="kpi-label">Average Order Value</div>
            <div class="kpi-value">
              {{ d.spending_overview.currency_code }} {{ d.spending_overview.average_order_value | number:'1.2-2' }}
            </div>
            <div class="kpi-sub">Across {{ d.spending_overview.total_order_count }} total orders</div>
          </div>

          <div class="card kpi-card wallet-kpi">
            <div class="kpi-label">Eco Wallet Balance</div>
            <div class="kpi-value">
              {{ d.spending_overview.currency_code }} {{ d.wallet_balance | number:'1.2-2' }}
            </div>
            <div class="kpi-sub">
              Total self-pickup savings: {{ d.spending_overview.currency_code }} {{ d.total_pickup_savings | number:'1.2-2' }}
            </div>
          </div>
        </section>

        @if (favorites().length > 0) {
          <section class="card" aria-label="Your favorite products" style="margin-bottom: 1.25rem;">
            <div class="section-head">
              <div>
                <h2>⭐ Your Favorites ({{ favorites().length }})</h2>
                <p class="compare-sub">Quickly compare prices or reorder your saved grocery staples.</p>
              </div>
            </div>
            <div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 0.75rem; margin-top: 0.75rem;">
              @for (fav of favorites(); track fav.favorite_id) {
                <div style="border:1px solid var(--border); border-radius:8px; padding:0.7rem; display:flex; flex-direction:column; gap:0.4rem; justify-content:space-between;">
                  <div>
                    <span class="cat-pill">{{ fav.category_name }}</span>
                    <div style="font-weight:700; margin-top:0.25rem;">{{ fav.brand_name }} — {{ fav.product_name }}</div>
                    <div class="compare-sub">{{ fav.unit_of_measure }}</div>
                  </div>
                  <div style="display:flex; gap:0.4rem;">
                    <button type="button" class="btn btn-primary btn-sm" (click)="compareFavorite(fav)">
                      Compare &amp; Order
                    </button>
                    <button type="button" class="btn btn-secondary btn-sm" (click)="removeFavoriteItem(fav)">
                      Remove
                    </button>
                  </div>
                </div>
              }
            </div>
          </section>
        }

        <section class="card compare-card" aria-label="Compare product prices across stores">
          <div class="section-head">
            <div>
              <h2>Compare Product Prices Across Stores</h2>
              <p class="compare-sub">Type at least 3 characters of a product name to compare prices across all stores before ordering.</p>
            </div>
          </div>

          <div class="compare-search-wrap">
            <label for="compare-search" class="sr-only">Search product to compare</label>
            <input
              id="compare-search"
              type="search"
              class="form-control"
              placeholder="Type at least 3 characters (e.g. Basmati, Spinach, Milk)..."
              [ngModel]="compareQuery()"
              (ngModelChange)="onCompareQueryChange($event)"
            />

            @if (compareSuggestions().length > 0) {
              <ul class="compare-dropdown" role="listbox" aria-label="Matching products">
                @for (p of compareSuggestions(); track p.product_id) {
                  <li>
                    <button type="button" class="dropdown-item" (click)="selectProductToCompare(p)">
                      <span><strong>{{ p.product_name }}</strong> ({{ p.unit_of_measure }})</span>
                      <span class="cat-pill">{{ p.category_name }}</span>
                    </button>
                  </li>
                }
              </ul>
            } @else if (compareQuery().trim().length >= 3 && !searchingCompare() && !selectedComparison()) {
              <p class="muted compare-empty">No products found matching "{{ compareQuery() }}".</p>
            }
          </div>

          @if (loadingComparison()) {
            <p class="muted">Comparing prices across stores...</p>
          } @else {
            @if (selectedComparison(); as cmp) {
            <div class="cmp-header">
              <div>
                <strong>{{ cmp.product_name }}</strong> · {{ cmp.unit_of_measure }} · {{ cmp.category_name }}
              </div>
              <button type="button" class="btn btn-secondary btn-sm" (click)="clearComparison()">Clear</button>
            </div>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Store</th>
                    <th>Area</th>
                    <th>Price</th>
                    <th>Stock</th>
                    <th>Pickup Reward</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  @for (st of cmp.stores; track st.store_id) {
                    <tr [class.best-row]="st.is_best_price">
                      <td>
                        <strong>{{ st.store_name }}</strong>
                        @if (st.is_best_price) {
                          <span class="best-pill">Best Price</span>
                        }
                      </td>
                      <td>{{ st.area }}, {{ st.city }}</td>
                      <td><strong>{{ st.currency_code }} {{ st.unit_price | number:'1.2-2' }}</strong></td>
                      <td>
                        @if (st.is_available) {
                          <span class="stock-ok">{{ st.available_quantity }} in stock</span>
                        } @else {
                          <span class="stock-out">Out of stock</span>
                        }
                      </td>
                      <td>+{{ st.pickup_reward_pct }}% wallet</td>
                      <td>
                        <button
                          type="button"
                          class="btn btn-primary btn-sm"
                          [disabled]="!st.is_available"
                          (click)="orderFromComparedStore(cmp, st)"
                        >
                          Order from This Store
                        </button>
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
            <h2>Recent Orders</h2>
            <a routerLink="/orders" class="btn btn-secondary btn-sm">View All Orders</a>
          </div>

          @if (actionError()) {
            <div class="alert alert-error">{{ actionError() }}</div>
          }

          @if (d.recent_orders.length === 0) {
            <div class="empty-state">
              <p>You haven't placed any grocery orders yet.</p>
              <a routerLink="/new-order" class="btn btn-primary">Place Your First Order</a>
            </div>
          } @else {
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Store</th>
                    <th>Date ({{ d.timezone }})</th>
                    <th>Status</th>
                    <th>Items</th>
                    <th>Pickup Savings</th>
                    <th>Total</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (o of d.recent_orders; track o.order_id) {
                    <tr>
                      <td><strong>{{ o.order_reference }}</strong></td>
                      <td>{{ o.store_name }}</td>
                      <td>{{ formatInTimezone(o.created_at_utc, d.timezone) }}</td>
                      <td>
                        <span class="badge" [class]="'badge-' + o.status">{{ o.status }}</span>
                        @if (o.scheduled_delivery_at_utc) {
                          <div class="sched-note">Delivery: {{ formatInTimezone(o.scheduled_delivery_at_utc, d.timezone) }}</div>
                        }
                      </td>
                      <td>{{ o.item_count }}</td>
                      <td>
                        @if (o.fulfillment_type === 'pickup') {
                          <div class="savings-cell">
                            <span class="saved-amt">
                              +{{ o.currency_code }} {{ (o.pickup_reward_amount + (o.green_bonus_status === 'verified' ? o.green_bonus_amount : 0)) | number:'1.2-2' }}
                            </span>
                            @if (o.green_bonus_status === 'pending_verification') {
                              <small class="pending-note">(+{{ o.currency_code }} {{ o.green_bonus_amount | number:'1.2-2' }} pending security)</small>
                            } @else if (o.green_bonus_status === 'verified') {
                              <small class="verified-note">(Walk/Cycle verified)</small>
                            }
                          </div>
                        } @else {
                          <span class="muted">Delivery</span>
                        }
                      </td>
                      <td>{{ o.currency_code }} {{ o.grand_total | number:'1.2-2' }}</td>
                      <td class="actions-cell">
                        <a [routerLink]="['/orders', o.order_id]" class="btn btn-secondary btn-sm">View</a>
                        <button type="button" class="btn btn-secondary btn-sm" (click)="tryEdit(o)">Edit</button>
                        <button type="button" class="btn btn-secondary btn-sm" (click)="duplicate(o)">Duplicate</button>
                        @if (config.config()?.order_allow_delete ?? true) {
                          <button type="button" class="btn btn-danger btn-sm" (click)="confirmDelete(o)">Delete</button>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>
        }
      }

      <app-confirm-dialog
        [open]="pendingDelete() !== null"
        title="Delete / Cancel Order"
        [message]="'Are you sure you want to cancel/remove order ' + (pendingDelete()?.order_reference ?? '') + '?'"
        confirmLabel="Yes, Remove Order"
        (confirmed)="executeDelete()"
        (cancelled)="pendingDelete.set(null)"
      />

      <app-pickup-reminder-modal
        [open]="lockedOrderModal() !== null"
        [orderRef]="lockedOrderModal()?.order_reference ?? ''"
        [cutoffHours]="config.config()?.order_edit_cutoff_hours ?? 3"
        [pickupRewardPct]="lockedOrderModal()?.store_pickup_reward_pct ?? 1"
        [greenBonusPct]="config.config()?.wallet_green_travel_bonus_pct ?? 0.3"
        (closed)="lockedOrderModal.set(null)"
      />
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1.25rem; }
    .welcome-banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 1rem;
      background: linear-gradient(120deg, #ffffff 0%, #eef7f2 100%);
    }
    .welcome-banner h1 { margin: 0 0 0.4rem; font-size: 1.55rem; }
    .flashy-promise {
      display: inline-flex;
      align-items: center;
      gap: 0.55rem;
      margin: 0.25rem 0 0.65rem;
      padding: 0.55rem 1rem;
      border-radius: 999px;
      background: linear-gradient(90deg, #0f7a48, #1fa463, #e07a22, #0f7a48);
      background-size: 250% 100%;
      animation: ecoShimmer 6s ease infinite;
      color: #ffffff;
      font-weight: 700;
      font-size: 0.88rem;
      box-shadow: 0 4px 16px rgba(20, 122, 75, 0.28);
    }
    .pulse-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #d8ffea;
      flex-shrink: 0;
      box-shadow: 0 0 0 0 rgba(216, 255, 234, 0.8);
      animation: ecoPulse 1.8s infinite;
    }
    @keyframes ecoShimmer {
      0% { background-position: 0% 50%; }
      50% { background-position: 100% 50%; }
      100% { background-position: 0% 50%; }
    }
    @keyframes ecoPulse {
      0% { box-shadow: 0 0 0 0 rgba(216, 255, 234, 0.85); }
      70% { box-shadow: 0 0 0 8px rgba(216, 255, 234, 0); }
      100% { box-shadow: 0 0 0 0 rgba(216, 255, 234, 0); }
    }
    .eco-slogan {
      font-size: 0.76rem;
      font-weight: 800;
      letter-spacing: 0.05em;
      color: var(--primary);
      margin-bottom: 0.3rem;
    }
    .clock-line {
      margin: 0;
      display: flex;
      align-items: center;
      gap: 0.6rem;
      color: var(--text-muted);
      font-size: 0.92rem;
    }
    .tz-pill {
      background: var(--surface);
      border: 1px solid var(--border);
      padding: 0.1rem 0.5rem;
      border-radius: 999px;
      font-size: 0.78rem;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 1rem;
    }
    .kpi-label { font-size: 0.85rem; color: var(--text-muted); font-weight: 600; }
    .kpi-value { font-size: 1.6rem; font-weight: 800; margin: 0.35rem 0 0.25rem; color: var(--text); }
    .kpi-sub { font-size: 0.82rem; color: var(--text-muted); }
    .section-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1rem;
    }
    .section-head h2 { margin: 0; font-size: 1.15rem; }
    .actions-cell { display: flex; gap: 0.4rem; flex-wrap: wrap; }
    .empty-state { text-align: center; padding: 2rem 1rem; color: var(--text-muted); }
    .wallet-kpi { background: linear-gradient(135deg, #ffffff 0%, #e8f5ee 100%); border-color: #b7dfc9; }
    .savings-cell { display: flex; flex-direction: column; font-size: 0.84rem; }
    .saved-amt { color: var(--primary); font-weight: 700; }
    .pending-note { color: var(--warning); font-size: 0.76rem; }
    .verified-note { color: var(--primary); font-size: 0.76rem; }
    .muted { color: var(--text-muted); font-size: 0.84rem; }
    .sched-note { font-size: 0.75rem; color: var(--text-muted); margin-top: 0.2rem; }
    .compare-sub { margin: 0.2rem 0 0; font-size: 0.86rem; color: var(--text-muted); }
    .compare-search-wrap { position: relative; max-width: 540px; margin-bottom: 0.75rem; }
    .compare-dropdown {
      list-style: none;
      margin: 0.35rem 0 0;
      padding: 0.35rem;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      background: var(--surface);
      box-shadow: var(--shadow);
      max-height: 240px;
      overflow-y: auto;
    }
    .dropdown-item {
      width: 100%;
      border: none;
      background: transparent;
      padding: 0.55rem 0.7rem;
      border-radius: 6px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      text-align: left;
      cursor: pointer;
      font-size: 0.9rem;
    }
    .dropdown-item:hover { background: var(--primary-soft); }
    .cat-pill {
      font-size: 0.74rem;
      background: var(--surface-alt);
      padding: 0.12rem 0.5rem;
      border-radius: 999px;
      color: var(--text-muted);
    }
    .compare-empty { margin-top: 0.45rem; }
    .cmp-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 0.75rem;
      padding: 0.55rem 0.85rem;
      background: var(--surface-alt);
      border-radius: var(--radius-sm);
    }
    .best-row { background: #f2fbf6; }
    .best-pill {
      margin-left: 0.45rem;
      background: var(--primary);
      color: #fff;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 0.1rem 0.45rem;
      border-radius: 999px;
    }
    .stock-ok { color: var(--primary); font-weight: 600; font-size: 0.84rem; }
    .stock-out { color: var(--danger); font-weight: 600; font-size: 0.84rem; }
  `],
})
export class DashboardComponent implements OnInit, OnDestroy {
  private readonly api = inject(GroceryApiService);
  private readonly cart = inject(DraftCartService);
  private readonly router = inject(Router);
  readonly config = inject(ConfigService);

  readonly loading = signal(true);
  readonly errorMsg = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly data = signal<DashboardData | null>(null);
  readonly liveClock = signal('');
  readonly pendingDelete = signal<OrderSummary | null>(null);
  readonly lockedOrderModal = signal<OrderSummary | null>(null);

  readonly compareQuery = signal('');
  readonly searchingCompare = signal(false);
  readonly compareSuggestions = signal<ProductSearchItem[]>([]);
  readonly loadingComparison = signal(false);
  readonly selectedComparison = signal<ProductStoreComparison | null>(null);
  readonly favorites = signal<FavoriteProductItem[]>([]);
  readonly repeatingLast = signal(false);

  private clockTimer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    this.loadDashboard();
    this.loadFavorites();
  }

  loadFavorites(): void {
    this.api.getFavorites().subscribe({
      next: (list) => this.favorites.set(list),
    });
  }

  repeatLastOrder(): void {
    this.repeatingLast.set(true);
    this.actionError.set(null);
    this.api.getLastOrder().subscribe({
      next: (lastOrder) => {
        forkJoin({
          store: this.api.getStore(lastOrder.store_id),
          inv: this.api.getStoreInventory(lastOrder.store_id),
        }).subscribe({
          next: ({ store, inv }) => {
            this.cart.clear();
            this.cart.selectStore(store);
            const invMap = new Map(inv.map((i) => [i.product_id, i]));
            for (const item of lastOrder.items) {
              const live = invMap.get(item.product_id);
              if (live) {
                this.cart.addItem(live, Math.min(item.quantity, Math.max(live.available_quantity, 1)));
              }
            }
            this.repeatingLast.set(false);
            this.router.navigate(['/new-order']);
          },
          error: () => {
            this.repeatingLast.set(false);
            this.actionError.set('Unable to load store inventory for your last order.');
          },
        });
      },
      error: (err) => {
        this.repeatingLast.set(false);
        this.actionError.set(err?.error?.error?.message || 'No previous order found to repeat.');
      },
    });
  }

  compareFavorite(fav: FavoriteProductItem): void {
    this.selectProductToCompare({
      product_id: fav.product_id,
      product_name: fav.product_name,
      description: null,
      category_id: 0,
      category_name: fav.category_name,
      unit_of_measure: fav.unit_of_measure,
      image_reference: null,
      is_active: true,
    });
  }

  removeFavoriteItem(fav: FavoriteProductItem): void {
    this.api.removeFavorite(fav.product_id).subscribe({
      next: () => {
        this.favorites.set(this.favorites().filter((f) => f.product_id !== fav.product_id));
      },
    });
  }

  ngOnDestroy(): void {
    if (this.clockTimer) clearInterval(this.clockTimer);
  }

  loadDashboard(): void {
    this.loading.set(true);
    this.api.getDashboard().subscribe({
      next: (res) => {
        this.data.set(res);
        this.loading.set(false);
        this.startClock(res.timezone);
      },
      error: (err) => {
        this.loading.set(false);
        this.errorMsg.set(err?.error?.error?.message || 'Unable to load dashboard.');
      },
    });
  }

  private startClock(tz: string): void {
    if (this.clockTimer) clearInterval(this.clockTimer);
    const update = () => {
      try {
        this.liveClock.set(
          new Intl.DateTimeFormat('en-IN', {
            timeZone: tz,
            dateStyle: 'full',
            timeStyle: 'medium',
          }).format(new Date())
        );
      } catch {
        this.liveClock.set(new Date().toLocaleString());
      }
    };
    update();
    this.clockTimer = setInterval(update, 1000);
  }

  formatInTimezone(iso: string, tz: string): string {
    try {
      return new Intl.DateTimeFormat('en-IN', {
        timeZone: tz,
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(iso));
    } catch {
      return new Date(iso).toLocaleString();
    }
  }

  tryEdit(order: OrderSummary): void {
    if (order.is_editable_now === false) {
      this.lockedOrderModal.set(order);
      return;
    }
    this.router.navigate(['/orders', order.order_id]);
  }

  duplicate(order: OrderSummary): void {
    this.actionError.set(null);
    this.api.duplicateOrder(order.order_id).subscribe({
      next: (created) => this.router.navigate(['/orders', created.order_id]),
      error: (err) => this.actionError.set(err?.error?.error?.message || 'Failed to duplicate order.'),
    });
  }

  confirmDelete(order: OrderSummary): void {
    this.pendingDelete.set(order);
  }

  executeDelete(): void {
    const target = this.pendingDelete();
    if (!target) return;
    this.api.deleteOrder(target.order_id).subscribe({
      next: () => {
        this.pendingDelete.set(null);
        this.loadDashboard();
      },
      error: (err) => {
        this.pendingDelete.set(null);
        this.actionError.set(err?.error?.error?.message || 'Failed to delete order.');
      },
    });
  }

  onCompareQueryChange(query: string): void {
    this.compareQuery.set(query);
    const trimmed = query.trim();
    if (trimmed.length < 3) {
      this.compareSuggestions.set([]);
      return;
    }
    this.searchingCompare.set(true);
    this.api.searchProducts(trimmed).subscribe({
      next: (items) => {
        this.compareSuggestions.set(items);
        this.searchingCompare.set(false);
      },
      error: () => {
        this.compareSuggestions.set([]);
        this.searchingCompare.set(false);
      },
    });
  }

  selectProductToCompare(prod: ProductSearchItem): void {
    this.compareQuery.set(prod.product_name);
    this.compareSuggestions.set([]);
    this.loadingComparison.set(true);
    this.api.compareProductAcrossStores(prod.product_id).subscribe({
      next: (res) => {
        this.selectedComparison.set(res);
        this.loadingComparison.set(false);
      },
      error: () => {
        this.loadingComparison.set(false);
      },
    });
  }

  clearComparison(): void {
    this.compareQuery.set('');
    this.compareSuggestions.set([]);
    this.selectedComparison.set(null);
  }

  orderFromComparedStore(cmp: ProductStoreComparison, st: StorePriceComparisonItem): void {
    this.api.getStore(st.store_id).subscribe((store) => {
      this.cart.clear();
      this.cart.selectStore(store);
      this.cart.addItem(
        {
          store_inventory_id: 0,
          store_id: st.store_id,
          product_id: cmp.product_id,
          product_name: cmp.product_name,
          product_type: cmp.product_name,
          brand_name: '',
          description: null,
          category_id: 0,
          category_name: cmp.category_name,
          unit_of_measure: cmp.unit_of_measure,
          image_reference: null,
          available_quantity: st.available_quantity,
          unit_price: st.unit_price,
          is_available: st.is_available,
          currency_code: st.currency_code,
        },
        1
      );
      this.router.navigate(['/new-order']);
    });
  }
}
