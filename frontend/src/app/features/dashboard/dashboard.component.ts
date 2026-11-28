import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ConfigService } from '../../core/services/config.service';
import { GroceryApiService } from '../../core/services/grocery-api.service';
import { DashboardData, OrderSummary } from '../../core/models/api.models';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog.component';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterLink, ConfirmDialogComponent],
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
          <a routerLink="/new-order" class="btn btn-primary">+ Place a New Order</a>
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
                      <td><span class="badge" [class]="'badge-' + o.status">{{ o.status }}</span></td>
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
  `],
})
export class DashboardComponent implements OnInit, OnDestroy {
  private readonly api = inject(GroceryApiService);
  private readonly router = inject(Router);
  readonly config = inject(ConfigService);

  readonly loading = signal(true);
  readonly errorMsg = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly data = signal<DashboardData | null>(null);
  readonly liveClock = signal('');
  readonly pendingDelete = signal<OrderSummary | null>(null);

  private clockTimer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    this.loadDashboard();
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
}
