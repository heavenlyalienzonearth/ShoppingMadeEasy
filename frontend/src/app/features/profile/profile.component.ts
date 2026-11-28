import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '../../core/services/auth.service';
import { ConfigService } from '../../core/services/config.service';
import { GroceryApiService } from '../../core/services/grocery-api.service';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule],
  template: `
    <div class="page">
      <h1>Profile &amp; Settings</h1>

      <div class="cards-grid">
        <div class="card profile-card">
          <h2>Account Details</h2>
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
            <button type="submit" class="btn btn-primary" [disabled]="saving() || form.invalid">
              {{ saving() ? 'Saving...' : 'Save Profile' }}
            </button>
          </form>
        </div>

        @if (auth.currentUser()?.role === 'store_owner') {
          <div class="card profile-card">
            <h2>Healthy Lifestyle Pickup Reward</h2>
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

            <button
              type="button"
              class="btn btn-primary"
              [disabled]="savingStore()"
              (click)="saveStoreReward()"
            >
              {{ savingStore() ? 'Saving...' : 'Save Store Reward Setting' }}
            </button>
          </div>
        }
      </div>
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1.25rem; }
    h1 { margin: 0; font-size: 1.5rem; }
    h2 { margin: 0 0 0.75rem; font-size: 1.15rem; }
    .sub { margin: 0 0 1rem; color: var(--text-muted); font-size: 0.9rem; }
    .cards-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 1.25rem; }
    .profile-card { max-width: 540px; }
    .range-labels { display: flex; justify-content: space-between; font-size: 0.8rem; color: var(--text-muted); }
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
  readonly savingStore = signal(false);
  readonly storeSuccess = signal<string | null>(null);
  readonly storeError = signal<string | null>(null);

  readonly minPct = () => this.config.config()?.wallet_pickup_min_pct ?? 0.2;
  readonly maxPct = () => this.config.config()?.wallet_pickup_max_pct ?? 1.0;

  readonly form = this.fb.nonNullable.group({
    full_name: ['', [Validators.required, Validators.minLength(2)]],
    timezone: ['Asia/Kolkata', [Validators.required]],
  });

  ngOnInit(): void {
    const user = this.auth.currentUser();
    if (user) {
      this.form.patchValue({ full_name: user.full_name, timezone: user.timezone });
      if (user.store_pickup_reward_pct != null) {
        this.pickupRewardPct.set(Number(user.store_pickup_reward_pct));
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
    this.api.updateStoreSettings(this.pickupRewardPct()).subscribe({
      next: (store) => {
        this.savingStore.set(false);
        this.pickupRewardPct.set(Number(store.pickup_reward_pct));
        const cur = this.auth.currentUser();
        if (cur) {
          this.auth.currentUser.set({ ...cur, store_pickup_reward_pct: store.pickup_reward_pct });
        }
        this.storeSuccess.set(`Pickup wallet reward updated to ${store.pickup_reward_pct}%.`);
      },
      error: (err) => {
        this.savingStore.set(false);
        this.storeError.set(err?.error?.error?.message || 'Unable to update store reward setting.');
      },
    });
  }
}
