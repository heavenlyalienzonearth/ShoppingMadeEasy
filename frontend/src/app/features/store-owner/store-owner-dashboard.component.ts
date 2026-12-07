import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Order, SupplierRecord, WhatsAppOrderRequest } from '../../core/models/api.models';
import { AuthService } from '../../core/services/auth.service';
import { GroceryApiService } from '../../core/services/grocery-api.service';
import { StoreSoundService } from '../../core/services/store-sound.service';
import { environment } from '../../../environments/environment';

interface WsOrderEvent {
  event:
    | 'new_order'
    | 'order_updated'
    | 'order_cancelled'
    | 'order_deleted'
    | 'orders_bulk_deleted'
    | 'whatsapp_request';
  data: Order | WhatsAppOrderRequest;
}

@Component({
  selector: 'app-store-owner-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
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

      @if (overdueSuppliers().length > 0) {
        <section class="alert alert-warning overdue-alert" role="alert">
          <div class="overdue-head">
            <strong>⚠ Overdue Supplier Monthly Rate-Chart Alert ({{ overdueSuppliers().length }})</strong>
          </div>
          <div class="overdue-list">
            @for (sup of overdueSuppliers(); track sup.supplier_id) {
              <div class="overdue-item">
                <div>
                  <strong>{{ sup.supplier_name }}</strong> ({{ sup.email }} · {{ sup.contact_number }})
                  <div class="overdue-reason">{{ sup.overdue_reason }}</div>
                </div>
                <button type="button" class="btn btn-primary btn-sm" (click)="openPromiseModal(sup)">
                  Talked to Supplier / Set Promised Date
                </button>
              </div>
            }
          </div>
        </section>
      }

      @if (resolvingSupplier(); as rs) {
        <section class="card promise-card" role="dialog" aria-label="Update supplier promised email date">
          <h2>Resolve Overdue Rate Chart — {{ rs.supplier_name }}</h2>
          <p class="sub">Enter the promised date when {{ rs.supplier_name }} will email the updated rate chart and your call notes. This overrides the previous due date and clears the alert.</p>
          <div class="promise-grid">
            <div class="form-group">
              <label for="prom-date">Promised Email Date</label>
              <input
                id="prom-date"
                type="date"
                class="form-control"
                [ngModel]="promisedDateInput()"
                (ngModelChange)="promisedDateInput.set($event)"
              />
            </div>
            <div class="form-group">
              <label for="prom-comment">Comment (Call Notes)</label>
              <input
                id="prom-comment"
                type="text"
                class="form-control"
                placeholder="e.g., Spoke with supplier; will send Excel on promised date"
                [ngModel]="promisedCommentInput()"
                (ngModelChange)="promisedCommentInput.set($event)"
              />
            </div>
          </div>
          <div class="promise-actions">
            <button type="button" class="btn btn-secondary btn-sm" (click)="resolvingSupplier.set(null)">Cancel</button>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              [disabled]="!promisedDateInput() || !promisedCommentInput().trim()"
              (click)="submitPromiseDate()"
            >
              Save &amp; Clear Notification
            </button>
          </div>
        </section>
      }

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

      <div class="view-tabs" role="tablist" aria-label="Store owner order views">
        <button
          type="button"
          role="tab"
          class="view-tab"
          [class.active]="activeView() === 'all'"
          (click)="activeView.set('all')"
        >
          All Live Orders ({{ orders().length }})
        </button>
        <button
          type="button"
          role="tab"
          class="view-tab"
          [class.active]="activeView() === 'dispatch'"
          (click)="activeView.set('dispatch')"
        >
          Scheduled Dispatch Queue ({{ scheduledCount() }})
          @if (next3HoursOrders().length > 0) {
            <span class="urgent-count">{{ next3HoursOrders().length }} urgent</span>
          }
        </button>
        <button
          type="button"
          role="tab"
          class="view-tab"
          [class.active]="activeView() === 'whatsapp'"
          (click)="activeView.set('whatsapp')"
        >
          💬 WhatsApp Requests ({{ whatsappRequests().length }})
        </button>
        <button
          type="button"
          class="btn btn-secondary btn-sm print-all-btn"
          [disabled]="acceptedOrdersCount() === 0"
          (click)="printAcceptedOrders()"
          title="Print rack pick list for all accepted orders"
        >
          🖨 Print Accepted Orders ({{ acceptedOrdersCount() }})
        </button>
        @if (auth.isStoreOwnerOrCoOwner()) {
          <button
            type="button"
            class="btn btn-primary btn-sm"
            (click)="downloadClosingPnlExcel()"
            title="Download today's complete color-coded Profit & Loss Excel before closing"
          >
            🌙 Download Closing P&amp;L (.xlsx)
          </button>
        }
      </div>

      @if (activeView() === 'whatsapp') {
        <section class="card wa-section">
          <div class="sec-header">
            <div>
              <h2>💬 WhatsApp Order Requests (All Incoming Messages)</h2>
              <p class="sub">
                Every incoming WhatsApp order is logged here irrespective of product availability or stock,
                including sender mobile, address, received time, parsed items, and cancellation details.
              </p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" (click)="showWaSimulator.set(!showWaSimulator())">
              {{ showWaSimulator() ? 'Hide Test Simulator' : '+ Simulate WhatsApp Order' }}
            </button>
          </div>

          @if (showWaSimulator()) {
            <div class="wa-sim-box">
              <div class="wa-sim-grid">
                <input
                  type="text"
                  class="form-control"
                  placeholder="Sender Mobile (e.g. +919876543210)"
                  [ngModel]="waSimPhone()"
                  (ngModelChange)="waSimPhone.set($event)"
                />
                <input
                  type="text"
                  class="form-control"
                  placeholder="Sender Name (e.g. Priya)"
                  [ngModel]="waSimName()"
                  (ngModelChange)="waSimName.set($event)"
                />
                <input
                  type="text"
                  class="form-control"
                  placeholder="Delivery Address"
                  [ngModel]="waSimAddress()"
                  (ngModelChange)="waSimAddress.set($event)"
                />
              </div>
              <textarea
                rows="4"
                class="form-control"
                placeholder="Paste WhatsApp message text..."
                [ngModel]="waSimText()"
                (ngModelChange)="waSimText.set($event)"
              ></textarea>
              <div class="wa-sim-actions">
                <button type="button" class="btn btn-primary btn-sm" [disabled]="waSubmitting()" (click)="submitSimulatedWa()">
                  {{ waSubmitting() ? 'Sending...' : 'Send Test WhatsApp Request' }}
                </button>
              </div>
            </div>
          }

          @if (whatsappRequests().length === 0) {
            <p class="empty-sec">No WhatsApp order requests received yet.</p>
          } @else {
            <div class="wa-table-wrap">
              <table class="wa-table">
                <thead>
                  <tr>
                    <th>Request &amp; Time</th>
                    <th>Sender &amp; Address</th>
                    <th>Raw Message &amp; Parsed Items</th>
                    <th>Status / Cancellation</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  @for (req of whatsappRequests(); track req.whatsapp_request_id) {
                    <tr>
                      <td>
                        <div><strong>{{ req.request_reference }}</strong></div>
                        <div class="wa-meta">{{ req.received_at_utc | date:'medium' }}</div>
                        @if (req.order_id) {
                          <div class="wa-meta">Order ID: #{{ req.order_id }}</div>
                        }
                      </td>
                      <td>
                        <div><strong>{{ req.sender_name || 'WhatsApp Customer' }}</strong></div>
                        <div class="wa-meta">📱 {{ req.sender_phone }}</div>
                        <div class="wa-meta">📍 {{ req.sender_address || 'Address not provided' }}</div>
                      </td>
                      <td>
                        <pre class="wa-raw">{{ req.raw_message_text }}</pre>
                        <ul class="wa-parsed-list">
                          @for (it of req.parsed_items; track $index) {
                            <li>
                              <span>{{ it.quantity }}× {{ it.matched_brand ? it.matched_brand + ' — ' : '' }}{{ it.matched_product_name || it.item_name }} ({{ it.matched_unit || it.unit || 'unit' }})</span>
                              @if (it.match_status === 'available') {
                                <span class="wa-pill wa-ok">In Stock ({{ it.available_quantity }})</span>
                              } @else if (it.match_status === 'out_of_stock') {
                                <span class="wa-pill wa-warn">Out of Stock</span>
                              } @else {
                                <span class="wa-pill wa-miss">Not in Catalog</span>
                              }
                            </li>
                          }
                        </ul>
                      </td>
                      <td>
                        <span class="badge" [class]="'badge-' + req.status">{{ req.status }}</span>
                        @if (req.accepted_at_utc) {
                          <div class="wa-meta">Accepted: {{ req.accepted_at_utc | date:'short' }}</div>
                        }
                        @if (req.status === 'cancelled') {
                          <div class="wa-cancel-info">
                            <div><strong>Cancelled By:</strong> {{ req.cancelled_by || 'store_owner' }}</div>
                            <div><strong>Reason:</strong> {{ req.cancellation_reason }}</div>
                            @if (req.cancelled_at_utc) {
                              <div>{{ req.cancelled_at_utc | date:'short' }}</div>
                            }
                          </div>
                        }
                      </td>
                      <td class="wa-actions">
                        @if (req.status === 'received') {
                          <button type="button" class="btn btn-primary btn-sm" (click)="acceptWaRequest(req)">
                            Accept &amp; Create Order
                          </button>
                          <button type="button" class="btn btn-danger btn-sm" (click)="openCancelWaModal(req)">
                            Cancel Request
                          </button>
                        } @else if (req.status === 'accepted') {
                          <span class="wa-pill wa-ok">Converted to Order</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>

        @if (cancellingWaRequest(); as cancelTarget) {
          <div class="modal-backdrop" (click)="cancellingWaRequest.set(null)">
            <div class="modal-card" (click)="$event.stopPropagation()">
              <h3>Cancel WhatsApp Request {{ cancelTarget.request_reference }}</h3>
              <p class="sub">Sender ({{ cancelTarget.sender_phone }}) will be notified of the reason.</p>
              <textarea
                rows="3"
                class="form-control"
                placeholder="Reason for cancellation (e.g. Requested items currently out of stock)..."
                [ngModel]="waCancelReason()"
                (ngModelChange)="waCancelReason.set($event)"
              ></textarea>
              <div class="modal-actions" style="margin-top: 0.75rem; display: flex; gap: 0.5rem; justify-content: flex-end;">
                <button type="button" class="btn btn-secondary btn-sm" (click)="cancellingWaRequest.set(null)">Close</button>
                <button type="button" class="btn btn-danger btn-sm" (click)="confirmCancelWa()">Confirm Cancel</button>
              </div>
            </div>
          </div>
        }
      }

      @if (loading()) {
        <div class="card">Loading store orders...</div>
      } @else if (activeView() === 'whatsapp') {
        <!-- Rendered in WhatsApp Requests panel above -->
      } @else if (activeView() === 'dispatch') {
        <div class="dispatch-sections">
          @for (sec of dispatchSections(); track sec.key) {
            <section class="card dispatch-section" [class]="'section-' + sec.key">
              <div class="sec-header">
                <div>
                  <h2>{{ sec.title }}</h2>
                  <p class="sec-sub">{{ sec.subtitle }}</p>
                </div>
                <span class="sec-badge">{{ sec.orders.length }} orders</span>
              </div>

              @if (sec.orders.length === 0) {
                <p class="empty-sec">No orders in this dispatch window.</p>
              } @else {
                <div class="orders-grid">
                  @for (o of sec.orders; track o.order_id) {
                    <article class="card order-card" [class.highlighted]="highlightedOrderIds().has(o.order_id)">
                      <div class="order-top">
                        <div>
                          <div class="ref-row">
                            <strong>{{ o.order_reference }}</strong>
                            <span class="countdown-tag">{{ formatCountdown(o.scheduled_delivery_at_utc!) }}</span>
                          </div>
                          <div class="time-text">
                            Scheduled: <strong>{{ o.scheduled_delivery_at_utc | date:'medium' }}</strong>
                          </div>
                        </div>
                        <span class="badge" [class]="'badge-' + o.status">{{ o.status }}</span>
                      </div>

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
                              Accept &amp; Prepare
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
                          @if (o.status === 'preparing' || o.status === 'ready') {
                            <button type="button" class="btn btn-secondary btn-sm" (click)="printOrderPickList(o)">
                              🖨 Print
                            </button>
                          }
                          @if (auth.isStoreOwnerOrCoOwner()) {
                            <button
                              type="button"
                              class="btn btn-danger btn-sm"
                              [disabled]="deletingOrders()"
                              (click)="deleteSingleOrder(o)"
                              title="Delete order regardless of status"
                            >
                              🗑 Delete
                            </button>
                          }
                        </div>
                      </div>
                    </article>
                  }
                </div>
              }
            </section>
          }
        </div>
      } @else if (orders().length === 0) {
        <div class="card empty-state">
          <h2>Waiting for incoming orders...</h2>
          <p>When a customer places an order at your store, it will appear here immediately with a buzz sound.</p>
        </div>
      } @else {
        @if (auth.isStoreOwnerOrCoOwner()) {
          <div class="bulk-bar card">
            <label class="bulk-select-all">
              <input
                type="checkbox"
                [checked]="allOrdersSelected()"
                (change)="toggleSelectAllOrders()"
              />
              <span>Select All ({{ orders().length }})</span>
            </label>
            <div class="bulk-actions">
              @if (selectedOrderIds().size > 0) {
                <button type="button" class="btn btn-secondary btn-sm" (click)="clearOrderSelection()">
                  Clear ({{ selectedOrderIds().size }})
                </button>
              }
              <button
                type="button"
                class="btn btn-danger btn-sm"
                [disabled]="selectedOrderIds().size === 0 || deletingOrders()"
                (click)="deleteSelectedOrders()"
              >
                🗑 Delete Selected ({{ selectedOrderIds().size }})
              </button>
            </div>
          </div>
        }
        <div class="orders-grid">
          @for (o of orders(); track o.order_id) {
            <article
              class="card order-card"
              [class.highlighted]="highlightedOrderIds().has(o.order_id)"
              [class.selected]="selectedOrderIds().has(o.order_id)"
            >
              <div class="order-top">
                <div class="order-top-left">
                  @if (auth.isStoreOwnerOrCoOwner()) {
                    <input
                      type="checkbox"
                      class="order-select-check"
                      [checked]="selectedOrderIds().has(o.order_id)"
                      (change)="toggleOrderSelection(o.order_id)"
                      [attr.aria-label]="'Select order ' + o.order_reference"
                    />
                  }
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
                      Accept &amp; Prepare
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
                  @if (o.status === 'preparing' || o.status === 'ready') {
                    <button type="button" class="btn btn-secondary btn-sm" (click)="printOrderPickList(o)">
                      🖨 Print
                    </button>
                  }
                  @if (auth.isStoreOwnerOrCoOwner()) {
                    <button
                      type="button"
                      class="btn btn-danger btn-sm"
                      [disabled]="deletingOrders()"
                      (click)="deleteSingleOrder(o)"
                      title="Delete order regardless of status"
                    >
                      🗑 Delete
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
    .bulk-bar { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.65rem 1rem; flex-wrap: wrap; }
    .bulk-select-all { display: inline-flex; align-items: center; gap: 0.5rem; font-weight: 600; font-size: 0.9rem; cursor: pointer; }
    .bulk-actions { display: flex; align-items: center; gap: 0.5rem; }
    .order-top-left { display: flex; align-items: flex-start; gap: 0.55rem; }
    .order-select-check { margin-top: 0.25rem; width: 16px; height: 16px; cursor: pointer; }
    .order-card.selected { border-color: #ef4444; box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.2); }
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
    .view-tabs { display: flex; gap: 0.65rem; flex-wrap: wrap; align-items: center; }
    .print-all-btn { margin-left: auto; }
    .view-tab {
      border: 1px solid var(--border);
      background: var(--surface);
      padding: 0.55rem 1rem;
      border-radius: var(--radius-sm);
      font-weight: 700;
      font-size: 0.9rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
    }
    .view-tab.active {
      background: var(--primary);
      color: #fff;
      border-color: var(--primary);
    }
    .urgent-count {
      background: var(--danger);
      color: #fff;
      padding: 0.1rem 0.45rem;
      border-radius: 999px;
      font-size: 0.74rem;
    }
    .dispatch-sections { display: flex; flex-direction: column; gap: 1.25rem; }
    .dispatch-section { border-left: 5px solid var(--border); }
    .section-next3h { border-left-color: var(--danger); }
    .section-day1 { border-left-color: var(--accent); }
    .section-day2 { border-left-color: #1976d2; }
    .section-future { border-left-color: var(--primary); }
    .sec-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1rem;
      margin-bottom: 0.85rem;
    }
    .sec-header h2 { margin: 0 0 0.2rem; font-size: 1.12rem; }
    .sec-sub { margin: 0; font-size: 0.84rem; color: var(--text-muted); }
    .sec-badge {
      background: var(--surface-alt);
      border: 1px solid var(--border);
      padding: 0.2rem 0.65rem;
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 700;
    }
    .empty-sec { margin: 0; color: var(--text-muted); font-size: 0.88rem; }
    .countdown-tag {
      background: var(--warning-soft);
      color: #7c4a00;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 0.1rem 0.45rem;
      border-radius: 999px;
    }
    .overdue-alert { margin: 0; display: flex; flex-direction: column; gap: 0.65rem; }
    .overdue-list { display: flex; flex-direction: column; gap: 0.55rem; }
    .overdue-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 1rem;
      flex-wrap: wrap;
      padding-top: 0.45rem;
      border-top: 1px dashed #e6c48a;
    }
    .overdue-reason { font-size: 0.82rem; color: #7c4a00; }
    .promise-card { border-color: var(--primary); }
    .promise-card h2 { margin: 0 0 0.35rem; font-size: 1.1rem; }
    .promise-grid { display: grid; grid-template-columns: 220px 1fr; gap: 1rem; margin-top: 0.75rem; }
    .promise-actions { display: flex; justify-content: flex-end; gap: 0.5rem; }
    .wa-section .sub { margin: 0.25rem 0 0; color: var(--text-muted); font-size: 0.88rem; }
    .wa-sim-box {
      background: #f8fafc;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 0.85rem;
      margin: 0.85rem 0 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }
    .wa-sim-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 0.5rem; }
    .wa-sim-actions { display: flex; justify-content: flex-end; }
    .wa-table-wrap { overflow-x: auto; margin-top: 0.75rem; }
    .wa-table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
    .wa-table th, .wa-table td { border-bottom: 1px solid var(--border); padding: 0.65rem 0.6rem; text-align: left; vertical-align: top; }
    .wa-table th { background: #f1f5f9; font-size: 0.78rem; text-transform: uppercase; color: var(--text-muted); }
    .wa-meta { font-size: 0.78rem; color: var(--text-muted); margin-top: 0.15rem; }
    .wa-raw {
      margin: 0 0 0.4rem;
      padding: 0.4rem 0.55rem;
      background: #f1f5f9;
      border-radius: 6px;
      font-family: inherit;
      font-size: 0.8rem;
      white-space: pre-wrap;
    }
    .wa-parsed-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.25rem; }
    .wa-parsed-list li { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; font-size: 0.8rem; }
    .wa-pill { padding: 0.12rem 0.45rem; border-radius: 999px; font-size: 0.72rem; font-weight: 700; white-space: nowrap; }
    .wa-ok { background: var(--primary-soft); color: var(--primary); }
    .wa-warn { background: var(--warning-soft); color: #7c4a00; }
    .wa-miss { background: #fee2e2; color: #991b1b; }
    .wa-cancel-info { margin-top: 0.35rem; font-size: 0.78rem; color: #991b1b; }
    .wa-actions { display: flex; flex-direction: column; gap: 0.35rem; }
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 1000;
    }
    .modal-card {
      background: #fff;
      border-radius: 12px;
      max-width: 460px;
      width: 100%;
      padding: 1.25rem 1.4rem;
      box-shadow: 0 20px 45px rgba(15, 23, 42, 0.25);
    }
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
  readonly selectedOrderIds = signal<Set<number>>(new Set());
  readonly deletingOrders = signal(false);
  readonly allOrdersSelected = computed(
    () => this.orders().length > 0 && this.selectedOrderIds().size === this.orders().length
  );
  readonly activeView = signal<'all' | 'dispatch' | 'whatsapp'>('all');
  readonly whatsappRequests = signal<WhatsAppOrderRequest[]>([]);
  readonly showWaSimulator = signal(false);
  readonly waSimPhone = signal('+919876543210');
  readonly waSimName = signal('Ravi Kumar');
  readonly waSimAddress = signal('12th Main, Indiranagar, Bengaluru');
  readonly waSimText = signal('Send me Onion 2kg\nTomato 5 kg\nchilly powder -4 kg\nchecken -2 kg');
  readonly waSubmitting = signal(false);
  readonly cancellingWaRequest = signal<WhatsAppOrderRequest | null>(null);
  readonly waCancelReason = signal('');
  readonly nowMs = signal(Date.now());
  readonly suppliers = signal<SupplierRecord[]>([]);
  readonly resolvingSupplier = signal<SupplierRecord | null>(null);
  readonly promisedDateInput = signal('');
  readonly promisedCommentInput = signal('');

  readonly overdueSuppliers = computed(() => this.suppliers().filter((s) => s.is_overdue));

  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private destroyed = false;

  readonly scheduledDeliveryOrders = computed(() =>
    this.orders()
      .filter(
        (o) =>
          o.fulfillment_type === 'delivery' &&
          !!o.scheduled_delivery_at_utc &&
          o.status !== 'completed' &&
          o.status !== 'cancelled'
      )
      .sort(
        (a, b) =>
          new Date(a.scheduled_delivery_at_utc!).getTime() -
          new Date(b.scheduled_delivery_at_utc!).getTime()
      )
  );

  readonly scheduledCount = computed(() => this.scheduledDeliveryOrders().length);

  readonly next3HoursOrders = computed(() => {
    const now = this.nowMs();
    const h3 = 3 * 3600 * 1000;
    return this.scheduledDeliveryOrders().filter((o) => {
      const diff = new Date(o.scheduled_delivery_at_utc!).getTime() - now;
      return diff <= h3;
    });
  });

  readonly dispatchSections = computed(() => {
    const now = this.nowMs();
    const h3 = 3 * 3600 * 1000;
    const h24 = 24 * 3600 * 1000;
    const h48 = 48 * 3600 * 1000;

    const list = this.scheduledDeliveryOrders();
    return [
      {
        key: 'next3h',
        title: '🚨 Next 3 Hours Dispatch',
        subtitle: 'Orders due within 3 hours — locked for customer edits, prioritize packing & dispatch.',
        orders: list.filter((o) => new Date(o.scheduled_delivery_at_utc!).getTime() - now <= h3),
      },
      {
        key: 'day1',
        title: '📦 1 Day Later (3 – 24 Hours)',
        subtitle: 'Scheduled for delivery within the next 24 hours.',
        orders: list.filter((o) => {
          const d = new Date(o.scheduled_delivery_at_utc!).getTime() - now;
          return d > h3 && d <= h24;
        }),
      },
      {
        key: 'day2',
        title: '📅 2 Days Later (24 – 48 Hours)',
        subtitle: 'Scheduled for delivery between 1 and 2 days from now.',
        orders: list.filter((o) => {
          const d = new Date(o.scheduled_delivery_at_utc!).getTime() - now;
          return d > h24 && d <= h48;
        }),
      },
      {
        key: 'future',
        title: '🗓️ Future Delivery (> 2 Days)',
        subtitle: 'Orders scheduled more than 2 days ahead; automatically move closer as time progresses.',
        orders: list.filter((o) => new Date(o.scheduled_delivery_at_utc!).getTime() - now > h48),
      },
    ];
  });

  ngOnInit(): void {
    void this.sound.unlock();
    this.loadOrders();
    this.loadSuppliers();
    this.loadWhatsAppRequests();
    this.connectWebSocket();
    // Refresh time-bucket placement every 30s so orders move automatically as delivery approaches
    this.tickTimer = setInterval(() => this.nowMs.set(Date.now()), 30000);
  }

  loadSuppliers(): void {
    this.api.getStoreSuppliers().subscribe({
      next: (list) => this.suppliers.set(list),
    });
  }

  loadWhatsAppRequests(): void {
    this.api.getWhatsAppRequests().subscribe({
      next: (list) => this.whatsappRequests.set(list),
    });
  }

  submitSimulatedWa(): void {
    const raw = this.waSimText().trim();
    const phone = this.waSimPhone().trim();
    if (!raw || !phone) return;
    this.waSubmitting.set(true);
    this.errorMsg.set(null);
    this.api
      .simulateWhatsAppRequest({
        sender_phone: phone,
        sender_name: this.waSimName().trim() || undefined,
        sender_address: this.waSimAddress().trim() || undefined,
        raw_text: raw,
      })
      .subscribe({
        next: (created) => {
          this.waSubmitting.set(false);
          this.showWaSimulator.set(false);
          const rest = this.whatsappRequests().filter(
            (r) => r.whatsapp_request_id !== created.whatsapp_request_id
          );
          this.whatsappRequests.set([created, ...rest]);
        },
        error: (err) => {
          this.waSubmitting.set(false);
          this.errorMsg.set(err?.error?.error?.message || 'Unable to log WhatsApp request.');
        },
      });
  }

  acceptWaRequest(req: WhatsAppOrderRequest): void {
    this.errorMsg.set(null);
    this.api.acceptWhatsAppRequest(req.whatsapp_request_id).subscribe({
      next: (res) => {
        this.whatsappRequests.set(
          this.whatsappRequests().map((r) =>
            r.whatsapp_request_id === req.whatsapp_request_id ? res.whatsapp_request : r
          )
        );
        this.loadOrders();
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to accept WhatsApp request.');
      },
    });
  }

  openCancelWaModal(req: WhatsAppOrderRequest): void {
    this.waCancelReason.set('');
    this.cancellingWaRequest.set(req);
  }

  confirmCancelWa(): void {
    const target = this.cancellingWaRequest();
    const reason = this.waCancelReason().trim();
    if (!target || !reason) {
      this.errorMsg.set('Please enter a cancellation reason.');
      return;
    }
    this.api.cancelWhatsAppRequest(target.whatsapp_request_id, reason).subscribe({
      next: (updated) => {
        this.whatsappRequests.set(
          this.whatsappRequests().map((r) =>
            r.whatsapp_request_id === updated.whatsapp_request_id ? updated : r
          )
        );
        this.cancellingWaRequest.set(null);
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to cancel WhatsApp request.');
      },
    });
  }

  openPromiseModal(sup: SupplierRecord): void {
    this.resolvingSupplier.set(sup);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 2);
    this.promisedDateInput.set(tomorrow.toISOString().slice(0, 10));
    this.promisedCommentInput.set('');
  }

  submitPromiseDate(): void {
    const sup = this.resolvingSupplier();
    if (!sup || !this.promisedDateInput() || !this.promisedCommentInput().trim()) return;
    const isoUtc = new Date(`${this.promisedDateInput()}T18:00:00Z`).toISOString();
    this.api.setSupplierPromiseDate(sup.supplier_id, isoUtc, this.promisedCommentInput()).subscribe({
      next: () => {
        this.resolvingSupplier.set(null);
        this.loadSuppliers();
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to update promised date.');
      },
    });
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }

  formatCountdown(isoUtc: string): string {
    const diffMs = new Date(isoUtc).getTime() - this.nowMs();
    if (diffMs <= 0) return 'Due now';
    const totalMins = Math.floor(diffMs / 60000);
    const days = Math.floor(totalMins / (60 * 24));
    const hours = Math.floor((totalMins % (60 * 24)) / 60);
    const mins = totalMins % 60;
    if (days > 0) return `In ${days}d ${hours}h`;
    if (hours > 0) return `In ${hours}h ${mins}m`;
    return `In ${mins}m`;
  }

  enableAndTestSound(): void {
    void this.sound.playBuzz();
  }

  acceptedOrdersCount(): number {
    return this.orders().filter((o) => o.status === 'preparing').length;
  }

  printOrderPickList(order: Order): void {
    this.openPickListPrintWindow([order]);
  }

  printAcceptedOrders(): void {
    const accepted = this.orders().filter((o) => o.status === 'preparing');
    if (accepted.length === 0) return;
    this.openPickListPrintWindow(accepted);
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private openPickListPrintWindow(orderList: Order[]): void {
    const storeName = this.escapeHtml(this.auth.currentUser()?.store_name || 'GreenBasket Store');
    const printedAt = new Date().toLocaleString();

    const orderBlocks = orderList
      .map((o) => {
        const ref = this.escapeHtml(o.order_reference);
        const fulfillment = o.fulfillment_type === 'pickup' ? 'Self-Pickup' : 'Delivery';
        const scheduled = o.scheduled_delivery_at_utc
          ? ` | Scheduled: ${this.escapeHtml(new Date(o.scheduled_delivery_at_utc).toLocaleString())}`
          : '';
        const rows = o.items
          .map(
            (it, idx) => `
              <tr>
                <td class="chk">&#9744;</td>
                <td>${idx + 1}</td>
                <td class="qty"><strong>${it.quantity}</strong></td>
                <td><strong>${this.escapeHtml(it.product_name_snapshot)}</strong></td>
                <td>${this.escapeHtml(it.unit_of_measure_snapshot)}</td>
                <td class="basket"></td>
              </tr>`
          )
          .join('');
        return `
          <section class="order-sheet">
            <div class="sheet-head">
              <div>
                <h2>Order: ${ref}</h2>
                <div class="meta">Status: ${this.escapeHtml(o.status.toUpperCase())} | ${fulfillment}${scheduled}</div>
              </div>
              <div class="meta">Items: <strong>${o.items.reduce((s, i) => s + i.quantity, 0)}</strong></div>
            </div>
            <table>
              <thead>
                <tr>
                  <th style="width:36px;">Pick</th>
                  <th style="width:32px;">#</th>
                  <th style="width:52px;">Qty</th>
                  <th>Product &amp; Brand</th>
                  <th style="width:100px;">Weight / Unit</th>
                  <th style="width:110px;">Basket Check</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>
          </section>`;
      })
      .join('');

    const win = window.open('', '_blank', 'width=820,height=860');
    if (!win) {
      this.errorMsg.set('Pop-up blocked. Please allow pop-ups to print the worker pick list.');
      return;
    }

    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Worker Pick List — ${storeName}</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 24px; color: #111827; }
    header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #166534; padding-bottom: 8px; margin-bottom: 18px; }
    header h1 { margin: 0; font-size: 20px; color: #166534; }
    .meta { font-size: 12px; color: #4b5563; }
    .order-sheet { border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px; margin-bottom: 18px; page-break-inside: avoid; }
    .sheet-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
    .sheet-head h2 { margin: 0 0 2px; font-size: 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 8px; text-align: left; }
    th { background: #f1f5f9; font-size: 12px; }
    .chk { text-align: center; font-size: 16px; }
    .qty { text-align: center; font-size: 15px; }
    @media print { body { margin: 12px; } }
  </style>
</head>
<body>
  <header>
    <h1>${storeName} — Worker Rack Pick List</h1>
    <div class="meta">Printed: ${this.escapeHtml(printedAt)}</div>
  </header>
  ${orderBlocks}
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
    win.document.close();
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
    if (msg.event === 'whatsapp_request') {
      const req = msg.data as WhatsAppOrderRequest;
      const existing = this.whatsappRequests().filter(
        (r) => r.whatsapp_request_id !== req.whatsapp_request_id
      );
      this.whatsappRequests.set([req, ...existing]);
      void this.sound.playBuzz();
      return;
    }
    const incoming = msg.data as Order;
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
    } else if (msg.event === 'order_deleted') {
      const deletedId = (msg.data as unknown as { order_id: number }).order_id;
      this.removeOrdersFromState([deletedId]);
    } else if (msg.event === 'orders_bulk_deleted') {
      const deletedIds = (msg.data as unknown as { order_ids: number[] }).order_ids || [];
      this.removeOrdersFromState(deletedIds);
    }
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

  toggleSelectAllOrders(): void {
    if (this.allOrdersSelected()) {
      this.selectedOrderIds.set(new Set());
    } else {
      this.selectedOrderIds.set(new Set(this.orders().map((o) => o.order_id)));
    }
  }

  clearOrderSelection(): void {
    this.selectedOrderIds.set(new Set());
  }

  deleteSingleOrder(order: Order): void {
    if (!window.confirm(`Delete order ${order.order_reference} (status: ${order.status})?`)) {
      return;
    }
    this.deletingOrders.set(true);
    this.errorMsg.set(null);
    this.api.deleteStoreOrder(order.order_id).subscribe({
      next: () => {
        this.removeOrdersFromState([order.order_id]);
        this.deletingOrders.set(false);
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to delete order.');
        this.deletingOrders.set(false);
      },
    });
  }

  deleteSelectedOrders(): void {
    const ids = Array.from(this.selectedOrderIds());
    if (ids.length === 0) return;
    if (!window.confirm(`Delete ${ids.length} selected order(s) regardless of their delivery status?`)) {
      return;
    }
    this.deletingOrders.set(true);
    this.errorMsg.set(null);
    this.api.bulkDeleteStoreOrders(ids).subscribe({
      next: (res) => {
        this.removeOrdersFromState(res.deleted_order_ids);
        this.deletingOrders.set(false);
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to delete selected orders.');
        this.deletingOrders.set(false);
      },
    });
  }

  private removeOrdersFromState(orderIds: number[]): void {
    if (orderIds.length === 0) return;
    const idSet = new Set(orderIds);
    this.orders.set(this.orders().filter((o) => !idSet.has(o.order_id)));
    const nextSel = new Set(this.selectedOrderIds());
    for (const id of orderIds) {
      nextSel.delete(id);
    }
    this.selectedOrderIds.set(nextSel);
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

  downloadClosingPnlExcel(): void {
    this.api.downloadDailyClosingPnlExcel().subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `daily_closing_pnl_${new Date().toISOString().slice(0, 10)}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to download Daily Closing P&L Excel.');
      },
    });
  }
}
