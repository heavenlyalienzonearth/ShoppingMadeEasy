import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ConfigService } from '../../core/services/config.service';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <div class="auth-card card">
        <div class="auth-header">
          <span class="brand-mark">GB</span>
          <h1>Join GreenBasket</h1>
          <p>Healthier You. Greener Earth. — Work towards zero-carbon grocery shopping.</p>
        </div>

        @if (errorMsg()) {
          <div class="alert alert-error" role="alert">{{ errorMsg() }}</div>
        }
        @if (successMsg()) {
          <div class="alert alert-success" role="status">{{ successMsg() }}</div>
        }

        <form [formGroup]="form" (ngSubmit)="submit()">
          <div class="form-group">
            <label for="reg-name">Full name</label>
            <input id="reg-name" type="text" class="form-control" formControlName="full_name" autocomplete="name" />
          </div>

          <div class="form-group">
            <label for="reg-email">Email address</label>
            <input id="reg-email" type="email" class="form-control" formControlName="email" autocomplete="email" />
          </div>

          <div class="form-group">
            <label for="reg-password">Password</label>
            <input id="reg-password" type="password" class="form-control" formControlName="password" autocomplete="new-password" />
            <small class="hint">
              Minimum {{ config.config()?.auth_password_min_length ?? 12 }} characters with uppercase, lowercase, and a number.
            </small>
          </div>

          <div class="form-group">
            <label for="reg-confirm">Confirm password</label>
            <input id="reg-confirm" type="password" class="form-control" formControlName="confirm_password" autocomplete="new-password" />
          </div>

          @if (config.config()?.auth_require_terms_acceptance ?? true) {
            <div class="terms-row">
              <label class="checkbox-label">
                <input type="checkbox" formControlName="accept_terms" />
                <span>I accept the Terms of Service and Privacy Policy</span>
              </label>
            </div>
          }

          <button type="submit" class="btn btn-primary full-btn" [disabled]="loading() || form.invalid">
            {{ loading() ? 'Creating account...' : 'Create Account' }}
          </button>
        </form>

        <p class="auth-footer">
          Already have an account? <a routerLink="/login">Sign in</a>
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
    .auth-card { width: 100%; max-width: 450px; padding: 2rem; }
    .auth-header { text-align: center; margin-bottom: 1.5rem; }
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
    h1 { margin: 0 0 0.35rem; font-size: 1.4rem; }
    p { margin: 0; color: var(--text-muted); font-size: 0.92rem; }
    .hint { color: var(--text-muted); font-size: 0.78rem; }
    .terms-row { margin-bottom: 1.15rem; font-size: 0.88rem; }
    .checkbox-label { display: inline-flex; align-items: center; gap: 0.45rem; cursor: pointer; }
    .full-btn { width: 100%; }
    .auth-footer { text-align: center; margin-top: 1.25rem; font-size: 0.9rem; }
  `],
})
export class RegisterComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly config = inject(ConfigService);

  readonly loading = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly successMsg = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    full_name: ['', [Validators.required, Validators.minLength(2)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
    confirm_password: ['', [Validators.required]],
    accept_terms: [false],
  });

  submit(): void {
    const val = this.form.getRawValue();
    if (val.password !== val.confirm_password) {
      this.errorMsg.set('Password and confirmation do not match.');
      return;
    }
    this.loading.set(true);
    this.errorMsg.set(null);
    this.auth.register(val).subscribe({
      next: () => {
        this.loading.set(false);
        this.successMsg.set('Account created! Redirecting to sign in...');
        setTimeout(() => this.router.navigate(['/login']), 1200);
      },
      error: (err) => {
        this.loading.set(false);
        this.errorMsg.set(err?.error?.error?.message || 'Registration failed. Please check your details.');
      },
    });
  }
}
