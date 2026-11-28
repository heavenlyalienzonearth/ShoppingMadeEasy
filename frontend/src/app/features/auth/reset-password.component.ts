import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ConfigService } from '../../core/services/config.service';

@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <div class="auth-card card">
        <h1>Choose a new password</h1>
        <p>Enter your reset token and a new password.</p>

        @if (errorMsg()) {
          <div class="alert alert-error" role="alert">{{ errorMsg() }}</div>
        }
        @if (successMsg()) {
          <div class="alert alert-success" role="status">{{ successMsg() }}</div>
        }

        <form [formGroup]="form" (ngSubmit)="submit()">
          <div class="form-group">
            <label for="rp-token">Reset token</label>
            <input id="rp-token" type="text" class="form-control" formControlName="token" />
          </div>

          <div class="form-group">
            <label for="rp-pass">New password</label>
            <input id="rp-pass" type="password" class="form-control" formControlName="new_password" autocomplete="new-password" />
            <small class="hint">
              Minimum {{ config.config()?.auth_password_min_length ?? 12 }} characters with uppercase, lowercase, and a number.
            </small>
          </div>

          <div class="form-group">
            <label for="rp-confirm">Confirm new password</label>
            <input id="rp-confirm" type="password" class="form-control" formControlName="confirm_password" autocomplete="new-password" />
          </div>

          <button type="submit" class="btn btn-primary full-btn" [disabled]="loading() || form.invalid">
            {{ loading() ? 'Updating...' : 'Reset Password' }}
          </button>
        </form>

        <p class="auth-footer">
          <a routerLink="/login">Back to Sign In</a>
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
    .auth-card { width: 100%; max-width: 430px; padding: 2rem; }
    h1 { margin: 0 0 0.4rem; font-size: 1.35rem; }
    p { margin: 0 0 1.25rem; color: var(--text-muted); font-size: 0.92rem; }
    .hint { color: var(--text-muted); font-size: 0.78rem; }
    .full-btn { width: 100%; }
    .auth-footer { text-align: center; margin-top: 1.25rem; margin-bottom: 0; font-size: 0.9rem; }
  `],
})
export class ResetPasswordComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  readonly config = inject(ConfigService);

  readonly loading = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly successMsg = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    token: ['', [Validators.required]],
    new_password: ['', [Validators.required]],
    confirm_password: ['', [Validators.required]],
  });

  ngOnInit(): void {
    const token = this.route.snapshot.queryParamMap.get('token');
    if (token) {
      this.form.patchValue({ token });
    }
  }

  submit(): void {
    const val = this.form.getRawValue();
    if (val.new_password !== val.confirm_password) {
      this.errorMsg.set('Passwords do not match.');
      return;
    }
    this.loading.set(true);
    this.errorMsg.set(null);
    this.auth.resetPassword(val).subscribe({
      next: (res) => {
        this.loading.set(false);
        this.successMsg.set(res.message);
        setTimeout(() => this.router.navigate(['/login']), 1500);
      },
      error: (err) => {
        this.loading.set(false);
        this.errorMsg.set(err?.error?.error?.message || 'Unable to reset password.');
      },
    });
  }
}
