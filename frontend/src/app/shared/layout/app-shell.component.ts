import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { DraftCartService } from '../../core/services/draft-cart.service';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="layout">
      <header class="mobile-header">
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          (click)="mobileNavOpen.set(!mobileNavOpen())"
          aria-label="Toggle navigation menu"
          [attr.aria-expanded]="mobileNavOpen()"
        >
          ☰ Menu
        </button>
        <span class="brand-title">GreenBasket</span>
        @if (!auth.isStoreOperator() && !auth.isSuperAdmin()) {
          <a routerLink="/new-order" class="btn btn-primary btn-sm">+ New Order</a>
        }
      </header>

      <aside class="sidebar" [class.open]="mobileNavOpen()" aria-label="Primary navigation">
        <div class="brand">
          <span class="brand-mark">GB</span>
          <div>
            <div class="brand-name">GreenBasket</div>
            <div class="brand-sub">
              @if (auth.isSuperAdmin()) {
                SuperAdmin Console
              } @else if (auth.isStoreOperator()) {
                Store Operations Portal
              } @else {
                Healthier You. Greener Earth.
              }
            </div>
          </div>
        </div>

        @if (auth.isSuperAdmin()) {
          <nav class="nav-links">
            <a routerLink="/super-admin" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
              🛡 Stores &amp; Owners
            </a>
            <a routerLink="/profile" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
              Profile &amp; Settings
            </a>
          </nav>
        } @else if (auth.isStoreOperator()) {
          <nav class="nav-links">
            <a routerLink="/store-dashboard" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
              🔔 Live Store Orders
            </a>
            <a routerLink="/store-orders-grid" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
              📋 Orders Grid
            </a>
            @if (auth.isStoreOwnerOrCoOwner()) {
              <div class="nav-group">
                <button
                  type="button"
                  class="nav-group-toggle"
                  (click)="inventoryMenuOpen.set(!inventoryMenuOpen())"
                  [attr.aria-expanded]="inventoryMenuOpen()"
                >
                  <span>📦 Inventory &amp; Reports</span>
                  <span class="chev">{{ inventoryMenuOpen() ? '▾' : '▸' }}</span>
                </button>
                @if (inventoryMenuOpen()) {
                  <div class="nav-sub-links">
                    <a routerLink="/store-hub/products" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
                      All Available Products in Store
                    </a>
                    <a routerLink="/store-hub/low-stock" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
                      Low-Stock Alert &amp; Restock Invoice
                    </a>
                    <a routerLink="/store-hub/sales-report" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
                      Item-Wise Product Sales Report
                    </a>
                    <a routerLink="/store-hub/batches" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
                      Perishable Batch &amp; Expiry Alerts
                    </a>
                    <a routerLink="/store-hub/profit-report" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
                      Profit Margin &amp; Dead-Stock Report
                    </a>
                    <a routerLink="/store-hub/daily-auto" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
                      Automatic Daily Order (5:00 PM)
                    </a>
                    <a routerLink="/store-hub/suppliers-audit" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
                      Suppliers, POs &amp; Audit Log
                    </a>
                    <a routerLink="/store-discontinuing" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
                      Discontinuing Clearance Monitor
                    </a>
                  </div>
                }
              </div>
              <a routerLink="/store-team" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
                👥 Team &amp; Roles
              </a>
            }
            <a routerLink="/profile" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
              Profile &amp; Settings
            </a>
          </nav>
        } @else {
          <a
            routerLink="/new-order"
            routerLinkActive="active"
            class="cta-nav"
            (click)="mobileNavOpen.set(false)"
          >
            <span>🛒 Place a New Order</span>
            @if (cart.totalItemsCount() > 0) {
              <span class="pill">{{ cart.totalItemsCount() }}</span>
            }
          </a>

          <nav class="nav-links">
            <a routerLink="/dashboard" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
              Dashboard
            </a>
            <a routerLink="/orders" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
              My Orders
            </a>
            <a routerLink="/analytics" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
              Spending Analytics
            </a>
            <a routerLink="/stores" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
              Stores
            </a>
            <a routerLink="/profile" routerLinkActive="active" (click)="mobileNavOpen.set(false)">
              Profile &amp; Settings
            </a>
          </nav>
        }

        <div class="sidebar-footer">
          @if (auth.currentUser(); as user) {
            <div class="user-chip">
              <div class="user-name">{{ user.full_name }}</div>
              <div class="user-email">{{ user.email }}</div>
            </div>
          }
          <button type="button" class="btn btn-secondary logout-btn" (click)="onLogout()">
            Sign Out
          </button>
        </div>
      </aside>

      <main class="main-content">
        <router-outlet />
      </main>
    </div>
  `,
  styles: [`
    .layout {
      display: flex;
      min-height: 100vh;
    }
    .mobile-header {
      display: none;
      align-items: center;
      justify-content: space-between;
      padding: 0.75rem 1rem;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      position: sticky;
      top: 0;
      z-index: 50;
    }
    .brand-title { font-weight: 700; font-size: 1.05rem; }
    .sidebar {
      width: 260px;
      flex-shrink: 0;
      background: var(--surface);
      border-right: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      padding: 1.25rem 1rem;
      gap: 1.25rem;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0 0.25rem;
    }
    .brand-mark {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: var(--primary);
      color: #fff;
      display: grid;
      place-items: center;
      font-weight: 800;
      font-size: 0.95rem;
    }
    .brand-name { font-weight: 700; font-size: 1.05rem; line-height: 1.2; }
    .brand-sub { font-size: 0.75rem; color: var(--text-muted); }

    .cta-nav {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.8rem 1rem;
      border-radius: var(--radius-sm);
      background: var(--primary);
      color: #fff;
      font-weight: 700;
      font-size: 0.95rem;
      box-shadow: 0 4px 12px rgba(20, 122, 75, 0.22);
      text-decoration: none;
    }
    .cta-nav:hover { background: var(--primary-hover); text-decoration: none; }
    .cta-nav.active { outline: 2px solid #0b57d0; outline-offset: 2px; }
    .pill {
      background: #fff;
      color: var(--primary);
      border-radius: 999px;
      padding: 0.1rem 0.5rem;
      font-size: 0.78rem;
      font-weight: 800;
    }

    .nav-links {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      flex: 1;
    }
    .nav-links a {
      padding: 0.65rem 0.85rem;
      border-radius: var(--radius-sm);
      color: var(--text);
      font-weight: 500;
      font-size: 0.94rem;
      text-decoration: none;
    }
    .nav-links a:hover { background: var(--surface-alt); }
    .nav-links a.active {
      background: var(--primary-soft);
      color: var(--primary);
      font-weight: 700;
    }
    .nav-group { display: flex; flex-direction: column; gap: 0.2rem; }
    .nav-group-toggle {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      border: none;
      background: transparent;
      padding: 0.55rem 0.75rem;
      border-radius: var(--radius-sm);
      color: var(--text);
      font-size: 0.92rem;
      font-weight: 500;
      cursor: pointer;
      text-align: left;
    }
    .nav-group-toggle:hover { background: var(--surface-alt); }
    .chev { font-size: 0.85rem; color: var(--text-muted); }
    .nav-sub-links {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
      padding-left: 1rem;
      border-left: 2px solid var(--border);
      margin-left: 0.65rem;
    }
    .nav-sub-links a {
      font-size: 0.82rem;
      padding: 0.38rem 0.6rem;
    }

    .sidebar-footer {
      border-top: 1px solid var(--border);
      padding-top: 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .user-chip { padding: 0 0.25rem; }
    .user-name { font-weight: 600; font-size: 0.9rem; }
    .user-email { font-size: 0.78rem; color: var(--text-muted); word-break: break-all; }
    .logout-btn { width: 100%; }

    .main-content {
      flex: 1;
      padding: 1.5rem 2rem;
      max-width: 1280px;
      width: 100%;
      margin: 0 auto;
    }

    @media (max-width: 900px) {
      .layout { flex-direction: column; }
      .mobile-header { display: flex; }
      .sidebar {
        display: none;
        width: 100%;
        border-right: none;
        border-bottom: 1px solid var(--border);
      }
      .sidebar.open { display: flex; }
      .main-content { padding: 1rem; }
    }
  `],
})
export class AppShellComponent {
  readonly auth = inject(AuthService);
  readonly cart = inject(DraftCartService);
  readonly mobileNavOpen = signal(false);
  readonly inventoryMenuOpen = signal(false);

  onLogout(): void {
    this.auth.logout().subscribe();
  }
}
