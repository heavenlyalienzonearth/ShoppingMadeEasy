import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GroceryApiService } from '../../core/services/grocery-api.service';

interface SuperAdminStoreOwner {
  user_id: number;
  full_name: string;
  email: string;
  phone_number: string | null;
  is_active: boolean;
}

interface SuperAdminStoreItem {
  store_id: number;
  store_name: string;
  address: string;
  area: string;
  city: string;
  opening_hours: string | null;
  gstin: string | null;
  whatsapp_number: string | null;
  pickup_reward_pct: string;
  is_active: boolean;
  owners: SuperAdminStoreOwner[];
  co_owners_count: number;
  supervisors_count: number;
}

@Component({
  selector: 'app-super-admin',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>🛡 SuperAdmin — Store &amp; Owner Onboarding</h1>
          <p class="sub">
            Platform-owner console: onboard new stores and add or remove Store Owners.
          </p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" (click)="showStoreForm.set(!showStoreForm())">
          {{ showStoreForm() ? 'Hide Form' : '+ Onboard New Store & Owner' }}
        </button>
      </div>

      @if (errorMsg()) {
        <div class="alert alert-error">{{ errorMsg() }}</div>
      }
      @if (successMsg()) {
        <div class="alert alert-ok">{{ successMsg() }}</div>
      }

      @if (showStoreForm()) {
        <section class="card">
          <h2>Onboard New Store (with Optional First Owner)</h2>
          <div class="form-grid">
            <label>
              Store Name *
              <input class="input" type="text" [(ngModel)]="storeName" placeholder="e.g. FreshCart Jayanagar" />
            </label>
            <label>
              Address *
              <input class="input" type="text" [(ngModel)]="storeAddress" placeholder="4th Block, Jayanagar" />
            </label>
            <label>
              Area *
              <input class="input" type="text" [(ngModel)]="storeArea" placeholder="Jayanagar" />
            </label>
            <label>
              City *
              <input class="input" type="text" [(ngModel)]="storeCity" placeholder="Bengaluru" />
            </label>
            <label>
              GSTIN
              <input class="input" type="text" [(ngModel)]="storeGstin" placeholder="29AABCU9603R1ZM" />
            </label>
            <label>
              WhatsApp Number
              <input class="input" type="text" [(ngModel)]="storeWhatsapp" placeholder="+919876543210" />
            </label>
          </div>

          <h3 class="sub-heading">Initial Store Owner (Optional — can also add below)</h3>
          <div class="form-grid">
            <label>
              Owner Full Name
              <input class="input" type="text" [(ngModel)]="initOwnerName" placeholder="Jayanagar Owner" />
            </label>
            <label>
              Owner Email
              <input class="input" type="email" [(ngModel)]="initOwnerEmail" placeholder="owner.jayanagar@freshcart.example.com" />
            </label>
            <label>
              Owner Password (min 8 chars)
              <input class="input" type="password" [(ngModel)]="initOwnerPassword" placeholder="********" />
            </label>
            <label>
              Owner Phone
              <input class="input" type="text" [(ngModel)]="initOwnerPhone" placeholder="+91 98765 00000" />
            </label>
          </div>

          <div class="form-actions">
            <button type="button" class="btn btn-secondary btn-sm" (click)="showStoreForm.set(false)">Cancel</button>
            <button type="button" class="btn btn-primary btn-sm" [disabled]="saving()" (click)="createStore()">
              {{ saving() ? 'Onboarding...' : 'Create Store' }}
            </button>
          </div>
        </section>
      }

      @if (loading()) {
        <div class="card">Loading stores...</div>
      } @else {
        <div class="stores-grid">
          @for (s of stores(); track s.store_id) {
            <article class="card store-card">
              <div class="store-head">
                <div>
                  <h3>{{ s.store_name }}</h3>
                  <div class="muted">{{ s.address }}, {{ s.area }}, {{ s.city }}</div>
                  <div class="meta-row">
                    <span>Co-Owners: <strong>{{ s.co_owners_count }}</strong></span>
                    <span>Supervisors: <strong>{{ s.supervisors_count }}</strong></span>
                    @if (s.gstin) {
                      <span>GSTIN: <strong>{{ s.gstin }}</strong></span>
                    }
                  </div>
                </div>
                <button type="button" class="btn btn-primary btn-sm" (click)="openAddOwner(s.store_id)">
                  + Add Owner
                </button>
              </div>

              <div class="owners-box">
                <div class="owners-title">Store Owners ({{ s.owners.length }})</div>
                @if (s.owners.length === 0) {
                  <p class="muted">No owner assigned yet. Click "+ Add Owner" to onboard an owner.</p>
                } @else {
                  <ul class="owners-list">
                    @for (o of s.owners; track o.user_id) {
                      <li>
                        <div>
                          <strong>{{ o.full_name }}</strong>
                          <span class="muted"> — {{ o.email }}</span>
                        </div>
                        <button
                          type="button"
                          class="btn btn-danger btn-sm"
                          (click)="removeOwner(s, o)"
                        >
                          Remove Owner
                        </button>
                      </li>
                    }
                  </ul>
                }
              </div>

              @if (addingOwnerStoreId() === s.store_id) {
                <div class="add-owner-panel">
                  <h4>Assign New Owner to {{ s.store_name }}</h4>
                  <div class="form-grid">
                    <label>
                      Full Name
                      <input class="input" type="text" [(ngModel)]="newOwnerName" placeholder="Owner Name" />
                    </label>
                    <label>
                      Email
                      <input class="input" type="email" [(ngModel)]="newOwnerEmail" placeholder="owner@store.com" />
                    </label>
                    <label>
                      Password
                      <input class="input" type="password" [(ngModel)]="newOwnerPassword" placeholder="********" />
                    </label>
                    <label>
                      Phone
                      <input class="input" type="text" [(ngModel)]="newOwnerPhone" placeholder="+91 ..." />
                    </label>
                  </div>
                  <div class="form-actions">
                    <button type="button" class="btn btn-secondary btn-sm" (click)="addingOwnerStoreId.set(null)">
                      Cancel
                    </button>
                    <button type="button" class="btn btn-primary btn-sm" (click)="submitAddOwner(s.store_id)">
                      Assign Owner
                    </button>
                  </div>
                </div>
              }
            </article>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1rem; }
    .page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap; }
    .sub { color: var(--text-muted); margin: 0.25rem 0 0; font-size: 0.9rem; }
    .sub-heading { margin: 1rem 0 0.25rem; font-size: 0.95rem; }
    .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 0.75rem; margin-top: 0.65rem; }
    .form-grid label { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.85rem; font-weight: 600; }
    .form-actions { display: flex; justify-content: flex-end; gap: 0.5rem; margin-top: 0.85rem; }
    .stores-grid { display: flex; flex-direction: column; gap: 0.9rem; }
    .store-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap; }
    .store-head h3 { margin: 0; }
    .meta-row { display: flex; gap: 1rem; margin-top: 0.35rem; font-size: 0.84rem; color: var(--text-muted); }
    .owners-box { margin-top: 0.75rem; padding-top: 0.65rem; border-top: 1px solid var(--border); }
    .owners-title { font-weight: 700; font-size: 0.85rem; margin-bottom: 0.4rem; }
    .owners-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.4rem; }
    .owners-list li { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; padding: 0.45rem 0.6rem; background: #f9fafb; border-radius: 6px; }
    .add-owner-panel { margin-top: 0.75rem; padding: 0.75rem; background: #f8fafc; border: 1px solid var(--border); border-radius: 8px; }
    .add-owner-panel h4 { margin: 0; }
    .muted { color: var(--text-muted); font-size: 0.84rem; }
    .alert-ok { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; padding: 0.65rem 0.9rem; border-radius: 8px; }
  `],
})
export class SuperAdminComponent implements OnInit {
  private readonly api = inject(GroceryApiService);

  readonly stores = signal<SuperAdminStoreItem[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly successMsg = signal<string | null>(null);
  readonly showStoreForm = signal(false);
  readonly addingOwnerStoreId = signal<number | null>(null);

  storeName = '';
  storeAddress = '';
  storeArea = '';
  storeCity = 'Bengaluru';
  storeGstin = '';
  storeWhatsapp = '';
  initOwnerName = '';
  initOwnerEmail = '';
  initOwnerPassword = '';
  initOwnerPhone = '';

  newOwnerName = '';
  newOwnerEmail = '';
  newOwnerPassword = '';
  newOwnerPhone = '';

  ngOnInit(): void {
    this.loadStores();
  }

  loadStores(): void {
    this.loading.set(true);
    this.api.getSuperAdminStores().subscribe({
      next: (list) => {
        this.stores.set(list);
        this.loading.set(false);
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to load stores.');
        this.loading.set(false);
      },
    });
  }

  createStore(): void {
    this.errorMsg.set(null);
    this.successMsg.set(null);
    if (!this.storeName.trim() || !this.storeAddress.trim() || !this.storeArea.trim() || !this.storeCity.trim()) {
      this.errorMsg.set('Store name, address, area, and city are required.');
      return;
    }
    this.saving.set(true);
    this.api
      .createSuperAdminStore({
        store_name: this.storeName.trim(),
        address: this.storeAddress.trim(),
        area: this.storeArea.trim(),
        city: this.storeCity.trim(),
        gstin: this.storeGstin.trim() || null,
        whatsapp_number: this.storeWhatsapp.trim() || null,
        owner_full_name: this.initOwnerName.trim() || null,
        owner_email: this.initOwnerEmail.trim() || null,
        owner_password: this.initOwnerPassword || null,
        owner_phone: this.initOwnerPhone.trim() || null,
      })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.showStoreForm.set(false);
          this.storeName = '';
          this.storeAddress = '';
          this.storeArea = '';
          this.storeGstin = '';
          this.storeWhatsapp = '';
          this.initOwnerName = '';
          this.initOwnerEmail = '';
          this.initOwnerPassword = '';
          this.initOwnerPhone = '';
          this.successMsg.set('Store onboarded successfully.');
          this.loadStores();
        },
        error: (err) => {
          this.saving.set(false);
          this.errorMsg.set(err?.error?.error?.message || 'Unable to onboard store.');
        },
      });
  }

  openAddOwner(storeId: number): void {
    this.addingOwnerStoreId.set(storeId);
    this.newOwnerName = '';
    this.newOwnerEmail = '';
    this.newOwnerPassword = '';
    this.newOwnerPhone = '';
    this.errorMsg.set(null);
    this.successMsg.set(null);
  }

  submitAddOwner(storeId: number): void {
    if (!this.newOwnerName.trim() || !this.newOwnerEmail.trim() || this.newOwnerPassword.length < 8) {
      this.errorMsg.set('Owner name, email, and password (min 8 chars) are required.');
      return;
    }
    this.api
      .addStoreOwnerBySuperAdmin(storeId, {
        full_name: this.newOwnerName.trim(),
        email: this.newOwnerEmail.trim(),
        password: this.newOwnerPassword,
        phone_number: this.newOwnerPhone.trim() || null,
      })
      .subscribe({
        next: () => {
          this.addingOwnerStoreId.set(null);
          this.successMsg.set('Store owner added.');
          this.loadStores();
        },
        error: (err) => {
          this.errorMsg.set(err?.error?.error?.message || 'Unable to add owner.');
        },
      });
  }

  removeOwner(store: SuperAdminStoreItem, owner: SuperAdminStoreOwner): void {
    if (!window.confirm(`Remove owner ${owner.full_name} (${owner.email}) from ${store.store_name}?`)) {
      return;
    }
    this.api.removeStoreOwnerBySuperAdmin(store.store_id, owner.user_id).subscribe({
      next: () => {
        this.successMsg.set(`Removed owner ${owner.full_name} from ${store.store_name}.`);
        this.loadStores();
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to remove owner.');
      },
    });
  }
}
