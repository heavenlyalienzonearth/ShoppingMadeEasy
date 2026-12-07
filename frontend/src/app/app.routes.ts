import { Routes } from '@angular/router';
import {
  authGuard,
  customerGuard,
  guestGuard,
  ownerOnlyGuard,
  storeOwnerGuard,
  superAdminGuard,
} from './core/guards/auth.guard';
import { AppShellComponent } from './shared/layout/app-shell.component';
import { LoginComponent } from './features/auth/login.component';
import { RegisterComponent } from './features/auth/register.component';
import { ForgotPasswordComponent } from './features/auth/forgot-password.component';
import { ResetPasswordComponent } from './features/auth/reset-password.component';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { NewOrderComponent } from './features/new-order/new-order.component';
import { OrdersListComponent } from './features/orders/orders-list.component';
import { OrderDetailComponent } from './features/orders/order-detail.component';
import { AnalyticsComponent } from './features/analytics/analytics.component';
import { StoresComponent } from './features/stores/stores.component';
import { ProfileComponent } from './features/profile/profile.component';
import { DiscontinuingMonitorComponent } from './features/store-owner/discontinuing-monitor.component';
import { StoreOwnerDashboardComponent } from './features/store-owner/store-owner-dashboard.component';
import { StoreOperationsHubComponent } from './features/store-owner/store-operations-hub.component';
import { StoreOrdersGridComponent } from './features/store-owner/store-orders-grid.component';
import { StoreTeamComponent } from './features/store-owner/store-team.component';
import { SuperAdminComponent } from './features/super-admin/super-admin.component';

export const routes: Routes = [
  { path: 'login', component: LoginComponent, canActivate: [guestGuard] },
  { path: 'register', component: RegisterComponent, canActivate: [guestGuard] },
  { path: 'forgot-password', component: ForgotPasswordComponent, canActivate: [guestGuard] },
  { path: 'reset-password', component: ResetPasswordComponent, canActivate: [guestGuard] },
  {
    path: '',
    component: AppShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      { path: 'dashboard', component: DashboardComponent, canActivate: [customerGuard] },
      { path: 'new-order', component: NewOrderComponent, canActivate: [customerGuard] },
      { path: 'orders', component: OrdersListComponent, canActivate: [customerGuard] },
      { path: 'orders/:id', component: OrderDetailComponent, canActivate: [customerGuard] },
      { path: 'analytics', component: AnalyticsComponent, canActivate: [customerGuard] },
      { path: 'stores', component: StoresComponent, canActivate: [customerGuard] },
      { path: 'store-dashboard', component: StoreOwnerDashboardComponent, canActivate: [storeOwnerGuard] },
      { path: 'store-orders-grid', component: StoreOrdersGridComponent, canActivate: [storeOwnerGuard] },
      { path: 'store-hub', pathMatch: 'full', redirectTo: 'store-hub/products' },
      { path: 'store-hub/:tab', component: StoreOperationsHubComponent, canActivate: [ownerOnlyGuard] },
      { path: 'store-discontinuing', component: DiscontinuingMonitorComponent, canActivate: [ownerOnlyGuard] },
      { path: 'store-team', component: StoreTeamComponent, canActivate: [ownerOnlyGuard] },
      { path: 'super-admin', component: SuperAdminComponent, canActivate: [superAdminGuard] },
      { path: 'profile', component: ProfileComponent },
    ],
  },
  { path: '**', redirectTo: 'dashboard' },
];
