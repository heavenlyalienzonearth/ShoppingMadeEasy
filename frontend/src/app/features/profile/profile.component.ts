import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ConfigService } from '../../core/services/config.service';
import { GroceryApiService } from '../../core/services/grocery-api.service';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, RouterLink],
  template: `
    <div class="page">
      <h1>Profile &amp; Settings</h1>

      <div class="cards-grid">
        <div class="card profile-card account-card">
          <div class="card-head">
            <h2>Account Details</h2>
            <span class="pill-blue">Profile</span>
          </div>
          @if (successMsg()) {
            <div class="alert alert-success">{{ successMsg() }}</div>
          }
          @if (errorMsg()) {
            <div class="alert alert-error">{{ errorMsg() }}</div>
          }
          <form [formGroup]="form" (ngSubmit)="save()">
            <div class="form-group">
              <label for="p-name">Full name</label>
              <input id="p-name" type="text" class="form-control" formControlName="full_name" />
            </div>
            <div class="form-group">
              <label for="p-tz">Timezone</label>
              <select id="p-tz" class="form-control" formControlName="timezone">
                <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                <option value="UTC">UTC</option>
                <option value="America/New_York">America/New_York</option>
                <option value="Europe/London">Europe/London</option>
                <option value="Asia/Singapore">Asia/Singapore</option>
              </select>
            </div>
            <div class="form-group">
              <label for="p-phone">WhatsApp Mobile Number (with country code)</label>
              <input id="p-phone" type="tel" class="form-control" placeholder="+919876543210" formControlName="phone_number" />
            </div>
            <div class="form-group">
              <label class="daily-toggle">
                <input type="checkbox" formControlName="whatsapp_opt_in" />
                <span>Receive automated WhatsApp order status updates</span>
              </label>
            </div>
            <button type="submit" class="btn btn-primary" [disabled]="saving() || form.invalid">
              {{ saving() ? 'Saving...' : 'Save Profile' }}
            </button>
          </form>
        </div>

        @if (auth.isStoreOwnerOrCoOwner()) {
          <div class="card profile-card eco-card">
            <div class="card-head">
              <h2>Healthy Lifestyle Pickup Reward</h2>
              <span class="pill-eco">Eco Rewards</span>
            </div>
            <p class="sub">
              Configure the wallet cashback percentage for customers who pick up their groceries in person
              ({{ minPct() }}% to {{ maxPct() }}%). Customers who walk or cycle earn an additional
              +{{ config.config()?.wallet_green_travel_bonus_pct ?? 0.3 }}% after security verification.
            </p>

            @if (storeSuccess()) {
              <div class="alert alert-success">{{ storeSuccess() }}</div>
            }
            @if (storeError()) {
              <div class="alert alert-error">{{ storeError() }}</div>
            }

            <div class="form-group">
              <label for="pickup-pct">
                Pickup Wallet Reward (%): <strong>{{ pickupRewardPct() | number:'1.1-2' }}%</strong>
              </label>
              <input
                id="pickup-pct"
                type="range"
                [min]="minPct()"
                [max]="maxPct()"
                step="0.1"
                [ngModel]="pickupRewardPct()"
                (ngModelChange)="pickupRewardPct.set(+$event)"
              />
              <div class="range-labels">
                <span>{{ minPct() }}%</span>
                <span>{{ maxPct() }}%</span>
              </div>
            </div>

            <div class="form-group">
              <label for="sup-default-name">Default Supplier Name (for Auto-Reorder)</label>
              <input
                id="sup-default-name"
                type="text"
                class="form-control"
                [ngModel]="supplierName()"
                (ngModelChange)="supplierName.set($event)"
              />
            </div>

            <div class="form-group">
              <label for="sup-default-email">Supplier Email ID (Auto-Receives PDF Invoices)</label>
              <input
                id="sup-default-email"
                type="email"
                class="form-control"
                placeholder="supplier@example.com"
                [ngModel]="supplierEmail()"
                (ngModelChange)="supplierEmail.set($event)"
              />
            </div>

            <div class="card-actions">
              <button
                type="button"
                class="btn btn-primary"
                [disabled]="savingStore()"
                (click)="saveStoreReward()"
              >
                {{ savingStore() ? 'Saving...' : 'Save Store & Supplier Settings' }}
              </button>
              <a routerLink="/store-hub" class="btn btn-secondary">
                📦 Open Inventory, Reports &amp; Operations Hub →
              </a>
            </div>
          </div>
        }
      </div>
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1.25rem; }
    h1 { margin: 0; font-size: 1.5rem; color: #0f172a; }
    h2 { margin: 0 0 0.65rem; font-size: 1.15rem; color: #0f172a; }
    .sub { margin: 0 0 1rem; color: var(--text-muted); font-size: 0.9rem; }
    .cards-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 1.25rem; }
    .profile-card { max-width: 100%; }
    .account-card { border-top: 3px solid #2563eb; background: linear-gradient(180deg, #ffffff 0%, #f8fafc 100%); }
    .eco-card { border-top: 3px solid #059669; background: linear-gradient(180deg, #ffffff 0%, #f0fdf4 100%); }
    .eco-card input[type="range"] { accent-color: #059669; width: 100%; }
    .card-head { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; margin-bottom: 0.35rem; }
    .card-head h2 { margin: 0; }
    .pill-blue { background: #dbeafe; color: #1d4ed8; font-size: 0.75rem; font-weight: 700; padding: 0.2rem 0.6rem; border-radius: 999px; }
    .pill-eco { background: #d1fae5; color: #065f46; font-size: 0.75rem; font-weight: 700; padding: 0.2rem 0.6rem; border-radius: 999px; }
    .range-labels { display: flex; justify-content: space-between; font-size: 0.8rem; color: var(--text-muted); }
    .daily-toggle { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.84rem; cursor: pointer; }
    .card-actions { display: flex; gap: 0.6rem; flex-wrap: wrap; align-items: center; }
  `],
})
export class ProfileComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  readonly auth = inject(AuthService);
  readonly config = inject(ConfigService);
  private readonly api = inject(GroceryApiService);

  readonly saving = signal(false);
  readonly successMsg = signal<string | null>(null);
  readonly errorMsg = signal<string | null>(null);

  readonly pickupRewardPct = signal(1.0);
  readonly supplierName = signal('GreenBasket Wholesale Supplier');
  readonly supplierEmail = signal('');
  readonly savingStore = signal(false);
  readonly storeSuccess = signal<string | null>(null);
  readonly storeError = signal<string | null>(null);

  readonly minPct = () => this.config.config()?.wallet_pickup_min_pct ?? 0.2;
  readonly maxPct = () => this.config.config()?.wallet_pickup_max_pct ?? 1.0;

  readonly form = this.fb.nonNullable.group({
    full_name: ['', [Validators.required, Validators.minLength(2)]],
    timezone: ['Asia/Kolkata', [Validators.required]],
    phone_number: [''],
    whatsapp_opt_in: [true],
  });

  ngOnInit(): void {
    const user = this.auth.currentUser();
    if (user) {
      this.form.patchValue({
        full_name: user.full_name,
        timezone: user.timezone,
        phone_number: user.phone_number ?? '',
        whatsapp_opt_in: user.whatsapp_opt_in ?? true,
      });
      if (user.store_pickup_reward_pct != null) {
        this.pickupRewardPct.set(Number(user.store_pickup_reward_pct));
      }
      if (user.store_supplier_name) {
        this.supplierName.set(user.store_supplier_name);
      }
      if (user.store_supplier_email) {
        this.supplierEmail.set(user.store_supplier_email);
      }
    }
  }

  save(): void {
    if (this.form.invalid) return;
    this.saving.set(true);
    this.successMsg.set(null);
    this.errorMsg.set(null);
    this.auth.updateProfile(this.form.getRawValue()).subscribe({
      next: () => {
        this.saving.set(false);
        this.successMsg.set('Profile updated successfully.');
      },
      error: (err) => {
        this.saving.set(false);
        this.errorMsg.set(err?.error?.error?.message || 'Unable to update profile.');
      },
    });
  }

  saveStoreReward(): void {
    this.savingStore.set(true);
    this.storeSuccess.set(null);
    this.storeError.set(null);
    this.api
      .updateStoreSettings(this.pickupRewardPct(), this.supplierName(), this.supplierEmail())
      .subscribe({
        next: (store) => {
          this.savingStore.set(false);
          this.pickupRewardPct.set(Number(store.pickup_reward_pct));
          const cur = this.auth.currentUser();
          if (cur) {
            this.auth.currentUser.set({
              ...cur,
              store_pickup_reward_pct: store.pickup_reward_pct,
              store_supplier_name: store.supplier_name,
              store_supplier_email: store.supplier_email,
            });
          }
          this.storeSuccess.set(`Store reward (${store.pickup_reward_pct}%) & supplier settings saved.`);
        },
        error: (err) => {
          this.savingStore.set(false);
          this.storeError.set(err?.error?.error?.message || 'Unable to update store settings.');
        },
      });
  }
}
