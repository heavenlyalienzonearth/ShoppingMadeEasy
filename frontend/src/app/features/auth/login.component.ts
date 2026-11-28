import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { StoreSoundService } from '../../core/services/store-sound.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <div class="auth-card card">
        <div class="auth-header">
          <span class="brand-mark">GB</span>
          <div class="eco-kicker">YOUR HEALTH. OUR PLANET. ONE BETTER CHOICE.</div>
          <h1>Sign in to GreenBasket</h1>
          <div class="tagline">Healthier You. Greener Earth.</div>
          <div class="flashy-promise">
            Healthy groceries with a lower environmental impact · Better food choices, less waste, responsible delivery.
          </div>
        </div>

        <div class="role-tabs" role="tablist" aria-label="Account type">
          <button
            type="button"
            role="tab"
            class="role-tab"
            [class.active]="loginMode() === 'customer'"
            [attr.aria-selected]="loginMode() === 'customer'"
            (click)="loginMode.set('customer')"
          >
            Customer
          </button>
          <button
            type="button"
            role="tab"
            class="role-tab"
            [class.active]="loginMode() === 'store_owner'"
            [attr.aria-selected]="loginMode() === 'store_owner'"
            (click)="loginMode.set('store_owner')"
          >
            Store Owner
          </button>
        </div>

        @if (loginMode() === 'store_owner') {
          <div class="alert alert-info owner-hint">
            Sign in with your Store Owner account to receive live incoming order alerts with buzz notifications.
          </div>
        }

        @if (errorMsg()) {
          <div class="alert alert-error" role="alert">{{ errorMsg() }}</div>
        }

        <form [formGroup]="form" (ngSubmit)="submit()">
          <div class="form-group">
            <label for="login-email">Email address</label>
            <input id="login-email" type="email" class="form-control" formControlName="email" autocomplete="email" />
          </div>

          <div class="form-group">
            <label for="login-password">Password</label>
            <input id="login-password" type="password" class="form-control" formControlName="password" autocomplete="current-password" />
          </div>

          <div class="row-between">
            <label class="checkbox-label">
              <input type="checkbox" formControlName="remember_me" />
              <span>Remember me</span>
            </label>
            <a routerLink="/forgot-password">Forgot password?</a>
          </div>

          <button type="submit" class="btn btn-primary full-btn" [disabled]="loading() || form.invalid">
            {{ loading() ? 'Signing in...' : (loginMode() === 'store_owner' ? 'Sign In as Store Owner' : 'Sign In') }}
          </button>
        </form>

        <p class="auth-footer">
          New customer? <a routerLink="/register">Create an account</a>
        </p>
      </div>
    </div>
  `,
  styles: [`
    .auth-page {
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 1.5rem;
      background: linear-gradient(135deg, #eef6f1 0%, #f8faf9 100%);
    }
    .auth-card { width: 100%; max-width: 440px; padding: 2rem; }
    .auth-header { text-align: center; margin-bottom: 1.25rem; }
    .brand-mark {
      display: inline-grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border-radius: 12px;
      background: var(--primary);
      color: #fff;
      font-weight: 800;
      margin-bottom: 0.75rem;
    }
    h1 { margin: 0 0 0.25rem; font-size: 1.4rem; }
    .tagline { font-weight: 700; font-size: 0.95rem; color: var(--primary); margin-bottom: 0.55rem; }
    .flashy-promise {
      padding: 0.55rem 0.85rem;
      border-radius: 10px;
      background: linear-gradient(90deg, #0f7a48, #1fa463, #e07a22, #0f7a48);
      background-size: 250% 100%;
      animation: ecoShimmer 6s ease infinite;
      color: #ffffff;
      font-weight: 700;
      font-size: 0.83rem;
      line-height: 1.4;
      box-shadow: 0 4px 14px rgba(20, 122, 75, 0.24);
    }
    @keyframes ecoShimmer {
      0% { background-position: 0% 50%; }
      50% { background-position: 100% 50%; }
      100% { background-position: 0% 50%; }
    }
    p { margin: 0; color: var(--text-muted); font-size: 0.9rem; }
    .eco-kicker {
      font-size: 0.74rem;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: var(--primary);
      margin-bottom: 0.45rem;
    }
    .role-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.4rem;
      background: var(--surface-alt);
      padding: 0.3rem;
      border-radius: var(--radius-sm);
      margin-bottom: 1rem;
    }
    .role-tab {
      border: none;
      background: transparent;
      padding: 0.5rem 0.75rem;
      border-radius: 6px;
      font-weight: 600;
      font-size: 0.9rem;
      color: var(--text-muted);
      cursor: pointer;
    }
    .role-tab.active {
      background: var(--surface);
      color: var(--primary);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);
    }
    .owner-hint { font-size: 0.84rem; margin-bottom: 1rem; }
    .row-between {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1.25rem;
      font-size: 0.88rem;
    }
    .checkbox-label { display: inline-flex; align-items: center; gap: 0.45rem; cursor: pointer; }
    .full-btn { width: 100%; }
    .auth-footer { text-align: center; margin-top: 1.25rem; font-size: 0.9rem; }
  `],
})
export class LoginComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly sound = inject(StoreSoundService);
  private readonly router = inject(Router);

  readonly loginMode = signal<'customer' | 'store_owner'>('customer');
  readonly loading = signal(false);
  readonly errorMsg = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
    remember_me: [false],
  });

  submit(): void {
    if (this.form.invalid) return;
    // Unlock Web Audio API on user login gesture so store owner buzz alerts play immediately
    void this.sound.unlock();

    this.loading.set(true);
    this.errorMsg.set(null);
    this.auth.login(this.form.getRawValue()).subscribe({
      next: (res) => {
        this.loading.set(false);
        if (res.user.role === 'store_owner') {
          this.router.navigate(['/store-dashboard']);
        } else {
          this.router.navigate(['/dashboard']);
        }
      },
      error: (err) => {
        this.loading.set(false);
        this.errorMsg.set(err?.error?.error?.message || 'Unable to sign in. Please check your credentials.');
      },
    });
  }
}
