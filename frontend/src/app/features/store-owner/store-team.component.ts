import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/services/auth.service';
import { GroceryApiService } from '../../core/services/grocery-api.service';

interface TeamMember {
  user_id: number;
  full_name: string;
  email: string;
  role: 'store_owner' | 'co_owner' | 'supervisor' | 'store_staff';
  store_id: number | null;
  phone_number: string | null;
  co_owner_relationship: string | null;
  age_confirmed_18_plus: boolean;
  is_active: boolean;
  created_at_utc: string | null;
}

@Component({
  selector: 'app-store-team',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>👥 Store Team &amp; Role Management</h1>
          <p class="sub">
            Owner-only console to Add, Update, or Delete <strong>Supervisors</strong> and
            <strong>Co-Owners</strong> (spouse, best friend, or adult child 18+ with full Owner permissions).
            Supervisors can log in across multiple systems under your store.
          </p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" (click)="openAddForm()">
          + Add Supervisor / Co-Owner
        </button>
      </div>

      @if (errorMsg()) {
        <div class="alert alert-error">{{ errorMsg() }}</div>
      }
      @if (successMsg()) {
        <div class="alert alert-ok">{{ successMsg() }}</div>
      }

      <!-- Add / Edit Member Form -->
      @if (showForm()) {
        <section class="card form-card">
          <h2>{{ editingMember() ? 'Edit Team Member' : 'Add Supervisor or Co-Owner' }}</h2>
          <div class="form-grid">
            <label>
              Full Name
              <input class="input" type="text" [(ngModel)]="formFullName" placeholder="e.g. Priya Sharma" />
            </label>
            <label>
              Email
              <input
                class="input"
                type="email"
                [(ngModel)]="formEmail"
                [disabled]="!!editingMember()"
                placeholder="name@store.com"
              />
            </label>
            <label>
              Phone Number
              <input class="input" type="text" [(ngModel)]="formPhone" placeholder="+91 98765 43210" />
            </label>
            <label>
              Role
              <select class="input" [(ngModel)]="formRole">
                <option value="supervisor">Supervisor (Multi-System Store Access)</option>
                <option value="co_owner">Co-Owner (All Owner Permissions)</option>
                @if (editingMember()) {
                  <option value="store_staff">Store Staff (Supervisor Role Removed)</option>
                }
              </select>
            </label>
            <label>
              {{ editingMember() ? 'New Password (optional)' : 'Password (min 8 chars)' }}
              <input class="input" type="password" [(ngModel)]="formPassword" placeholder="********" />
            </label>
            @if (formRole === 'co_owner') {
              <label>
                Co-Owner Relationship
                <select class="input" [(ngModel)]="formRelationship">
                  <option value="Wife / Spouse">Wife / Spouse</option>
                  <option value="Best Friend">Best Friend</option>
                  <option value="Adult Child (18+)">Adult Child (18+)</option>
                </select>
              </label>
              <label class="checkbox-label">
                <input type="checkbox" [(ngModel)]="formAge18Plus" />
                <span>I confirm this Co-Owner is <strong>18+ years old</strong> and granted all Owner permissions.</span>
              </label>
            }
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-secondary btn-sm" (click)="closeForm()">Cancel</button>
            <button type="button" class="btn btn-primary btn-sm" [disabled]="saving()" (click)="submitForm()">
              {{ saving() ? 'Saving...' : (editingMember() ? 'Save Changes' : 'Create Member') }}
            </button>
          </div>
        </section>
      }

      <!-- Transfer Supervisor Role -->
      @if (activeSupervisors().length > 0 && transferableTargets().length > 0) {
        <section class="card transfer-card">
          <div>
            <h3>🔄 Transfer Supervisor Role (From → To)</h3>
            <p class="sub">Remove supervisor role from one supervisor and assign it to another team member.</p>
          </div>
          <div class="transfer-row">
            <select class="input" [(ngModel)]="transferFromId">
              <option [ngValue]="0">Select current supervisor...</option>
              @for (sup of activeSupervisors(); track sup.user_id) {
                <option [ngValue]="sup.user_id">{{ sup.full_name }} ({{ sup.email }})</option>
              }
            </select>
            <span class="arrow">→</span>
            <select class="input" [(ngModel)]="transferToId">
              <option [ngValue]="0">Select target member...</option>
              @for (target of transferableTargets(); track target.user_id) {
                <option [ngValue]="target.user_id">{{ target.full_name }} ({{ target.role }})</option>
              }
            </select>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              [disabled]="!transferFromId || !transferToId || transferFromId === transferToId"
              (click)="transferSupervisor()"
            >
              Transfer Role
            </button>
          </div>
        </section>
      }

      <!-- Team List -->
      <section class="card">
        <h2>Store Team Directory ({{ members().length }})</h2>
        @if (loading()) {
          <p class="sub">Loading team members...</p>
        } @else {
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email / Phone</th>
                  <th>Role</th>
                  <th>Relationship / 18+</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (m of members(); track m.user_id) {
                  <tr>
                    <td>
                      <strong>{{ m.full_name }}</strong>
                      @if (m.user_id === auth.currentUser()?.user_id) {
                        <span class="you-tag">You</span>
                      }
                    </td>
                    <td>
                      <div>{{ m.email }}</div>
                      @if (m.phone_number) {
                        <div class="muted">{{ m.phone_number }}</div>
                      }
                    </td>
                    <td>
                      <span class="role-badge" [class]="'role-' + m.role">{{ formatRole(m.role) }}</span>
                    </td>
                    <td>
                      @if (m.role === 'co_owner') {
                        <span>{{ m.co_owner_relationship }}</span>
                        <span class="age-pill">{{ m.age_confirmed_18_plus ? '18+ Verified' : 'Pending' }}</span>
                      } @else if (m.role === 'supervisor') {
                        <span class="muted">Multi-system store access</span>
                      } @else {
                        <span class="muted">—</span>
                      }
                    </td>
                    <td>
                      <span [class]="m.is_active ? 'status-on' : 'status-off'">
                        {{ m.is_active ? 'Active' : 'Inactive' }}
                      </span>
                    </td>
                    <td class="actions-cell">
                      @if (m.role !== 'store_owner') {
                        <button type="button" class="btn btn-secondary btn-sm" (click)="openEditForm(m)">
                          Edit
                        </button>
                        @if (m.role === 'supervisor') {
                          <button
                            type="button"
                            class="btn btn-secondary btn-sm"
                            (click)="toggleSupervisorRole(m, 'store_staff')"
                          >
                            Remove Supervisor Role
                          </button>
                        } @else if (m.role === 'store_staff') {
                          <button
                            type="button"
                            class="btn btn-primary btn-sm"
                            (click)="toggleSupervisorRole(m, 'supervisor')"
                          >
                            Assign Supervisor Role
                          </button>
                        }
                        @if (m.user_id !== auth.currentUser()?.user_id) {
                          <button type="button" class="btn btn-danger btn-sm" (click)="deleteMember(m)">
                            Delete
                          </button>
                        }
                      } @else {
                        <span class="muted">Primary Owner (SuperAdmin managed)</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1rem; }
    .page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap; }
    .sub { color: var(--text-muted); margin: 0.25rem 0 0; font-size: 0.9rem; }
    .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 0.85rem; margin-top: 0.75rem; }
    .form-grid label { display: flex; flex-direction: column; gap: 0.3rem; font-size: 0.85rem; font-weight: 600; }
    .checkbox-label { flex-direction: row !important; align-items: center; grid-column: 1 / -1; font-weight: 500 !important; }
    .form-actions { display: flex; justify-content: flex-end; gap: 0.5rem; margin-top: 1rem; }
    .transfer-row { display: flex; align-items: center; gap: 0.65rem; flex-wrap: wrap; margin-top: 0.65rem; }
    .transfer-row .input { max-width: 280px; }
    .arrow { font-weight: 700; font-size: 1.1rem; }
    .table-wrap { overflow-x: auto; margin-top: 0.75rem; }
    table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
    th, td { text-align: left; padding: 0.65rem 0.5rem; border-bottom: 1px solid var(--border); }
    .actions-cell { display: flex; gap: 0.4rem; flex-wrap: wrap; }
    .role-badge { display: inline-block; padding: 0.2rem 0.55rem; border-radius: 999px; font-size: 0.75rem; font-weight: 700; }
    .role-store_owner { background: #dcfce7; color: #166534; }
    .role-co_owner { background: #dbeafe; color: #1e40af; }
    .role-supervisor { background: #fef3c7; color: #92400e; }
    .role-store_staff { background: #f3f4f6; color: #4b5563; }
    .age-pill { margin-left: 0.4rem; background: #ecfdf5; color: #065f46; padding: 0.1rem 0.4rem; border-radius: 4px; font-size: 0.72rem; }
    .you-tag { margin-left: 0.4rem; background: #e0f2fe; color: #0369a1; padding: 0.1rem 0.4rem; border-radius: 4px; font-size: 0.7rem; }
    .muted { color: var(--text-muted); font-size: 0.8rem; }
    .status-on { color: #15803d; font-weight: 600; }
    .status-off { color: #b91c1c; font-weight: 600; }
    .alert-ok { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; padding: 0.65rem 0.9rem; border-radius: 8px; }
  `],
})
export class StoreTeamComponent implements OnInit {
  private readonly api = inject(GroceryApiService);
  readonly auth = inject(AuthService);

  readonly members = signal<TeamMember[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly successMsg = signal<string | null>(null);
  readonly showForm = signal(false);
  readonly editingMember = signal<TeamMember | null>(null);

  formFullName = '';
  formEmail = '';
  formPhone = '';
  formRole: 'supervisor' | 'co_owner' | 'store_staff' = 'supervisor';
  formPassword = '';
  formRelationship = 'Wife / Spouse';
  formAge18Plus = false;

  transferFromId = 0;
  transferToId = 0;

  readonly activeSupervisors = computed(() =>
    this.members().filter((m) => m.role === 'supervisor')
  );
  readonly transferableTargets = computed(() =>
    this.members().filter((m) => m.role === 'store_staff' || m.role === 'supervisor')
  );

  ngOnInit(): void {
    this.loadTeam();
  }

  loadTeam(): void {
    this.loading.set(true);
    this.api.getStoreTeam().subscribe({
      next: (list) => {
        this.members.set(list);
        this.loading.set(false);
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to load store team.');
        this.loading.set(false);
      },
    });
  }

  formatRole(role: string): string {
    const map: Record<string, string> = {
      store_owner: 'Owner',
      co_owner: 'Co-Owner (Full Owner Rights)',
      supervisor: 'Supervisor',
      store_staff: 'Staff (No Supervisor Role)',
    };
    return map[role] || role;
  }

  openAddForm(): void {
    this.editingMember.set(null);
    this.formFullName = '';
    this.formEmail = '';
    this.formPhone = '';
    this.formRole = 'supervisor';
    this.formPassword = '';
    this.formRelationship = 'Wife / Spouse';
    this.formAge18Plus = false;
    this.showForm.set(true);
    this.errorMsg.set(null);
    this.successMsg.set(null);
  }

  openEditForm(m: TeamMember): void {
    this.editingMember.set(m);
    this.formFullName = m.full_name;
    this.formEmail = m.email;
    this.formPhone = m.phone_number || '';
    this.formRole = (m.role === 'store_owner' ? 'co_owner' : m.role) as 'supervisor' | 'co_owner' | 'store_staff';
    this.formPassword = '';
    this.formRelationship = m.co_owner_relationship || 'Wife / Spouse';
    this.formAge18Plus = m.age_confirmed_18_plus;
    this.showForm.set(true);
    this.errorMsg.set(null);
    this.successMsg.set(null);
  }

  closeForm(): void {
    this.showForm.set(false);
    this.editingMember.set(null);
  }

  submitForm(): void {
    this.errorMsg.set(null);
    this.successMsg.set(null);
    if (!this.formFullName.trim()) {
      this.errorMsg.set('Full name is required.');
      return;
    }
    if (this.formRole === 'co_owner' && !this.formAge18Plus) {
      this.errorMsg.set('Co-Owner must be confirmed 18+ years old.');
      return;
    }

    const editing = this.editingMember();
    this.saving.set(true);

    if (editing) {
      this.api
        .updateStoreTeamMember(editing.user_id, {
          full_name: this.formFullName.trim(),
          phone_number: this.formPhone.trim() || null,
          role: this.formRole,
          co_owner_relationship: this.formRole === 'co_owner' ? this.formRelationship : null,
          age_confirmed_18_plus: this.formRole === 'co_owner' ? this.formAge18Plus : false,
          password: this.formPassword.trim() || null,
        })
        .subscribe({
          next: () => {
            this.saving.set(false);
            this.showForm.set(false);
            this.successMsg.set('Team member updated.');
            this.loadTeam();
          },
          error: (err) => {
            this.saving.set(false);
            this.errorMsg.set(err?.error?.error?.message || 'Unable to update member.');
          },
        });
    } else {
      if (!this.formEmail.trim() || this.formPassword.length < 8) {
        this.saving.set(false);
        this.errorMsg.set('Valid email and password (min 8 chars) are required.');
        return;
      }
      this.api
        .addStoreTeamMember({
          full_name: this.formFullName.trim(),
          email: this.formEmail.trim(),
          password: this.formPassword,
          role: this.formRole,
          phone_number: this.formPhone.trim() || null,
          co_owner_relationship: this.formRole === 'co_owner' ? this.formRelationship : null,
          age_confirmed_18_plus: this.formRole === 'co_owner' ? this.formAge18Plus : false,
        })
        .subscribe({
          next: () => {
            this.saving.set(false);
            this.showForm.set(false);
            this.successMsg.set('Team member added.');
            this.loadTeam();
          },
          error: (err) => {
            this.saving.set(false);
            this.errorMsg.set(err?.error?.error?.message || 'Unable to add member.');
          },
        });
    }
  }

  toggleSupervisorRole(m: TeamMember, nextRole: 'supervisor' | 'store_staff'): void {
    this.errorMsg.set(null);
    this.successMsg.set(null);
    this.api.updateStoreTeamMember(m.user_id, { role: nextRole }).subscribe({
      next: () => {
        this.successMsg.set(
          nextRole === 'supervisor'
            ? `Assigned Supervisor role to ${m.full_name}.`
            : `Removed Supervisor role from ${m.full_name}.`
        );
        this.loadTeam();
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to update supervisor role.');
      },
    });
  }

  transferSupervisor(): void {
    if (!this.transferFromId || !this.transferToId) return;
    this.errorMsg.set(null);
    this.successMsg.set(null);
    this.api.transferSupervisorRole(this.transferFromId, this.transferToId).subscribe({
      next: () => {
        this.transferFromId = 0;
        this.transferToId = 0;
        this.successMsg.set('Supervisor role transferred successfully.');
        this.loadTeam();
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to transfer supervisor role.');
      },
    });
  }

  deleteMember(m: TeamMember): void {
    if (!window.confirm(`Delete ${m.full_name} (${this.formatRole(m.role)})?`)) return;
    this.errorMsg.set(null);
    this.successMsg.set(null);
    this.api.deleteStoreTeamMember(m.user_id).subscribe({
      next: () => {
        this.successMsg.set(`Deleted ${m.full_name}.`);
        this.loadTeam();
      },
      error: (err) => {
        this.errorMsg.set(err?.error?.error?.message || 'Unable to delete member.');
      },
    });
  }
}
