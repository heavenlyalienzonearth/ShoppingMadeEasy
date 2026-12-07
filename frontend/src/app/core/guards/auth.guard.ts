import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.isAuthenticated()) {
    return true;
  }
  return router.createUrlTree(['/login']);
};

const OWNER_ROLES = new Set(['store_owner', 'co_owner']);
const STORE_OPERATOR_ROLES = new Set(['store_owner', 'co_owner', 'supervisor']);

export const customerGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }
  const role = auth.currentUser()?.role ?? '';
  if (role === 'super_admin') {
    return router.createUrlTree(['/super-admin']);
  }
  if (STORE_OPERATOR_ROLES.has(role)) {
    return router.createUrlTree(['/store-dashboard']);
  }
  return true;
};

export const storeOwnerGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }
  const role = auth.currentUser()?.role ?? '';
  if (!STORE_OPERATOR_ROLES.has(role)) {
    return router.createUrlTree(['/dashboard']);
  }
  return true;
};

export const ownerOnlyGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }
  const role = auth.currentUser()?.role ?? '';
  if (!OWNER_ROLES.has(role)) {
    return router.createUrlTree([STORE_OPERATOR_ROLES.has(role) ? '/store-dashboard' : '/dashboard']);
  }
  return true;
};

export const superAdminGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }
  if (auth.currentUser()?.role !== 'super_admin') {
    return router.createUrlTree(['/dashboard']);
  }
  return true;
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!auth.isAuthenticated()) {
    return true;
  }
  const role = auth.currentUser()?.role ?? '';
  if (role === 'super_admin') {
    return router.createUrlTree(['/super-admin']);
  }
  if (STORE_OPERATOR_ROLES.has(role)) {
    return router.createUrlTree(['/store-dashboard']);
  }
  return router.createUrlTree(['/dashboard']);
};
