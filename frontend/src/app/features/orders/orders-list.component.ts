import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { OrderSummary } from '../../core/models/api.models';
import { ConfigService } from '../../core/services/config.service';
import { GroceryApiService } from '../../core/services/grocery-api.service';
import { ConfirmDialogComponent } from '../../shared/components/confirm-dialog.component';

@Component({
  selector: 'app-orders-list',
  standalone: true,
  imports: [CommonModule, RouterLink, ConfirmDialogComponent],
  template: `
    <div class="page">
      <div class="head">
        <h1>My Orders</h1>
        <a routerLink="/new-order" class="btn btn-primary">+ Place a New Order</a>
      </div>

      @if (errorMsg()) {
        <div class="alert alert-error">{{ errorMsg() }}</div>
      }

      <div class="card">
        @if (loading()) {
          <p>Loading orders...</p>
        } @else if (orders().length === 0) {
          <p>No orders found. Start by placing a new order.</p>
        } @else {
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Order Ref</th>
                  <th>Store</th>
                  <th>Created</th>
                  <th>Status</th>
                  <th>Items</th>
                  <th>Total</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (o of orders(); track o.order_id) {
                  <tr>
                    <td><strong>{{ o.order_reference }}</strong></td>
                    <td>{{ o.store_name }}</td>
                    <td>{{ o.created_at_utc | date:'medium' }}</td>
                    <td><span class="badge" [class]="'badge-' + o.status">{{ o.status }}</span></td>
                    <td>{{ o.item_count }}</td>
                    <td>{{ o.currency_code }} {{ o.grand_total | number:'1.2-2' }}</td>
                    <td class="actions">
                      <a [routerLink]="['/orders', o.order_id]" class="btn btn-secondary btn-sm">View / Edit</a>
                      <button type="button" class="btn btn-secondary btn-sm" (click)="duplicate(o)">Duplicate</button>
                      @if (config.config()?.order_allow_delete ?? true) {
                        <button type="button" class="btn btn-danger btn-sm" (click)="pendingDelete.set(o)">Delete</button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>

      <app-confirm-dialog
        [open]="pendingDelete() !== null"
        title="Cancel / Delete Order"
        [message]="'Are you sure you want to remove order ' + (pendingDelete()?.order_reference ?? '') + '?'"
        confirmLabel="Remove Order"
        (confirmed)="executeDelete()"
        (cancelled)="pendingDelete.set(null)"
      />
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1.25rem; }
    .head { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem; }
    .head h1 { margin: 0; font-size: 1.5rem; }
    .actions { display: flex; gap: 0.4rem; flex-wrap: wrap; }
  `],
})
export class OrdersListComponent implements OnInit {
  private readonly api = inject(GroceryApiService);
  private readonly router = inject(Router);
  readonly config = inject(ConfigService);

  readonly orders = signal<OrderSummary[]>([]);
  readonly loading = signal(true);
  readonly errorMsg = signal<string | null>(null);
  readonly pendingDelete = signal<OrderSummary | null>(null);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.api.listOrders().subscribe({
      next: (list) => {
        this.orders.set(list);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.errorMsg.set('Unable to load orders.');
      },
    });
  }

  duplicate(order: OrderSummary): void {
    this.api.duplicateOrder(order.order_id).subscribe({
      next: (created) => this.router.navigate(['/orders', created.order_id]),
      error: (err) => this.errorMsg.set(err?.error?.error?.message || 'Unable to duplicate order.'),
    });
  }

  executeDelete(): void {
    const target = this.pendingDelete();
    if (!target) return;
    this.api.deleteOrder(target.order_id).subscribe({
      next: () => {
        this.pendingDelete.set(null);
        this.load();
      },
      error: (err) => {
        this.pendingDelete.set(null);
        this.errorMsg.set(err?.error?.error?.message || 'Unable to delete order.');
      },
    });
  }
}
