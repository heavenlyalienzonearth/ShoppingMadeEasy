import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  Category,
  DailyReorderQueueResponse,
  DashboardData,
  FavoriteProductItem,
  InventoryBatchItem,
  InventoryUploadResult,
  ItemSalesReportResponse,
  MonthlySpendingResponse,
  NearbyStoresResponse,
  Order,
  OrderItemInput,
  OrderSummary,
  PagedAuditLogsResponse,
  PagedInventoryResponse,
  ProductSearchItem,
  ProductStoreComparison,
  ProfitAndDeadStockReport,
  Store,
  StoreInventoryItem,
  StoreOwnerInventorySummary,
  SupplierPurchaseOrder,
  SupplierRateUploadResult,
  SupplierRecord,
  WhatsAppOrderRequest,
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

  searchProducts(search: string): Observable<ProductSearchItem[]> {
    const params = new HttpParams().set('search', search);
    return this.http.get<ProductSearchItem[]>(`${this.base}/products`, { params });
  }

  compareProductAcrossStores(productId: number): Observable<ProductStoreComparison> {
    return this.http.get<ProductStoreComparison>(`${this.base}/products/${productId}/compare-stores`);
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
    scheduled_delivery_at_utc?: string | null;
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

  deleteStoreOrder(
    orderId: number
  ): Observable<{ deleted_order_id: number; order_reference: string; previous_status: string }> {
    return this.http.delete<{
      deleted_order_id: number;
      order_reference: string;
      previous_status: string;
    }>(`${this.base}/store-owner/orders/${orderId}`);
  }

  bulkDeleteStoreOrders(
    orderIds: number[]
  ): Observable<{ deleted_count: number; deleted_order_ids: number[] }> {
    return this.http.post<{ deleted_count: number; deleted_order_ids: number[] }>(
      `${this.base}/store-owner/orders/bulk-delete`,
      { order_ids: orderIds }
    );
  }

  updateStoreSettings(
    pickupRewardPct: number,
    supplierName?: string,
    supplierEmail?: string | null
  ): Observable<Store> {
    return this.http.put<Store>(`${this.base}/store-owner/settings`, {
      pickup_reward_pct: pickupRewardPct,
      supplier_name: supplierName || null,
      supplier_email: supplierEmail || null,
    });
  }

  toggleDailyItem(
    productId: number,
    isDailyItem: boolean,
    minStockThreshold?: number,
    autoReorderQuantity?: number
  ): Observable<{
    is_daily_item: boolean;
    min_stock_threshold: number;
    auto_reorder_quantity: number;
    queued_for_5pm: boolean;
  }> {
    return this.http.patch<{
      is_daily_item: boolean;
      min_stock_threshold: number;
      auto_reorder_quantity: number;
      queued_for_5pm: boolean;
    }>(
      `${this.base}/store-owner/inventory/${productId}/daily-item`,
      {
        is_daily_item: isDailyItem,
        min_stock_threshold: minStockThreshold ?? null,
        auto_reorder_quantity: autoReorderQuantity ?? null,
      }
    );
  }

  getDailyReorderQueue(): Observable<DailyReorderQueueResponse> {
    return this.http.get<DailyReorderQueueResponse>(`${this.base}/store-owner/daily-reorder-queue`);
  }

  sendDailyReorderNow(): Observable<{ sent: boolean; purchase_order: SupplierPurchaseOrder | null }> {
    return this.http.post<{ sent: boolean; purchase_order: SupplierPurchaseOrder | null }>(
      `${this.base}/store-owner/daily-reorder-queue/send-now`,
      {}
    );
  }

  getSupplierPurchaseOrders(): Observable<SupplierPurchaseOrder[]> {
    return this.http.get<SupplierPurchaseOrder[]>(`${this.base}/store-owner/purchase-orders`);
  }

  advancePurchaseOrderStage(
    purchaseOrderId: number,
    stage: 'confirmed' | 'received' | 'paid',
    paymentType?: string,
    paymentTransactionDetails?: string
  ): Observable<SupplierPurchaseOrder> {
    return this.http.post<SupplierPurchaseOrder>(
      `${this.base}/store-owner/purchase-orders/${purchaseOrderId}/stage`,
      {
        stage,
        ...(paymentType ? { payment_type: paymentType } : {}),
        ...(paymentTransactionDetails ? { payment_transaction_details: paymentTransactionDetails } : {}),
      }
    );
  }

  deletePurchaseOrder(
    purchaseOrderId: number,
    mode: 'soft' | 'hard'
  ): Observable<{ deleted: boolean; mode: string; purchase_order_id: number }> {
    return this.http.delete<{ deleted: boolean; mode: string; purchase_order_id: number }>(
      `${this.base}/store-owner/purchase-orders/${purchaseOrderId}`,
      { params: new HttpParams().set('mode', mode) }
    );
  }

  getWhatsAppRequests(): Observable<WhatsAppOrderRequest[]> {
    return this.http.get<WhatsAppOrderRequest[]>(`${this.base}/store-owner/whatsapp-requests`);
  }

  simulateWhatsAppRequest(payload: {
    sender_phone: string;
    sender_name?: string;
    sender_address?: string;
    raw_text: string;
  }): Observable<WhatsAppOrderRequest> {
    return this.http.post<WhatsAppOrderRequest>(
      `${this.base}/store-owner/whatsapp-requests/simulate`,
      payload
    );
  }

  acceptWhatsAppRequest(
    requestId: number
  ): Observable<{ whatsapp_request: WhatsAppOrderRequest; order_id: number; order_reference: string }> {
    return this.http.post<{ whatsapp_request: WhatsAppOrderRequest; order_id: number; order_reference: string }>(
      `${this.base}/store-owner/whatsapp-requests/${requestId}/accept`,
      {}
    );
  }

  cancelWhatsAppRequest(requestId: number, reason: string): Observable<WhatsAppOrderRequest> {
    return this.http.post<WhatsAppOrderRequest>(
      `${this.base}/store-owner/whatsapp-requests/${requestId}/cancel`,
      { reason }
    );
  }

  getLastOrder(): Observable<Order> {
    return this.http.get<Order>(`${this.base}/orders/last`);
  }

  getFavorites(): Observable<FavoriteProductItem[]> {
    return this.http.get<FavoriteProductItem[]>(`${this.base}/favorites`);
  }

  addFavorite(productId: number): Observable<{ favorited: boolean; product_id: number }> {
    return this.http.post<{ favorited: boolean; product_id: number }>(`${this.base}/favorites/${productId}`, {});
  }

  removeFavorite(productId: number): Observable<{ favorited: boolean; product_id: number }> {
    return this.http.delete<{ favorited: boolean; product_id: number }>(`${this.base}/favorites/${productId}`);
  }

  getItemSalesReport(period: 'today' | '7d' | '30d' | 'all' = 'all'): Observable<ItemSalesReportResponse> {
    return this.http.get<ItemSalesReportResponse>(`${this.base}/store-owner/reports/item-sales`, {
      params: new HttpParams().set('period', period),
    });
  }

  downloadItemSalesPdf(period: 'today' | '7d' | '30d' | 'all' = 'all'): Observable<Blob> {
    return this.http.get(`${this.base}/store-owner/reports/item-sales/pdf`, {
      params: new HttpParams().set('period', period),
      responseType: 'blob',
    });
  }

  downloadItemSalesExcel(period: 'today' | '7d' | '30d' | 'all' = 'all'): Observable<Blob> {
    return this.http.get(`${this.base}/store-owner/reports/item-sales/excel`, {
      params: new HttpParams().set('period', period),
      responseType: 'blob',
    });
  }

  downloadCustomerTaxInvoicePdf(orderId: number): Observable<Blob> {
    return this.http.get(`${this.base}/orders/${orderId}/tax-invoice`, {
      responseType: 'blob',
    });
  }

  getStoreInventoryPaged(
    storeId: number,
    page = 1,
    pageSize = 24,
    search?: string,
    categoryId?: number | null
  ): Observable<PagedInventoryResponse> {
    let params = new HttpParams().set('page', page).set('page_size', pageSize);
    if (search?.trim()) params = params.set('search', search.trim());
    if (categoryId != null) params = params.set('category_id', categoryId);
    return this.http.get<PagedInventoryResponse>(`${this.base}/stores/${storeId}/inventory/paged`, { params });
  }

  getStoreOwnerInventoryPaged(
    page = 1,
    pageSize = 25,
    search?: string,
    filterMode: 'all' | 'daily' | 'low' = 'all'
  ): Observable<PagedInventoryResponse> {
    let params = new HttpParams()
      .set('page', page)
      .set('page_size', pageSize)
      .set('filter_mode', filterMode);
    if (search?.trim()) params = params.set('search', search.trim());
    return this.http.get<PagedInventoryResponse>(`${this.base}/store-owner/inventory/paged`, { params });
  }

  getExpiringBatches(days = 5): Observable<InventoryBatchItem[]> {
    return this.http.get<InventoryBatchItem[]>(`${this.base}/store-owner/batches/expiring`, {
      params: new HttpParams().set('days', days),
    });
  }

  createBatch(payload: {
    product_id: number;
    batch_number: string;
    quantity: number;
    expiry_date_utc: string;
  }): Observable<InventoryBatchItem> {
    return this.http.post<InventoryBatchItem>(`${this.base}/store-owner/batches`, payload);
  }

  discountBatch(batchId: number, discountPct = 20): Observable<InventoryBatchItem> {
    return this.http.post<InventoryBatchItem>(`${this.base}/store-owner/batches/${batchId}/discount`, {
      discount_pct: discountPct,
    });
  }

  returnBatch(batchId: number): Observable<InventoryBatchItem> {
    return this.http.post<InventoryBatchItem>(`${this.base}/store-owner/batches/${batchId}/return`, {});
  }

  getProfitAndDeadStockReport(days = 30): Observable<ProfitAndDeadStockReport> {
    return this.http.get<ProfitAndDeadStockReport>(`${this.base}/store-owner/reports/profit-and-dead-stock`, {
      params: new HttpParams().set('days', days),
    });
  }

  getAuditLogs(page = 1, pageSize = 20): Observable<PagedAuditLogsResponse> {
    return this.http.get<PagedAuditLogsResponse>(`${this.base}/store-owner/audit-logs`, {
      params: new HttpParams().set('page', page).set('page_size', pageSize),
    });
  }

  verifyGreenTravel(orderId: number, approved: boolean): Observable<Order> {
    return this.http.post<Order>(`${this.base}/store-owner/orders/${orderId}/verify-green-travel`, {
      approved,
    });
  }

  getStoreOwnerInventory(threshold?: number): Observable<StoreOwnerInventorySummary> {
    let params = new HttpParams();
    if (threshold != null) params = params.set('threshold', threshold);
    return this.http.get<StoreOwnerInventorySummary>(`${this.base}/store-owner/inventory`, { params });
  }

  downloadSupplierInvoicePdf(
    supplierName: string,
    items: { product_id: number; order_quantity: number }[]
  ): Observable<Blob> {
    return this.http.post(
      `${this.base}/store-owner/supplier-invoice`,
      { supplier_name: supplierName, items },
      { responseType: 'blob' }
    );
  }

  downloadExcelTemplate(): Observable<Blob> {
    return this.http.get(`${this.base}/store-owner/inventory/excel-template`, {
      responseType: 'blob',
    });
  }

  uploadInventoryExcel(file: File): Observable<InventoryUploadResult> {
    const form = new FormData();
    form.append('file', file);
    return this.http.post<InventoryUploadResult>(`${this.base}/store-owner/inventory/upload-excel`, form);
  }

  uploadInventoryPdf(file: File): Observable<InventoryUploadResult> {
    const form = new FormData();
    form.append('file', file);
    return this.http.post<InventoryUploadResult>(`${this.base}/store-owner/inventory/upload-pdf`, form);
  }

  getStoreSuppliers(): Observable<SupplierRecord[]> {
    return this.http.get<SupplierRecord[]>(`${this.base}/store-owner/suppliers`);
  }

  createStoreSupplier(payload: {
    supplier_name: string;
    email: string;
    contact_number: string;
  }): Observable<SupplierRecord> {
    return this.http.post<SupplierRecord>(`${this.base}/store-owner/suppliers`, payload);
  }

  downloadRateChartTemplate(): Observable<Blob> {
    return this.http.get(`${this.base}/store-owner/suppliers/rate-chart-template`, {
      responseType: 'blob',
    });
  }

  uploadSupplierRateChart(supplierId: number, file: File): Observable<SupplierRateUploadResult> {
    const form = new FormData();
    form.append('file', file);
    return this.http.post<SupplierRateUploadResult>(
      `${this.base}/store-owner/suppliers/${supplierId}/upload-rate-chart`,
      form
    );
  }

  setSupplierPromiseDate(
    supplierId: number,
    promisedDateUtc: string,
    comment: string
  ): Observable<SupplierRecord> {
    return this.http.post<SupplierRecord>(
      `${this.base}/store-owner/suppliers/${supplierId}/promise-date`,
      { promised_date_utc: promisedDateUtc, comment }
    );
  }

  syncSupplierEmails(): Observable<{ imap_enabled: boolean; synced_suppliers?: number; message?: string }> {
    return this.http.post<{ imap_enabled: boolean; synced_suppliers?: number; message?: string }>(
      `${this.base}/store-owner/suppliers/sync-emails`,
      {}
    );
  }

  // --- Store Owner Team Management (Owner & Co-Owner only) ---
  getStoreTeam(): Observable<any[]> {
    return this.http.get<any[]>(`${this.base}/store-owner/team`);
  }

  addStoreTeamMember(payload: {
    full_name: string;
    email: string;
    password: string;
    role: string;
    phone_number?: string | null;
    co_owner_relationship?: string | null;
    age_confirmed_18_plus?: boolean;
  }): Observable<any> {
    return this.http.post<any>(`${this.base}/store-owner/team`, payload);
  }

  updateStoreTeamMember(
    userId: number,
    payload: {
      full_name?: string;
      role?: string;
      phone_number?: string | null;
      co_owner_relationship?: string | null;
      age_confirmed_18_plus?: boolean;
      is_active?: boolean;
      password?: string | null;
    }
  ): Observable<any> {
    return this.http.patch<any>(`${this.base}/store-owner/team/${userId}`, payload);
  }

  deleteStoreTeamMember(userId: number): Observable<{ deleted_user_id: number; role: string }> {
    return this.http.delete<{ deleted_user_id: number; role: string }>(
      `${this.base}/store-owner/team/${userId}`
    );
  }

  transferSupervisorRole(fromUserId: number, toUserId: number): Observable<any> {
    return this.http.post<any>(`${this.base}/store-owner/team/transfer-supervisor`, {
      from_user_id: fromUserId,
      to_user_id: toUserId,
    });
  }

  // --- SuperAdmin Store & Owner Onboarding ---
  getSuperAdminStores(): Observable<any[]> {
    return this.http.get<any[]>(`${this.base}/super-admin/stores`);
  }

  createSuperAdminStore(payload: {
    store_name: string;
    address: string;
    area: string;
    city: string;
    opening_hours?: string | null;
    gstin?: string | null;
    whatsapp_number?: string | null;
    pickup_reward_pct?: number;
    owner_full_name?: string | null;
    owner_email?: string | null;
    owner_password?: string | null;
    owner_phone?: string | null;
  }): Observable<any> {
    return this.http.post<any>(`${this.base}/super-admin/stores`, payload);
  }

  addStoreOwnerBySuperAdmin(
    storeId: number,
    payload: { full_name: string; email: string; password: string; phone_number?: string | null }
  ): Observable<any> {
    return this.http.post<any>(`${this.base}/super-admin/stores/${storeId}/owners`, payload);
  }

  removeStoreOwnerBySuperAdmin(storeId: number, userId: number): Observable<any> {
    return this.http.delete<any>(`${this.base}/super-admin/stores/${storeId}/owners/${userId}`);
  }

  // --- Discontinuing Products Clearance & Deletion ---
  getDiscontinuingProducts(): Observable<any[]> {
    return this.http.get<any[]>(`${this.base}/store-owner/discontinuing-products`);
  }

  updateDiscontinuingProduct(
    productId: number,
    isDiscontinuing: boolean,
    discountPct: number
  ): Observable<any> {
    return this.http.patch<any>(`${this.base}/store-owner/discontinuing-products/${productId}`, {
      is_discontinuing: isDiscontinuing,
      discount_pct: discountPct,
    });
  }

  purgeDiscontinuedProduct(productId: number): Observable<any> {
    return this.http.delete<any>(`${this.base}/store-owner/discontinuing-products/${productId}`);
  }

  downloadPurchaseOrderExcel(purchaseOrderId: number): Observable<Blob> {
    return this.http.get(
      `${this.base}/store-owner/purchase-orders/${purchaseOrderId}/export-excel`,
      { responseType: 'blob' }
    );
  }

  downloadDailyClosingPnlExcel(reportDate?: string): Observable<Blob> {
    const query = reportDate ? `?report_date=${encodeURIComponent(reportDate)}` : '';
    return this.http.get(
      `${this.base}/store-owner/reports/daily-closing-pnl/excel${query}`,
      { responseType: 'blob' }
    );
  }
}
