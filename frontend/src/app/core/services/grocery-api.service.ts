import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  Category,
  DashboardData,
  MonthlySpendingResponse,
  NearbyStoresResponse,
  Order,
  OrderItemInput,
  OrderSummary,
  Store,
  StoreInventoryItem,
} from '../models/api.models';

@Injectable({ providedIn: 'root' })
export class GroceryApiService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiBaseUrl;

  getDashboard(): Observable<DashboardData> {
    return this.http.get<DashboardData>(`${this.base}/dashboard`);
  }

  getStores(search?: string, city?: string): Observable<Store[]> {
    let params = new HttpParams();
    if (search) params = params.set('search', search);
    if (city) params = params.set('city', city);
    return this.http.get<Store[]>(`${this.base}/stores`, { params });
  }

  getStore(storeId: number): Observable<Store> {
    return this.http.get<Store>(`${this.base}/stores/${storeId}`);
  }

  getCategories(): Observable<Category[]> {
    return this.http.get<Category[]>(`${this.base}/categories`);
  }

  getStoreInventory(storeId: number, search?: string, categoryId?: number | null): Observable<StoreInventoryItem[]> {
    let params = new HttpParams();
    if (search) params = params.set('search', search);
    if (categoryId != null) params = params.set('category_id', categoryId);
    return this.http.get<StoreInventoryItem[]>(`${this.base}/stores/${storeId}/inventory`, { params });
  }

  getNearbyStores(productId: number, referenceStoreId: number): Observable<NearbyStoresResponse> {
    const params = new HttpParams().set('reference_store_id', referenceStoreId);
    return this.http.get<NearbyStoresResponse>(`${this.base}/products/${productId}/nearby-stores`, { params });
  }

  listOrders(): Observable<OrderSummary[]> {
    return this.http.get<OrderSummary[]>(`${this.base}/orders`);
  }

  getOrder(orderId: number): Observable<Order> {
    return this.http.get<Order>(`${this.base}/orders/${orderId}`);
  }

  createOrder(payload: {
    store_id: number;
    items: OrderItemInput[];
    fulfillment_type?: 'delivery' | 'pickup';
    travel_mode?: 'standard' | 'walk_or_cycle';
    use_wallet?: boolean;
  }): Observable<Order> {
    return this.http.post<Order>(`${this.base}/orders`, payload);
  }

  updateOrder(
    orderId: number,
    payload: { store_id?: number; items: OrderItemInput[]; status?: string }
  ): Observable<Order> {
    return this.http.put<Order>(`${this.base}/orders/${orderId}`, payload);
  }

  deleteOrder(orderId: number): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.base}/orders/${orderId}`);
  }

  duplicateOrder(orderId: number): Observable<Order> {
    return this.http.post<Order>(`${this.base}/orders/${orderId}/duplicate`, {});
  }

  getMonthlySpending(filters: {
    year?: number | null;
    month?: number | null;
    storeId?: number | null;
  }): Observable<MonthlySpendingResponse> {
    let params = new HttpParams();
    if (filters.year != null) params = params.set('year', filters.year);
    if (filters.month != null) params = params.set('month', filters.month);
    if (filters.storeId != null) params = params.set('store_id', filters.storeId);
    return this.http.get<MonthlySpendingResponse>(`${this.base}/analytics/monthly-spending`, { params });
  }

  getStoreOwnerOrders(): Observable<Order[]> {
    return this.http.get<Order[]>(`${this.base}/store-owner/orders`);
  }

  updateStoreOrderStatus(orderId: number, status: string): Observable<Order> {
    return this.http.patch<Order>(`${this.base}/store-owner/orders/${orderId}/status`, { status });
  }

  updateStoreSettings(pickupRewardPct: number): Observable<Store> {
    return this.http.put<Store>(`${this.base}/store-owner/settings`, {
      pickup_reward_pct: pickupRewardPct,
    });
  }

  verifyGreenTravel(orderId: number, approved: boolean): Observable<Order> {
    return this.http.post<Order>(`${this.base}/store-owner/orders/${orderId}/verify-green-travel`, {
      approved,
    });
  }
}
