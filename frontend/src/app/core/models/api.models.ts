export interface PublicConfig {
  app_name: string;
  default_timezone: string;
  order_currency: string;
  order_allow_edit: boolean;
  order_allow_delete: boolean;
  order_delete_mode: string;
  order_tax_rate: number;
  order_edit_cutoff_hours: number;
  nearby_store_search_enabled: boolean;
  nearby_store_search_radius_km: number;
  store_distance_unit: string;
  auth_password_min_length: number;
  auth_require_terms_acceptance: boolean;
  wallet_pickup_min_pct: number;
  wallet_pickup_max_pct: number;
  wallet_green_travel_bonus_pct: number;
  sample_inventory_notice: string;
}

export interface User {
  user_id: number;
  full_name: string;
  email: string;
  role: string;
  store_id: number | null;
  co_owner_relationship?: string | null;
  age_confirmed_18_plus?: boolean;
  store_name?: string | null;
  store_pickup_reward_pct?: number | null;
  store_supplier_name?: string | null;
  store_supplier_email?: string | null;
  phone_number?: string | null;
  whatsapp_opt_in?: boolean;
  wallet_balance: number;
  timezone: string;
  is_active: boolean;
  created_at_utc: string;
}

export interface AuthTokenResponse {
  access_token: string;
  token_type: string;
  expires_in_seconds: number;
  user: User;
}

export interface Store {
  store_id: number;
  store_name: string;
  address: string;
  area: string;
  city: string;
  opening_hours: string | null;
  description: string | null;
  latitude: number | null;
  longitude: number | null;
  pickup_reward_pct: number;
  supplier_name?: string;
  supplier_email?: string | null;
  is_active: boolean;
}

export interface Category {
  category_id: number;
  category_name: string;
  description: string | null;
}

export interface StoreInventoryItem {
  store_inventory_id: number;
  store_id: number;
  product_id: number;
  product_name: string;
  product_type: string;
  brand_name: string;
  description: string | null;
  category_id: number;
  category_name: string;
  unit_of_measure: string;
  image_reference: string | null;
  available_quantity: number;
  unit_price: number;
  is_available: boolean;
  is_seasonal?: boolean;
  is_daily_item?: boolean;
  min_stock_threshold?: number;
  auto_reorder_quantity?: number;
  currency_code: string;
}

export interface DailyReorderQueueItem {
  product_id: number;
  product_name: string;
  product_type?: string;
  brand_name?: string;
  category_name?: string;
  unit_of_measure: string;
  available_quantity: number;
  min_stock_threshold: number;
  reorder_quantity: number;
  unit_price: number;
  currency_code: string;
}

export interface DailyReorderQueueResponse {
  store_id: number;
  schedule_time: string;
  timezone: string;
  schedule_enabled: boolean;
  queued_count: number;
  items: DailyReorderQueueItem[];
}

export type PoPaymentType = 'GPay' | 'Cheque' | 'Card' | 'Bank Pay';

export interface SupplierPurchaseOrder {
  purchase_order_id: number;
  invoice_reference: string;
  store_id: number;
  supplier_name: string;
  supplier_email: string;
  status: 'email_sent' | 'confirmed' | 'received' | 'paid';
  currency_code: string;
  total_amount: number;
  is_auto_generated: boolean;
  email_sent_at_utc: string | null;
  confirmed_at_utc: string | null;
  received_at_utc: string | null;
  payment_sent_at_utc: string | null;
  payment_type: PoPaymentType | null;
  payment_transaction_details: string | null;
  created_at_utc: string;
  items: {
    product_id: number;
    product_name: string;
    unit_of_measure: string;
    order_quantity: number;
    unit_price: number;
    line_total: number;
  }[];
}

export interface SupplierProductRateItem {
  supplier_rate_id: number;
  product_id: number;
  product_name: string;
  unit_of_measure: string;
  supplier_unit_price: number;
  previous_unit_price: number | null;
  price_change_pct: number | null;
  is_available: boolean;
  last_updated_at_utc: string;
}

export interface SupplierRecord {
  supplier_id: number;
  store_id: number;
  supplier_name: string;
  email: string;
  contact_number: string;
  last_rate_chart_uploaded_at_utc: string | null;
  promised_next_email_date_utc: string | null;
  owner_comment: string | null;
  next_expected_email_at_utc: string;
  is_overdue: boolean;
  overdue_reason: string | null;
  currency_code: string;
  rate_chart: SupplierProductRateItem[];
}

export interface SupplierRateUploadResult {
  supplier_id: number;
  supplier_name: string;
  uploaded_at_utc: string;
  price_increased: number;
  price_decreased: number;
  unchanged: number;
  newly_added: number;
  discontinued: number;
}

export interface ProductSearchItem {
  product_id: number;
  product_name: string;
  description: string | null;
  category_id: number;
  category_name: string;
  unit_of_measure: string;
  image_reference: string | null;
  is_seasonal?: boolean;
  is_active: boolean;
}

export interface StorePriceComparisonItem {
  store_id: number;
  store_name: string;
  area: string;
  city: string;
  address: string;
  unit_price: number;
  currency_code: string;
  available_quantity: number;
  is_available: boolean;
  pickup_reward_pct: number;
  is_best_price: boolean;
}

export interface ProductStoreComparison {
  product_id: number;
  product_name: string;
  unit_of_measure: string;
  category_name: string;
  stores: StorePriceComparisonItem[];
}

export interface LowStockProductItem extends StoreInventoryItem {
  recommended_order_qty: number;
}

export interface StoreOwnerInventorySummary {
  store_id: number;
  low_stock_threshold: number;
  default_restock_quantity: number;
  total_products_count: number;
  low_stock_count: number;
  available_products: StoreInventoryItem[];
  low_stock_products: LowStockProductItem[];
}

export interface InventoryUploadResult {
  refilled_count: number;
  created_count: number;
  total_processed: number;
  currency_code: string;
  items: {
    product_name: string;
    quantity_added: number;
    unit_price: number;
    is_seasonal: boolean;
    action: 'refilled' | 'created';
  }[];
}

export interface NearbyStoreSuggestion {
  store_id: number;
  store_name: string;
  address: string;
  area: string;
  city: string;
  opening_hours: string | null;
  distance_value: number;
  distance_unit: string;
  is_distance_estimate: boolean;
  available_quantity: number;
  unit_price: number;
  currency_code: string;
}

export interface NearbyStoresResponse {
  product_id: number;
  product_name: string;
  reference_store_id: number | null;
  search_enabled: boolean;
  max_radius_km: number;
  distance_unit: string;
  inventory_disclaimer: string;
  suggestions: NearbyStoreSuggestion[];
}

export interface OrderItemInput {
  product_id: number;
  quantity: number;
  notes?: string | null;
}

export interface OrderItem {
  order_item_id: number;
  product_id: number;
  product_name_snapshot: string;
  unit_of_measure_snapshot: string;
  quantity: number;
  unit_price_snapshot: number;
  hsn_code_snapshot?: string;
  gst_rate_pct_snapshot?: number;
  cgst_amount?: number;
  sgst_amount?: number;
  line_total: number;
  notes: string | null;
}

export interface Order {
  order_id: number;
  order_reference: string;
  user_id: number;
  store_id: number;
  store_name: string;
  store_gstin?: string | null;
  status: string;
  currency_code: string;
  subtotal: number;
  discount_total: number;
  tax_total: number;
  cgst_total?: number;
  sgst_total?: number;
  grand_total: number;
  fulfillment_type: 'delivery' | 'pickup';
  travel_mode: 'standard' | 'walk_or_cycle';
  pickup_reward_pct_snapshot: number;
  pickup_reward_amount: number;
  green_bonus_pct_snapshot: number;
  green_bonus_amount: number;
  green_bonus_status: 'none' | 'pending_verification' | 'verified' | 'rejected';
  wallet_amount_used: number;
  scheduled_delivery_at_utc?: string | null;
  is_editable_now?: boolean;
  store_pickup_reward_pct?: number;
  item_count: number;
  created_at_utc: string;
  updated_at_utc: string;
  items: OrderItem[];
}

export interface OrderSummary {
  order_id: number;
  order_reference: string;
  store_id: number;
  store_name: string;
  status: string;
  currency_code: string;
  grand_total: number;
  fulfillment_type: 'delivery' | 'pickup';
  travel_mode: 'standard' | 'walk_or_cycle';
  pickup_reward_amount: number;
  green_bonus_amount: number;
  green_bonus_status: 'none' | 'pending_verification' | 'verified' | 'rejected';
  wallet_amount_used: number;
  scheduled_delivery_at_utc?: string | null;
  is_editable_now?: boolean;
  store_pickup_reward_pct?: number;
  item_count: number;
  created_at_utc: string;
  updated_at_utc: string;
}

export interface SpendingOverview {
  currency_code: string;
  timezone: string;
  current_month_label: string;
  current_month_spend: number;
  current_month_orders: number;
  previous_month_label: string;
  previous_month_spend: number;
  previous_month_orders: number;
  month_over_month_change_pct: number | null;
  average_order_value: number;
  total_order_count: number;
}

export interface DashboardData {
  user_full_name: string;
  timezone: string;
  server_utc_time: string;
  wallet_balance: number;
  total_pickup_savings: number;
  recent_orders: OrderSummary[];
  spending_overview: SpendingOverview;
}

export interface MonthlySpendingPoint {
  year: number;
  month: number;
  month_label: string;
  total_spend: number;
  order_count: number;
  average_order_value: number;
}

export interface CategorySpendingItem {
  category_name: string;
  total_spend: number;
  item_count: number;
}

export interface OrderSpendingItem {
  order_id: number;
  order_reference: string;
  store_id: number;
  store_name: string;
  status: string;
  currency_code: string;
  subtotal: number;
  tax_total: number;
  grand_total: number;
  item_count: number;
  created_at_utc: string;
}

export interface MonthlySpendingResponse {
  currency_code: string;
  timezone: string;
  excludes_cancelled: boolean;
  selected_year: number;
  selected_month: number;
  current_month_spend: number;
  previous_month_spend: number;
  month_over_month_change_pct: number | null;
  selected_month_order_count: number;
  selected_month_average_order_value: number;
  monthly_breakdown: MonthlySpendingPoint[];
  category_breakdown: CategorySpendingItem[];
  orders: OrderSpendingItem[];
}

export interface WhatsAppParsedItem {
  raw_line: string;
  item_name: string;
  quantity: number;
  unit: string;
  matched_product_id: number | null;
  matched_product_name: string | null;
  matched_brand: string | null;
  matched_unit: string | null;
  unit_price: number | null;
  available_quantity: number;
  is_available: boolean;
  match_status: 'available' | 'out_of_stock' | 'not_in_catalog';
  line_total: number;
}

export interface WhatsAppOrderRequest {
  whatsapp_request_id: number;
  request_reference: string;
  store_id: number;
  user_id: number | null;
  order_id: number | null;
  sender_name: string | null;
  sender_phone: string;
  sender_address: string | null;
  store_whatsapp_number: string | null;
  whatsapp_message_id: string | null;
  raw_message_text: string;
  parsed_items: WhatsAppParsedItem[];
  all_items_available: boolean;
  unavailable_items_count: number;
  status: 'received' | 'accepted' | 'preparing' | 'ready' | 'completed' | 'cancelled';
  cancellation_reason: string | null;
  cancelled_by: string | null;
  cancelled_at_utc: string | null;
  received_at_utc: string | null;
  accepted_at_utc: string | null;
}

export interface FavoriteProductItem {
  favorite_id: number;
  product_id: number;
  product_name: string;
  product_type: string;
  brand_name: string;
  unit_of_measure: string;
  category_name: string;
  created_at_utc: string;
}

export interface ItemSalesReportItem {
  rank: number;
  product_id: number;
  product_name: string;
  product_type: string;
  brand_name: string;
  unit_of_measure: string;
  total_quantity_sold: number;
  order_count: number;
  total_revenue: number;
  revenue_share_pct: number;
  color_tier: 'top' | 'mid' | 'low';
  tier_label: string;
  hex_color: string;
}

export interface ItemSalesReportResponse {
  store_id: number;
  store_name: string;
  period: string;
  period_label: string;
  currency_code: string;
  generated_at_local: string;
  total_distinct_items: number;
  total_units_sold: number;
  total_revenue: number;
  items: ItemSalesReportItem[];
}

export interface InventoryBatchItem {
  batch_id: number;
  store_id: number;
  product_id: number;
  product_name: string;
  product_type: string;
  brand_name: string;
  unit_of_measure: string;
  batch_number: string;
  quantity: number;
  remaining_quantity: number;
  expiry_date_utc: string;
  days_until_expiry: number;
  is_expired: boolean;
  status: string;
  discount_pct: number;
  created_at_utc: string;
}

export interface ProfitMarginItem {
  product_id: number;
  product_name: string;
  product_type: string;
  brand_name: string;
  unit_of_measure: string;
  selling_price: number;
  supplier_cost: number;
  unit_profit: number;
  margin_pct: number;
  units_sold: number;
  realized_profit: number;
  available_quantity: number;
}

export interface DeadStockItem extends ProfitMarginItem {
  tied_up_capital: number;
}

export interface WastageItem {
  batch_id: number;
  product_id: number;
  product_name: string;
  brand_name: string;
  unit_of_measure: string;
  batch_number: string;
  remaining_quantity: number;
  unit_cost: number;
  wastage_cost: number;
  status: string;
  expiry_date_utc: string;
}

export interface ProfitAndDeadStockReport {
  store_id: number;
  days: number;
  currency_code: string;
  total_realized_profit: number;
  dead_stock_count: number;
  dead_stock_capital: number;
  wastage_units: number;
  wastage_cost: number;
  margin_items: ProfitMarginItem[];
  dead_stock_items: DeadStockItem[];
  wastage_items?: WastageItem[];
}

export interface ActivityAuditLogItem {
  audit_log_id: number;
  user_name: string;
  user_email: string;
  action_type: string;
  entity_type: string;
  entity_id: string | null;
  details: string;
  created_at_utc: string;
}

export interface PagedAuditLogsResponse {
  total: number;
  page: number;
  page_size: number;
  has_more: boolean;
  items: ActivityAuditLogItem[];
}

export interface PagedInventoryResponse {
  total: number;
  page: number;
  page_size: number;
  has_more: boolean;
  items: StoreInventoryItem[];
}
