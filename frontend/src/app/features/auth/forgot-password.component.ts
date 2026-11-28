import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-forgot-password',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <div class="auth-card card">
        <h1>Reset your password</h1>
        <p>Enter your email address and we will send you a password reset link.</p>

        @if (statusMsg()) {
          <div class="alert alert-success" role="status">{{ statusMsg() }}</div>
        }
        @if (errorMsg()) {
          <div class="alert alert-error" role="alert">{{ errorMsg() }}</div>
        }

        <form [formGroup]="form" (ngSubmit)="submit()">
          <div class="form-group">
            <label for="fp-email">Email address</label>
            <input id="fp-email" type="email" class="form-control" formControlName="email" autocomplete="email" />
          </div>
          <button type="submit" class="btn btn-primary full-btn" [disabled]="loading() || form.invalid">
            {{ loading() ? 'Sending...' : 'Send Reset Link' }}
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
    .full-btn { width: 100%; }
    .auth-footer { text-align: center; margin-top: 1.25rem; margin-bottom: 0; font-size: 0.9rem; }
  `],
})
export class ForgotPasswordComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);

  readonly loading = signal(false);
  readonly statusMsg = signal<string | null>(null);
  readonly errorMsg = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
  });

  submit(): void {
    if (this.form.invalid) return;
    this.loading.set(true);
    this.errorMsg.set(null);
    this.auth.forgotPassword(this.form.getRawValue().email).subscribe({
      next: (res) => {
        this.loading.set(false);
        this.statusMsg.set(res.message);
      },
      error: () => {
        this.loading.set(false);
        this.errorMsg.set('Unable to process request right now.');
      },
    });
  }
}
