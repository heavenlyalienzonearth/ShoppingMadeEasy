import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { Order } from '../../core/models/api.models';
import { AuthService } from '../../core/services/auth.service';
import { GroceryApiService } from '../../core/services/grocery-api.service';
import { StoreSoundService } from '../../core/services/store-sound.service';
import { environment } from '../../../environments/environment';

interface WsOrderEvent {
  event: 'new_order' | 'order_updated' | 'order_cancelled';
  data: Order;
}

@Component({
  selector: 'app-store-owner-dashboard',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="page">
      <section class="header-card card">
        <div>
          <span class="role-badge">Store Owner Portal</span>
          <h1>{{ auth.currentUser()?.store_name || 'Your Store' }} — Live Orders</h1>
          <p class="sub">
            New customer orders appear here automatically in real time with a buzz alert.
          </p>
        </div>
        <div class="status-controls">
          <span class="ws-pill" [class.connected]="wsConnected()">
            {{ wsConnected() ? '● Live Connected' : '○ Reconnecting...' }}
          </span>
          <button type="button" class="btn btn-secondary btn-sm" (click)="enableAndTestSound()">
            {{ sound.soundUnlocked() ? '🔊 Buzz Alerts Active (Test)' : '🔇 Click to Enable Buzz Sound' }}
          </button>
        </div>
      </section>

      @if (latestAlert(); as alert) {
        <div class="alert alert-success live-banner" role="status">
          <div>
            <strong>New Order Received!</strong> {{ alert.order_reference }} —
            {{ alert.item_count }} items · {{ alert.currency_code }} {{ alert.grand_total | number:'1.2-2' }}
          </div>
          <button type="button" class="btn btn-secondary btn-sm" (click)="latestAlert.set(null)">Dismiss</button>
        </div>
      }

      @if (errorMsg()) {
        <div class="alert alert-error">{{ errorMsg() }}</div>
      }

      @if (loading()) {
        <div class="card">Loading store orders...</div>
      } @else if (orders().length === 0) {
        <div class="card empty-state">
          <h2>Waiting for incoming orders...</h2>
          <p>When a customer places an order at your store, it will appear here immediately with a buzz sound.</p>
        </div>
      } @else {
        <div class="orders-grid">
          @for (o of orders(); track o.order_id) {
            <article class="card order-card" [class.highlighted]="highlightedOrderIds().has(o.order_id)">
              <div class="order-top">
                <div>
                  <div class="ref-row">
                    <strong>{{ o.order_reference }}</strong>
                    @if (highlightedOrderIds().has(o.order_id)) {
                      <span class="new-tag">NEW</span>
                    }
                    @if (o.fulfillment_type === 'pickup') {
                      <span class="pickup-tag">Self-Pickup</span>
                    }
                    @if (o.travel_mode === 'walk_or_cycle') {
                      <span class="eco-tag">🚲 Walk/Cycle</span>
                    }
                  </div>
                  <div class="time-text">{{ o.created_at_utc | date:'medium' }}</div>
                </div>
                <span class="badge" [class]="'badge-' + o.status">{{ o.status }}</span>
              </div>

              @if (o.fulfillment_type === 'pickup' && o.travel_mode === 'walk_or_cycle') {
                <div class="security-box">
                  @if (o.green_bonus_status === 'pending_verification') {
                    <span class="sec-label">
                      Security Check: Confirm walk/cycle arrival for +{{ o.currency_code }} {{ o.green_bonus_amount | number:'1.2-2' }} bonus
                    </span>
                    <div class="sec-btns">
                      <button type="button" class="btn btn-primary btn-sm" (click)="verifyGreen(o, true)">
                        ✓ Verify Walk/Cycle
                      </button>
                      <button type="button" class="btn btn-danger btn-sm" (click)="verifyGreen(o, false)">
                        ✕ Reject
                      </button>
                    </div>
                  } @else if (o.green_bonus_status === 'verified') {
                    <span class="sec-verified">✓ Walk/Cycle verified (+{{ o.currency_code }} {{ o.green_bonus_amount | number:'1.2-2' }} credited)</span>
                  } @else if (o.green_bonus_status === 'rejected') {
                    <span class="sec-rejected">✕ Walk/Cycle bonus rejected</span>
                  }
                </div>
              }

              <ul class="items-list">
                @for (item of o.items; track item.order_item_id) {
                  <li>
                    <span>{{ item.quantity }}× {{ item.product_name_snapshot }} ({{ item.unit_of_measure_snapshot }})</span>
                    <span>{{ o.currency_code }} {{ item.line_total | number:'1.2-2' }}</span>
                  </li>
                }
              </ul>

              <div class="order-footer">
                <div class="total-text">
                  Total: <strong>{{ o.currency_code }} {{ o.grand_total | number:'1.2-2' }}</strong>
                </div>
                <div class="status-actions">
                  @if (o.status === 'placed') {
                    <button type="button" class="btn btn-primary btn-sm" (click)="setStatus(o, 'preparing')">
                      Start Preparing
                    </button>
                  }
                  @if (o.status === 'preparing') {
                    <button type="button" class="btn btn-primary btn-sm" (click)="setStatus(o, 'ready')">
                      Mark Ready
                    </button>
                  }
                  @if (o.status === 'ready') {
                    <button type="button" class="btn btn-secondary btn-sm" (click)="setStatus(o, 'completed')">
                      Complete
                    </button>
                  }
                </div>
              </div>
            </article>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1.25rem; }
    .header-card {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      flex-wrap: wrap;
      gap: 1rem;
      background: linear-gradient(120deg, #ffffff 0%, #eef7f2 100%);
    }
    .role-badge {
      display: inline-block;
      background: var(--primary-soft);
      color: var(--primary);
      font-weight: 700;
      font-size: 0.76rem;
      padding: 0.15rem 0.6rem;
      border-radius: 999px;
      margin-bottom: 0.4rem;
    }
    h1 { margin: 0 0 0.25rem; font-size: 1.45rem; }
    .sub { margin: 0; color: var(--text-muted); font-size: 0.9rem; }
    .status-controls { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; }
    .ws-pill {
      padding: 0.3rem 0.75rem;
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 700;
      background: var(--warning-soft);
      color: #7c4a00;
    }
    .ws-pill.connected {
      background: var(--primary-soft);
      color: var(--primary);
    }
    .live-banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
      animation: pulseIn 0.35s ease;
    }
    .empty-state { text-align: center; padding: 2.5rem 1rem; color: var(--text-muted); }
    .empty-state h2 { margin: 0 0 0.4rem; color: var(--text); font-size: 1.15rem; }
    .orders-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(330px, 1fr));
      gap: 1rem;
    }
    .order-card { display: flex; flex-direction: column; gap: 0.85rem; }
    .order-card.highlighted {
      border-color: var(--primary);
      box-shadow: 0 0 0 2px rgba(20, 122, 75, 0.2);
    }
    .order-top { display: flex; justify-content: space-between; align-items: flex-start; }
    .ref-row { display: flex; align-items: center; gap: 0.45rem; }
    .new-tag {
      background: var(--accent);
      color: #fff;
      font-size: 0.7rem;
      font-weight: 800;
      padding: 0.1rem 0.45rem;
      border-radius: 999px;
    }
    .time-text { font-size: 0.8rem; color: var(--text-muted); }
    .items-list {
      list-style: none;
      padding: 0.65rem 0;
      margin: 0;
      border-top: 1px solid var(--border);
      border-bottom: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      font-size: 0.88rem;
    }
    .items-list li { display: flex; justify-content: space-between; gap: 0.5rem; }
    .order-footer { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
    .badge-preparing { background: var(--accent-soft); color: #9a4d09; }
    .badge-ready { background: #e3f2fd; color: #0d47a1; }
    .badge-completed { background: var(--surface-alt); color: var(--text-muted); }
    .pickup-tag {
      background: var(--primary-soft);
      color: var(--primary);
      font-size: 0.72rem;
      font-weight: 700;
      padding: 0.1rem 0.45rem;
      border-radius: 999px;
    }
    .eco-tag {
      background: #e3f2fd;
      color: #0d47a1;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 0.1rem 0.45rem;
      border-radius: 999px;
    }
    .security-box {
      background: var(--warning-soft);
      border: 1px solid #ffe0b2;
      border-radius: var(--radius-sm);
      padding: 0.6rem 0.75rem;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
      font-size: 0.82rem;
    }
    .sec-btns { display: flex; gap: 0.45rem; }
    .sec-verified { color: var(--primary); font-weight: 700; }
    .sec-rejected { color: var(--danger); font-weight: 700; }
    @keyframes pulseIn {
      from { transform: translateY(-6px); opacity: 0; }
      to { transform: translateY(0); opacity: 1; }
    }
  `],
})
export class StoreOwnerDashboardComponent implements OnInit, OnDestroy {
  readonly auth = inject(AuthService);
  private readonly api = inject(GroceryApiService);
  readonly sound = inject(StoreSoundService);

  readonly orders = signal<Order[]>([]);
  readonly loading = signal(true);
  readonly errorMsg = signal<string | null>(null);
  readonly wsConnected = signal(false);
  readonly latestAlert = signal<Order | null>(null);
  readonly highlightedOrderIds = signal<Set<number>>(new Set());

  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  ngOnInit(): void {
    void this.sound.unlock();
    this.loadOrders();
    this.connectWebSocket();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }

  enableAndTestSound(): void {
    void this.sound.playBuzz();
  }

  private loadOrders(): void {
    this.loading.set(true);
    this.api.getStoreOwnerOrders().subscribe({
      next: (list) => {
        this.orders.set(list);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.errorMsg.set(err?.error?.error?.message || 'Unable to load store orders.');
      },
    });
  }

  private connectWebSocket(): void {
    const token = this.auth.getAccessToken();
    if (!token || this.destroyed) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}${environment.apiBaseUrl}/ws/store-orders?token=${encodeURIComponent(token)}`;

    const ws = new WebSocket(wsUrl);
    this.socket = ws;

    ws.onopen = () => {
      this.wsConnected.set(true);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as WsOrderEvent;
        this.handleWsEvent(msg);
      } catch {
        // Ignore malformed frames
      }
    };

    ws.onclose = () => {
      this.wsConnected.set(false);
      if (!this.destroyed) {
        this.reconnectTimer = setTimeout(() => this.connectWebSocket(), 3000);
      }
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  private handleWsEvent(msg: WsOrderEvent): void {
    const incoming = msg.data;
    if (msg.event === 'new_order') {
      const existing = this.orders().filter((o) => o.order_id !== incoming.order_id);
      this.orders.set([incoming, ...existing]);
      this.latestAlert.set(incoming);

      const nextHighlight = new Set(this.highlightedOrderIds());
      nextHighlight.add(incoming.order_id);
      this.highlightedOrderIds.set(nextHighlight);

      void this.sound.playBuzz();
    } else if (msg.event === 'order_updated') {
      this.orders.set(
        this.orders().map((o) => (o.order_id === incoming.order_id ? incoming : o))
      );
    }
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

  verifyGreen(order: Order, approved: boolean): void {
    this.api.verifyGreenTravel(order.order_id, approved).subscribe({
      next: (updated) => {
        this.orders.set(
          this.orders().map((o) => (o.order_id === updated.order_id ? updated : o))
        );
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to verify green travel.');
      },
    });
  }
}
