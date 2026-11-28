import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Store } from '../../core/models/api.models';
import { DraftCartService } from '../../core/services/draft-cart.service';
import { GroceryApiService } from '../../core/services/grocery-api.service';

@Component({
  selector: 'app-stores',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="page">
      <h1>Partner Stores</h1>
      <div class="store-grid">
        @for (s of stores(); track s.store_id) {
          <div class="card store-card">
            <h3>{{ s.store_name }}</h3>
            <p class="area">{{ s.area }}, {{ s.city }}</p>
            <p class="addr">{{ s.address }}</p>
            @if (s.opening_hours) {
              <p class="meta">Hours: {{ s.opening_hours }}</p>
            }
            @if (s.description) {
              <p class="meta">{{ s.description }}</p>
            }
            <button type="button" class="btn btn-primary btn-sm" (click)="shopAtStore(s)">
              Shop at {{ s.store_name }}
            </button>
          </div>
        }
      </div>
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1.25rem; }
    h1 { margin: 0; font-size: 1.5rem; }
    .store-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 1rem; }
    .store-card { display: flex; flex-direction: column; gap: 0.45rem; }
    .store-card h3 { margin: 0; font-size: 1.1rem; }
    .area { margin: 0; color: var(--primary); font-weight: 600; font-size: 0.88rem; }
    .addr, .meta { margin: 0; color: var(--text-muted); font-size: 0.86rem; }
  `],
})
export class StoresComponent implements OnInit {
  private readonly api = inject(GroceryApiService);
  private readonly cart = inject(DraftCartService);
  private readonly router = inject(Router);

  readonly stores = signal<Store[]>([]);

  ngOnInit(): void {
    this.api.getStores().subscribe((list) => this.stores.set(list));
  }

  shopAtStore(store: Store): void {
    this.cart.selectStore(store);
    this.router.navigate(['/new-order']);
  }
}
