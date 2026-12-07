import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, firstValueFrom, map, of, tap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthTokenResponse, User } from '../models/api.models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  // Access token kept strictly in memory (never localStorage)
  private accessToken: string | null = null;
  readonly currentUser = signal<User | null>(null);
  readonly isAuthenticated = computed(() => this.currentUser() !== null && this.accessToken !== null);
  readonly isSuperAdmin = computed(() => this.currentUser()?.role === 'super_admin');
  readonly isStoreOwnerOrCoOwner = computed(() => {
    const r = this.currentUser()?.role;
    return r === 'store_owner' || r === 'co_owner';
  });
  readonly isStoreOperator = computed(() => {
    const r = this.currentUser()?.role;
    return r === 'store_owner' || r === 'co_owner' || r === 'supervisor';
  });

  getAccessToken(): string | null {
    return this.accessToken;
  }

  private getCsrfCookie(): string {
    const match = document.cookie.match(/(?:^|;\s*)gm_csrf_token=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : '';
  }

  private setSession(res: AuthTokenResponse): void {
    this.accessToken = res.access_token;
    this.currentUser.set(res.user);
  }

  clearSession(): void {
    this.accessToken = null;
    this.currentUser.set(null);
    sessionStorage.removeItem('gm_order_draft');
  }

  async tryRestoreSession(): Promise<void> {
    try {
      await firstValueFrom(this.refreshToken());
    } catch {
      this.clearSession();
    }
  }

  register(payload: {
    full_name: string;
    email: string;
    password: string;
    confirm_password: string;
    accept_terms: boolean;
    timezone?: string;
  }): Observable<User> {
    return this.http.post<User>(`${environment.apiBaseUrl}/auth/register`, payload);
  }

  login(payload: { email: string; password: string; remember_me: boolean }): Observable<AuthTokenResponse> {
    return this.http
      .post<AuthTokenResponse>(`${environment.apiBaseUrl}/auth/login`, payload, {
        withCredentials: true,
      })
      .pipe(tap((res) => this.setSession(res)));
  }

  refreshToken(): Observable<AuthTokenResponse> {
    const csrf = this.getCsrfCookie();
    const headers = csrf ? new HttpHeaders({ 'X-CSRF-Token': csrf }) : new HttpHeaders();
    return this.http
      .post<AuthTokenResponse>(
        `${environment.apiBaseUrl}/auth/refresh`,
        {},
        { headers, withCredentials: true }
      )
      .pipe(
        tap((res) => this.setSession(res)),
        catchError((err) => {
          this.clearSession();
          return throwError(() => err);
        })
      );
  }

  logout(): Observable<void> {
    return this.http
      .post(`${environment.apiBaseUrl}/auth/logout`, {}, { withCredentials: true })
      .pipe(
        catchError(() => of(null)),
        map(() => {
          this.clearSession();
          this.router.navigate(['/login']);
        })
      );
  }

  forgotPassword(email: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`${environment.apiBaseUrl}/auth/forgot-password`, {
      email,
    });
  }

  resetPassword(payload: {
    token: string;
    new_password: string;
    confirm_password: string;
  }): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`${environment.apiBaseUrl}/auth/reset-password`, payload);
  }

  updateProfile(payload: {
    full_name: string;
    timezone?: string;
    phone_number?: string;
    whatsapp_opt_in?: boolean;
  }): Observable<User> {
    return this.http
      .put<User>(`${environment.apiBaseUrl}/auth/me`, payload)
      .pipe(tap((user) => this.currentUser.set(user)));
  }
}
