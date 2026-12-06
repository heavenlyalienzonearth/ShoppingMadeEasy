import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Order, OrderItemInput } from '../../core/models/api.models';
import { ConfigService } from '../../core/services/config.service';
import { GroceryApiService } from '../../core/services/grocery-api.service';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog.component';
import { PickupReminderModalComponent } from '../../shared/components/pickup-reminder-modal.component';

@Component({
  selector: 'app-order-detail',
  standalone: true,
  imports: [CommonModule, RouterLink, ConfirmDialogComponent, PickupReminderModalComponent],
  template: `
    <div class="page">
      <div class="head">
        <a routerLink="/orders" class="btn btn-secondary btn-sm">← Back to Orders</a>
      </div>

      @if (errorMsg()) {
        <div class="alert alert-error">{{ errorMsg() }}</div>
      }
      @if (successMsg()) {
        <div class="alert alert-success">{{ successMsg() }}</div>
      }

      @if (loading()) {
        <div class="card">Loading order details...</div>
      } @else {
        @if (order(); as o) {
        <div class="alert alert-success eco-banner">
          <strong>ZERO CARBON IS NOT JUST A GOAL. IT'S OUR COMMITMENT.</strong>
          <span> — Choose fresh. Choose healthy. Choose responsibly. Let's make every grocery order count towards a cleaner, healthier world.</span>
        </div>
        <div class="card">
          <div class="order-header">
            <div>
              <h1>{{ o.order_reference }}</h1>
              <p class="meta">
                Store: <strong>{{ o.store_name }}</strong>
                @if (o.store_gstin) { · GSTIN: <strong>{{ o.store_gstin }}</strong> }
                · Placed: {{ o.created_at_utc | date:'medium' }}
                @if (o.scheduled_delivery_at_utc) {
                  · Scheduled Delivery: <strong>{{ o.scheduled_delivery_at_utc | date:'medium' }}</strong>
                }
              </p>
            </div>
            <span class="badge" [class]="'badge-' + o.status">{{ o.status }}</span>
          </div>

          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>HSN</th>
                  <th>Unit</th>
                  <th>Unit Price</th>
                  <th>Quantity</th>
                  <th>Line Total</th>
                </tr>
              </thead>
              <tbody>
                @for (item of editableItems(); track item.product_id) {
                  <tr>
                    <td>{{ item.product_name }}</td>
                    <td>{{ item.hsn }}</td>
                    <td>{{ item.unit }}</td>
                    <td>{{ o.currency_code }} {{ item.unit_price | number:'1.2-2' }}</td>
                    <td>
                      @if (canEdit()) {
                        <div class="qty-controls">
                          <button type="button" class="btn btn-secondary btn-sm" (click)="changeQty(item.product_id, item.quantity - 1)">-</button>
                          <span>{{ item.quantity }}</span>
                          <button type="button" class="btn btn-secondary btn-sm" (click)="changeQty(item.product_id, item.quantity + 1)">+</button>
                        </div>
                      } @else {
                        {{ item.quantity }}
                      }
                    </td>
                    <td>{{ o.currency_code }} {{ (item.unit_price * item.quantity) | number:'1.2-2' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <div class="summary-footer">
            <div class="totals-box">
              <div><span>Subtotal</span><strong>{{ o.currency_code }} {{ o.subtotal | number:'1.2-2' }}</strong></div>
              <div><span>CGST (2.5%)</span><strong>{{ o.currency_code }} {{ (o.cgst_total ?? o.tax_total / 2) | number:'1.2-2' }}</strong></div>
              <div><span>SGST (2.5%)</span><strong>{{ o.currency_code }} {{ (o.sgst_total ?? o.tax_total / 2) | number:'1.2-2' }}</strong></div>
              <div><span>Total GST</span><strong>{{ o.currency_code }} {{ o.tax_total | number:'1.2-2' }}</strong></div>
              <div class="grand"><span>Grand Total</span><strong>{{ o.currency_code }} {{ o.grand_total | number:'1.2-2' }}</strong></div>
            </div>

            <div class="action-bar">
              <button type="button" class="btn btn-secondary" (click)="downloadTaxInvoice(o)">
                📄 Download GST Tax Invoice (PDF)
              </button>
              @if (canEdit()) {
                <button type="button" class="btn btn-primary" [disabled]="saving()" (click)="saveChanges(o.status)">
                  {{ saving() ? 'Saving...' : 'Save Changes' }}
                </button>
                @if (o.status === 'draft') {
                  <button type="button" class="btn btn-primary" [disabled]="saving()" (click)="saveChanges('placed')">
                    Submit Draft Order
                  </button>
                }
              } @else if (o.fulfillment_type === 'delivery' && o.scheduled_delivery_at_utc && (o.status === 'placed' || o.status === 'draft')) {
                <button type="button" class="btn btn-secondary" (click)="showLockedModal.set(true)">
                  Modify Order
                </button>
              }
              <button type="button" class="btn btn-secondary" (click)="duplicate()">Duplicate Order</button>
              @if (config.config()?.order_allow_delete ?? true) {
                <button type="button" class="btn btn-danger" (click)="showDeleteConfirm.set(true)">Delete / Cancel</button>
              }
            </div>
          </div>
        </div>
        }
      }

      <app-confirm-dialog
        [open]="showDeleteConfirm()"
        title="Delete / Cancel Order"
        [message]="'Are you sure you want to remove order ' + (order()?.order_reference ?? '') + '?'"
        confirmLabel="Yes, Remove Order"
        (confirmed)="deleteOrder()"
        (cancelled)="showDeleteConfirm.set(false)"
      />

      <app-pickup-reminder-modal
        [open]="showLockedModal()"
        [orderRef]="order()?.order_reference ?? ''"
        [cutoffHours]="config.config()?.order_edit_cutoff_hours ?? 3"
        [pickupRewardPct]="order()?.store_pickup_reward_pct ?? 1"
        [greenBonusPct]="config.config()?.wallet_green_travel_bonus_pct ?? 0.3"
        (closed)="showLockedModal.set(false)"
      />
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1rem; }
    .eco-banner { margin-bottom: 0; font-size: 0.9rem; }
    .order-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1.25rem; }
    .order-header h1 { margin: 0 0 0.25rem; font-size: 1.4rem; }
    .meta { margin: 0; color: var(--text-muted); font-size: 0.9rem; }
    .qty-controls { display: inline-flex; align-items: center; gap: 0.5rem; }
    .summary-footer {
      margin-top: 1.25rem;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      flex-wrap: wrap;
      gap: 1rem;
    }
    .totals-box { min-width: 240px; display: flex; flex-direction: column; gap: 0.35rem; }
    .totals-box > div { display: flex; justify-content: space-between; gap: 1.5rem; }
    .totals-box .grand { font-size: 1.1rem; border-top: 1px solid var(--border); padding-top: 0.4rem; }
    .action-bar { display: flex; gap: 0.65rem; flex-wrap: wrap; }
  `],
})
export class OrderDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(GroceryApiService);
  readonly config = inject(ConfigService);

  readonly order = signal<Order | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly successMsg = signal<string | null>(null);
  readonly showDeleteConfirm = signal(false);
  readonly showLockedModal = signal(false);
  readonly editableItems = signal<{ product_id: number; product_name: string; hsn: string; unit: string; unit_price: number; quantity: number }[]>([]);

  readonly canEdit = computed(() => {
    const o = this.order();
    const allow = this.config.config()?.order_allow_edit ?? true;
    return allow && !!o && (o.is_editable_now ?? true) && (o.status === 'draft' || o.status === 'placed');
  });

  ngOnInit(): void {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (id) this.loadOrder(id);
  }

  loadOrder(id: number): void {
    this.loading.set(true);
    this.api.getOrder(id).subscribe({
      next: (o) => {
        this.order.set(o);
        this.editableItems.set(
          o.items.map((i) => ({
            product_id: i.product_id,
            product_name: i.product_name_snapshot,
            hsn: i.hsn_code_snapshot ?? '21069099',
            unit: i.unit_of_measure_snapshot,
            unit_price: Number(i.unit_price_snapshot),
            quantity: i.quantity,
          }))
        );
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.errorMsg.set(err?.error?.error?.message || 'Unable to load order.');
      },
    });
  }

  downloadTaxInvoice(o: Order): void {
    this.api.downloadCustomerTaxInvoicePdf(o.order_id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `tax_invoice_${o.order_reference}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => {
        this.errorMsg.set('Unable to download GST Tax Invoice.');
      },
    });
  }

  changeQty(productId: number, nextQty: number): void {
    if (nextQty <= 0 && this.editableItems().length <= 1) {
      this.errorMsg.set('An order must contain at least one item.');
      return;
    }
    this.errorMsg.set(null);
    if (nextQty <= 0) {
      this.editableItems.set(this.editableItems().filter((i) => i.product_id !== productId));
    } else {
      this.editableItems.set(
        this.editableItems().map((i) => (i.product_id === productId ? { ...i, quantity: nextQty } : i))
      );
    }
  }

  saveChanges(targetStatus: string): void {
    const o = this.order();
    if (!o) return;
    this.saving.set(true);
    this.errorMsg.set(null);
    this.successMsg.set(null);
    const items: OrderItemInput[] = this.editableItems().map((i) => ({
      product_id: i.product_id,
      quantity: i.quantity,
    }));
    this.api.updateOrder(o.order_id, { items, status: targetStatus }).subscribe({
      next: (updated) => {
        this.order.set(updated);
        this.saving.set(false);
        this.successMsg.set('Order updated and totals recalculated by server.');
      },
      error: (err) => {
        this.saving.set(false);
        if (err?.error?.error?.code === 'ORDER_EDIT_CUTOFF_PASSED') {
          this.showLockedModal.set(true);
          return;
        }
        this.errorMsg.set(err?.error?.error?.message || 'Failed to update order.');
      },
    });
  }

  duplicate(): void {
    const o = this.order();
    if (!o) return;
    this.api.duplicateOrder(o.order_id).subscribe({
      next: (dup) => {
        this.router.navigate(['/orders', dup.order_id]);
        this.loadOrder(dup.order_id);
      },
      error: (err) => this.errorMsg.set(err?.error?.error?.message || 'Failed to duplicate order.'),
    });
  }

  deleteOrder(): void {
    const o = this.order();
    if (!o) return;
    this.api.deleteOrder(o.order_id).subscribe({
      next: () => this.router.navigate(['/orders']),
      error: (err) => {
        this.showDeleteConfirm.set(false);
        this.errorMsg.set(err?.error?.error?.message || 'Failed to delete order.');
      },
    });
  }
}
