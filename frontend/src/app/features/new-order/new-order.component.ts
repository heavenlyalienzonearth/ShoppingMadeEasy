import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  Category,
  NearbyStoreSuggestion,
  NearbyStoresResponse,
  Store,
  StoreInventoryItem,
} from '../../core/models/api.models';
import { AuthService } from '../../core/services/auth.service';
import { ConfigService } from '../../core/services/config.service';
import { DraftCartService } from '../../core/services/draft-cart.service';
import { GroceryApiService } from '../../core/services/grocery-api.service';

interface ProductGroup {
  key: string;
  product_type: string;
  product_name: string;
  category_name: string;
  variants: StoreInventoryItem[];
  brands: string[];
}

@Component({
  selector: 'app-new-order',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>Place a New Order</h1>
          <p class="subtitle">Select a store, add groceries, and review nearby alternatives if anything is out of stock.</p>
        </div>
        @if (cart.selectedStore(); as s) {
          <div class="selected-store-pill">
            <span>Store: <strong>{{ s.store_name }}</strong> ({{ s.area }})</span>
            <button type="button" class="btn btn-secondary btn-sm" (click)="changingStore.set(!changingStore())">
              {{ changingStore() ? 'Close' : 'Change Store' }}
            </button>
          </div>
        }
      </div>

      @if (config.config()?.sample_inventory_notice; as notice) {
        <div class="alert alert-info">{{ notice }}</div>
      }

      @if (errorMsg()) {
        <div class="alert alert-error" role="alert">{{ errorMsg() }}</div>
      }

      @if (!cart.selectedStore() || changingStore()) {
        <section class="card store-picker">
          <h2>1. Choose a Store</h2>
          <div class="search-row">
            <label for="store-search" class="sr-only">Search stores</label>
            <input
              id="store-search"
              type="search"
              class="form-control"
              placeholder="Search stores by name, area, or address..."
              [ngModel]="storeSearch()"
              (ngModelChange)="storeSearch.set($event); loadStores()"
            />
          </div>

          <div class="store-grid">
            @for (store of stores(); track store.store_id) {
              <div class="store-card" [class.selected]="cart.selectedStore()?.store_id === store.store_id">
                <div class="store-top">
                  <h3>{{ store.store_name }}</h3>
                  <span class="area-tag">{{ store.area }}, {{ store.city }}</span>
                </div>
                <p class="store-addr">{{ store.address }}</p>
                @if (store.opening_hours) {
                  <p class="store-hours">Hours: {{ store.opening_hours }}</p>
                }
                @if (store.description) {
                  <p class="store-desc">{{ store.description }}</p>
                }
                <button type="button" class="btn btn-primary btn-sm" (click)="chooseStore(store)">
                  {{ cart.selectedStore()?.store_id === store.store_id ? 'Selected' : 'Select This Store' }}
                </button>
              </div>
            }
          </div>
        </section>
      }

      @if (cart.selectedStore(); as activeStore) {
        <div class="workspace-grid">
          <section class="card catalogue-panel">
            <div class="panel-head">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                <h2>2. Browse Products at {{ activeStore.store_name }} ({{ inventory().length }} items)</h2>
                <div class="category-chips" role="group" aria-label="Product display mode">
                  <button
                    type="button"
                    class="chip"
                    [class.active]="browseView() === 'grouped'"
                    (click)="browseView.set('grouped')"
                  >
                    Grouped ({{ productGroups().length }})
                  </button>
                  <button
                    type="button"
                    class="chip"
                    [class.active]="browseView() === 'all'"
                    (click)="browseView.set('all')"
                  >
                    All Products ({{ inventory().length }})
                  </button>
                </div>
              </div>
              <div class="filters-row">
                <label for="product-search" class="sr-only">Search products</label>
                <input
                  id="product-search"
                  type="search"
                  class="form-control"
                  placeholder="Search products..."
                  [ngModel]="productSearch()"
                  (ngModelChange)="productSearch.set($event); loadInventory()"
                />
              </div>
              <div class="category-chips" role="group" aria-label="Product categories">
                <button
                  type="button"
                  class="chip"
                  [class.active]="selectedCategoryId() === null && !favoritesOnly()"
                  (click)="selectedCategoryId.set(null); favoritesOnly.set(false); loadInventory()"
                >
                  All ({{ totalStoreItemsCount() }})
                </button>
                <button
                  type="button"
                  class="chip"
                  [class.active]="favoritesOnly()"
                  (click)="favoritesOnly.set(!favoritesOnly())"
                >
                  ⭐ Favorites ({{ favoriteIds().size }})
                </button>
                @for (cat of categories(); track cat.category_id) {
                  <button
                    type="button"
                    class="chip"
                    [class.active]="selectedCategoryId() === cat.category_id"
                    (click)="selectedCategoryId.set(cat.category_id); loadInventory()"
                  >
                    {{ cat.category_name }} ({{ categoryCountMap()[cat.category_id] ?? 0 }})
                  </button>
                }
              </div>
            </div>

            @if (loadingInventory()) {
              <p>Loading store inventory...</p>
            } @else if (browseView() === 'all') {
              @if (flatFilteredItems().length === 0) {
                <p class="muted">No products match your filter.</p>
              } @else {
                <div class="product-grid">
                  @for (item of flatFilteredItems(); track item.product_id) {
                    <article class="product-card" [class.out-of-stock]="!item.is_available">
                      <div class="product-meta">
                        <div class="card-top-meta">
                          <span class="cat-label">{{ item.category_name }}</span>
                          <button
                            type="button"
                            class="fav-btn"
                            [class.is-fav]="isFavorited(item.product_id)"
                            (click)="toggleFavorite(item.product_id)"
                            title="Toggle favorite"
                          >
                            {{ isFavorited(item.product_id) ? '♥' : '♡' }}
                          </button>
                        </div>
                        <h3>{{ item.brand_name || 'Standard' }} — {{ item.product_name }}</h3>
                        <p class="unit">{{ item.unit_of_measure }}</p>
                        <div class="price">{{ item.currency_code }} {{ item.unit_price | number:'1.2-2' }}</div>
                      </div>

                      @if (item.is_available) {
                        <div class="stock-ok">In stock ({{ item.available_quantity }} available)</div>
                        <div class="add-row">
                          <button type="button" class="btn btn-primary btn-sm" (click)="cart.addItem(item, 1)">
                            + Add to Cart
                          </button>
                        </div>
                      } @else {
                        <div class="stock-out">Unavailable at {{ activeStore.store_name }}</div>
                        <div class="add-row">
                          <button type="button" class="btn btn-secondary btn-sm" (click)="checkNearby(item)">
                            Find Nearby Stores ({{ config.config()?.nearby_store_search_radius_km ?? 2 }} {{ config.config()?.store_distance_unit ?? 'km' }})
                          </button>
                        </div>
                      }
                    </article>
                  }
                </div>
              }
            } @else if (productGroups().length === 0) {
              <p class="muted">No products match your filter.</p>
            } @else {
              <div class="product-grid">
                @for (group of productGroups(); track group.key) {
                  @if (getSelectedVariant(group); as item) {
                    <article class="product-card" [class.out-of-stock]="!item.is_available">
                      <div class="product-meta">
                        <div class="card-top-meta">
                          <span class="cat-label">{{ group.category_name }}</span>
                          <div style="display:flex; align-items:center; gap:0.35rem;">
                            <span class="variant-pill">{{ group.brands.length }} {{ group.brands.length === 1 ? 'brand' : 'brands' }} · {{ group.variants.length }} {{ group.variants.length === 1 ? 'variant' : 'variants' }}</span>
                            <button
                              type="button"
                              class="fav-btn"
                              [class.is-fav]="isFavorited(item.product_id)"
                              (click)="toggleFavorite(item.product_id)"
                              [attr.aria-label]="(isFavorited(item.product_id) ? 'Remove from' : 'Add to') + ' favorites'"
                              title="Toggle favorite"
                            >
                              {{ isFavorited(item.product_id) ? '♥' : '♡' }}
                            </button>
                          </div>
                        </div>
                        <h3>{{ getSelectedBrand(group) }} {{ group.product_type }}</h3>
                        @if (group.product_name !== group.product_type) {
                          <p class="prod-subname">{{ getSelectedBrand(group) }} {{ group.product_name }}</p>
                        }

                        <div class="variant-controls">
                          <label class="var-field var-brand">
                            <span>Brand</span>
                            <select
                              class="var-select"
                              [ngModel]="getSelectedBrand(group)"
                              (ngModelChange)="setSelectedBrand(group, $event)"
                              [attr.aria-label]="'Brand for ' + group.product_type"
                            >
                              @for (b of group.brands; track b) {
                                <option [value]="b">{{ b }}</option>
                              }
                            </select>
                          </label>
                          <label class="var-field">
                            <span>Weight</span>
                            <select
                              class="var-select"
                              [ngModel]="getSelectedWeight(group)"
                              (ngModelChange)="setSelectedWeight(group, $event)"
                              [attr.aria-label]="'Weight for ' + group.product_type"
                            >
                              @for (w of getWeightsForBrand(group); track w) {
                                <option [value]="w">{{ w }}</option>
                              }
                            </select>
                          </label>
                          <label class="var-field var-qty">
                            <span>Qty</span>
                            <input
                              type="number"
                              min="1"
                              [max]="item.available_quantity || 1"
                              class="var-input"
                              [ngModel]="getSelectedQty(group.key)"
                              (ngModelChange)="setSelectedQty(group.key, $event)"
                              [attr.aria-label]="'Quantity for ' + group.product_type"
                            />
                          </label>
                        </div>

                        <div class="price">{{ item.currency_code }} {{ item.unit_price | number:'1.2-2' }}</div>
                      </div>

                      @if (item.is_available) {
                        <div class="stock-ok">In stock ({{ item.available_quantity }} available)</div>
                        <div class="add-row">
                          <button
                            type="button"
                            class="btn btn-primary btn-sm"
                            (click)="cart.addItem(item, getSelectedQty(group.key))"
                          >
                            + Add to Cart
                          </button>
                        </div>
                      } @else {
                        <div class="stock-out">Unavailable at {{ activeStore.store_name }}</div>
                        <div class="add-row">
                          <button type="button" class="btn btn-secondary btn-sm" (click)="checkNearby(item)">
                            Find Nearby Stores ({{ config.config()?.nearby_store_search_radius_km ?? 2 }} {{ config.config()?.store_distance_unit ?? 'km' }})
                          </button>
                        </div>
                      }
                    </article>
                  }
                }
              </div>
            }
          </section>

          <aside class="card cart-panel" aria-label="Order summary">
            <h2>3. Cart &amp; Review</h2>

            @if (nearbyResult(); as nearby) {
              <div class="nearby-box alert alert-warning">
                <div class="nearby-head">
                  <strong>Nearby stores for "{{ nearby.product_name }}"</strong>
                  <button type="button" class="btn btn-secondary btn-sm" (click)="nearbyResult.set(null)">Close</button>
                </div>
                <p class="nearby-sub">
                  Showing stores within {{ nearby.max_radius_km }} {{ nearby.distance_unit }} (estimated distances):
                </p>
                @if (nearby.suggestions.length === 0) {
                  <p>No nearby stores within {{ nearby.max_radius_km }} {{ nearby.distance_unit }} have this item in stock.</p>
                } @else {
                  <ul class="nearby-list">
                    @for (sug of nearby.suggestions; track sug.store_id) {
                      <li>
                        <div>
                          <strong>{{ sug.store_name }}</strong> ({{ sug.area }})
                          <div class="small-meta">
                            ~{{ sug.distance_value }} {{ sug.distance_unit }} away ·
                            {{ sug.currency_code }} {{ sug.unit_price | number:'1.2-2' }} ·
                            {{ sug.available_quantity }} in stock
                          </div>
                        </div>
                        <button type="button" class="btn btn-primary btn-sm" (click)="switchToSuggestedStore(sug)">
                          Switch Store
                        </button>
                      </li>
                    }
                  </ul>
                }
                <div class="nearby-actions">
                  <button type="button" class="btn btn-secondary btn-sm" (click)="cart.deferProduct(nearby.product_name); nearbyResult.set(null)">
                    Defer Item
                  </button>
                </div>
              </div>
            }

            @if (cart.items().length === 0) {
              <p class="muted">Your cart is empty. Add products from the catalogue.</p>
            } @else {
              <ul class="cart-list">
                @for (ci of cart.items(); track ci.product_id) {
                  <li class="cart-item" [class.invalid]="!ci.is_available">
                    <div class="ci-info">
                      <strong>@if (ci.brand_name) { {{ ci.brand_name }} — }{{ ci.product_name }}</strong>
                      <span class="small-meta">
                        @if (ci.brand_name) { {{ ci.brand_name }} · }{{ ci.unit_of_measure }} · {{ activeCurrency() }} {{ ci.unit_price | number:'1.2-2' }}
                      </span>
                      @if (!ci.is_available) {
                        <span class="warn-text">Unavailable at {{ activeStore.store_name }}</span>
                      }
                    </div>
                    <div class="ci-controls">
                      <button type="button" class="btn btn-secondary btn-sm" (click)="cart.updateQuantity(ci.product_id, ci.quantity - 1)" aria-label="Decrease quantity">-</button>
                      <span>{{ ci.quantity }}</span>
                      <button type="button" class="btn btn-secondary btn-sm" (click)="cart.updateQuantity(ci.product_id, ci.quantity + 1)" aria-label="Increase quantity">+</button>
                      <button type="button" class="btn btn-danger btn-sm" (click)="cart.removeItem(ci.product_id)" aria-label="Remove item">×</button>
                    </div>
                  </li>
                }
              </ul>

              @if (cart.deferredNames().length > 0) {
                <div class="deferred-box">
                  <small>Deferred items: {{ cart.deferredNames().join(', ') }}</small>
                </div>
              }

              <div class="fulfillment-box">
                <div class="fulfillment-title">Fulfillment &amp; Healthy Lifestyle Rewards</div>
                <div class="eco-commitment">ZERO CARBON IS NOT JUST A GOAL. IT'S OUR COMMITMENT.</div>
                <label class="radio-option">
                  <input
                    type="radio"
                    name="fulfillment"
                    value="delivery"
                    [ngModel]="fulfillmentType()"
                    (ngModelChange)="fulfillmentType.set('delivery'); walkOrCycle.set(false)"
                  />
                  <span>Standard Delivery</span>
                </label>
                @if (fulfillmentType() === 'delivery') {
                  <div class="delivery-schedule">
                    <label for="delivery-dt">Preferred Delivery Date &amp; Time</label>
                    <input
                      id="delivery-dt"
                      type="datetime-local"
                      class="form-control"
                      [min]="minDeliveryLocal()"
                      [ngModel]="scheduledDeliveryLocal()"
                      (ngModelChange)="scheduledDeliveryLocal.set($event)"
                    />
                    <small class="muted-inline">
                      You can modify your cart anytime up to {{ config.config()?.order_edit_cutoff_hours ?? 3 }} hours before scheduled delivery.
                    </small>
                  </div>
                }
                <label class="radio-option">
                  <input
                    type="radio"
                    name="fulfillment"
                    value="pickup"
                    [ngModel]="fulfillmentType()"
                    (ngModelChange)="fulfillmentType.set('pickup')"
                  />
                  <span>
                    I will pick up my groceries
                    <strong class="reward-tag">+{{ activeStore.pickup_reward_pct }}% to Wallet</strong>
                  </span>
                </label>

                @if (fulfillmentType() === 'pickup') {
                  <div class="reward-preview alert alert-success">
                    You will earn <strong>{{ activeCurrency() }} {{ estimatedPickupReward() | number:'1.2-2' }}</strong>
                    ({{ activeStore.pickup_reward_pct }}%) in your wallet for picking up this order!
                  </div>

                  <label class="checkbox-option">
                    <input
                      type="checkbox"
                      [ngModel]="walkOrCycle()"
                      (ngModelChange)="walkOrCycle.set($event)"
                    />
                    <span>
                      I will arrive by <strong>Walk or Cycle</strong> (not 2-wheeler or 4-wheeler)
                      for an extra <strong>+{{ greenBonusPct() }}%</strong>
                      ({{ activeCurrency() }} {{ estimatedGreenBonus() | number:'1.2-2' }})
                      <small class="muted-inline"> — verified by store security at pickup</small>
                    </span>
                  </label>
                }

                @if (walletBalance() > 0) {
                  <label class="checkbox-option wallet-use">
                    <input
                      type="checkbox"
                      [ngModel]="useWallet()"
                      (ngModelChange)="useWallet.set($event)"
                    />
                    <span>
                      Use my Wallet Balance (<strong>{{ activeCurrency() }} {{ walletBalance() | number:'1.2-2' }}</strong> available)
                    </span>
                  </label>
                }
              </div>

              <div class="totals">
                <div class="total-row">
                  <span>Estimated Subtotal</span>
                  <span>{{ activeCurrency() }} {{ cart.estimatedSubtotal() | number:'1.2-2' }}</span>
                </div>
                <div class="total-row">
                  <span>Estimated Tax ({{ (taxRate() * 100) | number:'1.0-1' }}%)</span>
                  <span>{{ activeCurrency() }} {{ (cart.estimatedSubtotal() * taxRate()) | number:'1.2-2' }}</span>
                </div>
                @if (useWallet() && estimatedWalletDiscount() > 0) {
                  <div class="total-row discount-row">
                    <span>Wallet Applied</span>
                    <span>-{{ activeCurrency() }} {{ estimatedWalletDiscount() | number:'1.2-2' }}</span>
                  </div>
                }
                <div class="total-row grand">
                  <span>Estimated Total</span>
                  <span>{{ activeCurrency() }} {{ estimatedGrandTotal() | number:'1.2-2' }}</span>
                </div>
                <small class="muted">Final totals &amp; stock are verified on the server upon placement.</small>
              </div>

              <button
                type="button"
                class="btn btn-primary place-btn"
                [disabled]="placingOrder() || hasUnavailableInCart()"
                (click)="placeOrder()"
              >
                {{ placingOrder() ? 'Placing Order...' : 'Review & Place Order' }}
              </button>
            }
          </aside>
        </div>
      }
    </div>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 1.25rem; }
    .page-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      flex-wrap: wrap;
      gap: 1rem;
    }
    .page-head h1 { margin: 0 0 0.25rem; font-size: 1.5rem; }
    .subtitle { margin: 0; color: var(--text-muted); font-size: 0.92rem; }
    .selected-store-pill {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      background: var(--primary-soft);
      border: 1px solid #b7dfc9;
      padding: 0.5rem 0.85rem;
      border-radius: var(--radius-sm);
    }
    .search-row { margin-bottom: 1rem; max-width: 420px; }
    .store-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
      gap: 1rem;
    }
    .store-card {
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 1rem;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }
    .store-card.selected { border-color: var(--primary); background: var(--primary-soft); }
    .store-top h3 { margin: 0; font-size: 1.02rem; }
    .area-tag { font-size: 0.8rem; color: var(--primary); font-weight: 600; }
    .store-addr, .store-hours, .store-desc { margin: 0; font-size: 0.85rem; color: var(--text-muted); }
    .workspace-grid {
      display: grid;
      grid-template-columns: 1fr 380px;
      gap: 1.25rem;
      align-items: start;
    }
    .panel-head { display: flex; flex-direction: column; gap: 0.75rem; margin-bottom: 1rem; }
    .panel-head h2, .cart-panel h2 { margin: 0; font-size: 1.15rem; }
    .category-chips { display: flex; flex-wrap: wrap; gap: 0.45rem; }
    .chip {
      border: 1px solid var(--border);
      background: var(--surface-alt);
      color: var(--text);
      padding: 0.35rem 0.75rem;
      border-radius: 999px;
      font-size: 0.82rem;
      cursor: pointer;
    }
    .chip.active { background: var(--primary); color: #fff; border-color: var(--primary); }
    .product-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
      gap: 0.9rem;
    }
    .product-card {
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 0.9rem;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 0.65rem;
    }
    .product-card.out-of-stock { background: #fafafa; opacity: 0.92; }
    .cat-label { font-size: 0.74rem; color: var(--text-muted); text-transform: uppercase; font-weight: 600; }
    .product-card h3 { margin: 0.2rem 0; font-size: 0.98rem; }
    .unit { margin: 0; font-size: 0.82rem; color: var(--text-muted); }
    .price { font-weight: 700; font-size: 1.02rem; margin-top: 0.25rem; }
    .stock-ok { font-size: 0.8rem; color: var(--primary); font-weight: 600; }
    .stock-out { font-size: 0.8rem; color: var(--danger); font-weight: 600; }
    .cart-panel { position: sticky; top: 1rem; display: flex; flex-direction: column; gap: 0.9rem; }
    .cart-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.65rem; }
    .cart-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      padding-bottom: 0.65rem;
      border-bottom: 1px solid var(--border);
    }
    .cart-item.invalid { background: var(--danger-soft); padding: 0.5rem; border-radius: var(--radius-sm); }
    .ci-info { display: flex; flex-direction: column; gap: 0.15rem; }
    .small-meta { font-size: 0.78rem; color: var(--text-muted); }
    .warn-text { font-size: 0.78rem; color: var(--danger); font-weight: 600; }
    .ci-controls { display: flex; align-items: center; gap: 0.35rem; }
    .totals { display: flex; flex-direction: column; gap: 0.35rem; border-top: 1px solid var(--border); padding-top: 0.75rem; }
    .total-row { display: flex; justify-content: space-between; font-size: 0.9rem; }
    .total-row.grand { font-weight: 800; font-size: 1.05rem; margin-top: 0.25rem; }
    .place-btn { width: 100%; }
    .nearby-box { margin: 0; }
    .nearby-head { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
    .nearby-sub { margin: 0.35rem 0 0.5rem; font-size: 0.82rem; }
    .nearby-list { list-style: none; padding: 0; margin: 0 0 0.5rem; display: flex; flex-direction: column; gap: 0.5rem; }
    .nearby-list li { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
    .muted { color: var(--text-muted); font-size: 0.85rem; }
    .fulfillment-box {
      border-top: 1px solid var(--border);
      padding-top: 0.75rem;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .fulfillment-title { font-weight: 700; font-size: 0.9rem; }
    .eco-commitment {
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.04em;
      color: var(--primary);
    }
    .radio-option, .checkbox-option {
      display: flex;
      align-items: flex-start;
      gap: 0.45rem;
      font-size: 0.86rem;
      cursor: pointer;
    }
    .reward-tag {
      background: var(--primary-soft);
      color: var(--primary);
      padding: 0.08rem 0.45rem;
      border-radius: 999px;
      font-size: 0.76rem;
      margin-left: 0.3rem;
    }
    .reward-preview { margin: 0.25rem 0; font-size: 0.84rem; padding: 0.55rem 0.75rem; }
    .muted-inline { color: var(--text-muted); }
    .wallet-use { margin-top: 0.25rem; padding-top: 0.45rem; border-top: 1px dashed var(--border); }
    .discount-row { color: var(--primary); font-weight: 600; }
    .delivery-schedule {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      padding: 0.55rem 0.75rem;
      background: var(--surface-alt);
      border-radius: var(--radius-sm);
    }
    .delivery-schedule label { font-size: 0.8rem; font-weight: 600; }
    .prod-subname { margin: 0 0 0.45rem; font-size: 0.78rem; color: var(--text-muted); }
    .card-top-meta { display: flex; justify-content: space-between; align-items: center; gap: 0.4rem; margin-bottom: 0.25rem; }
    .variant-pill {
      font-size: 0.72rem;
      font-weight: 600;
      padding: 0.12rem 0.45rem;
      border-radius: 999px;
      background: var(--surface-alt);
      color: var(--text-muted);
    }
    .fav-btn {
      background: transparent;
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 0.05rem 0.4rem;
      cursor: pointer;
      font-size: 0.9rem;
      line-height: 1.2;
      color: var(--text-muted);
    }
    .fav-btn.is-fav {
      color: #dc2626;
      border-color: #fca5a5;
      background: #fef2f2;
    }
    .variant-controls {
      display: grid;
      grid-template-columns: 1fr 72px;
      gap: 0.45rem;
      margin: 0.45rem 0 0.55rem;
    }
    .var-brand {
      grid-column: 1 / -1;
    }
    .var-field {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
      font-size: 0.72rem;
      font-weight: 600;
      color: var(--text-muted);
    }
    .var-select,
    .var-input {
      padding: 0.3rem 0.4rem;
      border: 1px solid var(--border);
      border-radius: 6px;
      font-size: 0.8rem;
      background: #fff;
      color: var(--text);
      width: 100%;
    }

    @media (max-width: 980px) {
      .workspace-grid { grid-template-columns: 1fr; }
      .cart-panel { position: static; }
    }
  `],
})
export class NewOrderComponent implements OnInit {
  private readonly api = inject(GroceryApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly config = inject(ConfigService);
  readonly cart = inject(DraftCartService);

  readonly stores = signal<Store[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly inventory = signal<StoreInventoryItem[]>([]);
  readonly storeSearch = signal('');
  readonly productSearch = signal('');
  readonly selectedCategoryId = signal<number | null>(null);
  readonly changingStore = signal(false);
  readonly loadingInventory = signal(false);
  readonly placingOrder = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly nearbyResult = signal<NearbyStoresResponse | null>(null);
  readonly selectedBrands = signal<Record<string, string>>({});
  readonly selectedWeights = signal<Record<string, string>>({});
  readonly selectedQuantities = signal<Record<string, number>>({});

  readonly productGroups = computed<ProductGroup[]>(() => {
    const map = new Map<string, ProductGroup>();
    for (const item of this.inventory()) {
      const pType = item.product_type || item.product_name;
      const key = pType.toLowerCase();
      let grp = map.get(key);
      if (!grp) {
        grp = {
          key,
          product_type: pType,
          product_name: item.product_name,
          category_name: item.category_name,
          variants: [],
          brands: [],
        };
        map.set(key, grp);
      }
      grp.variants.push(item);
      const brand = item.brand_name || 'Standard';
      if (!grp.brands.includes(brand)) {
        grp.brands.push(brand);
      }
    }
    const allGroups = Array.from(map.values());
    if (!this.favoritesOnly()) return allGroups;
    const favs = this.favoriteIds();
    return allGroups.filter((g) => g.variants.some((v) => favs.has(v.product_id)));
  });

  readonly favoriteIds = signal<Set<number>>(new Set());
  readonly favoritesOnly = signal(false);
  readonly browseView = signal<'grouped' | 'all'>('grouped');
  readonly allStoreInventory = signal<StoreInventoryItem[]>([]);

  readonly totalStoreItemsCount = computed(() =>
    this.allStoreInventory().length > 0 ? this.allStoreInventory().length : this.inventory().length
  );

  readonly categoryCountMap = computed<Record<number, number>>(() => {
    const source = this.allStoreInventory().length > 0 ? this.allStoreInventory() : this.inventory();
    const counts: Record<number, number> = {};
    for (const item of source) {
      counts[item.category_id] = (counts[item.category_id] ?? 0) + 1;
    }
    return counts;
  });

  readonly flatFilteredItems = computed(() => {
    const items = this.inventory();
    if (!this.favoritesOnly()) return items;
    const favs = this.favoriteIds();
    return items.filter((i) => favs.has(i.product_id));
  });

  readonly fulfillmentType = signal<'delivery' | 'pickup'>('delivery');
  readonly walkOrCycle = signal(false);
  readonly useWallet = signal(false);
  readonly scheduledDeliveryLocal = signal(this.defaultDeliveryLocal());
  readonly minDeliveryLocal = signal(this.toLocalInputValue(new Date()));

  readonly activeCurrency = computed(() => this.config.config()?.order_currency ?? 'INR');
  readonly taxRate = computed(() => this.config.config()?.order_tax_rate ?? 0.05);
  readonly greenBonusPct = computed(() => this.config.config()?.wallet_green_travel_bonus_pct ?? 0.3);
  readonly walletBalance = computed(() => Number(this.auth.currentUser()?.wallet_balance ?? 0));
  readonly totalBeforeWallet = computed(() => this.cart.estimatedSubtotal() * (1 + this.taxRate()));
  readonly estimatedPickupReward = computed(() => {
    const store = this.cart.selectedStore();
    if (!store || this.fulfillmentType() !== 'pickup') return 0;
    return (this.totalBeforeWallet() * Number(store.pickup_reward_pct)) / 100;
  });
  readonly estimatedGreenBonus = computed(() => {
    if (this.fulfillmentType() !== 'pickup' || !this.walkOrCycle()) return 0;
    return (this.totalBeforeWallet() * this.greenBonusPct()) / 100;
  });
  readonly estimatedWalletDiscount = computed(() =>
    this.useWallet() ? Math.min(this.walletBalance(), this.totalBeforeWallet()) : 0
  );
  readonly estimatedGrandTotal = computed(() =>
    Math.max(0, this.totalBeforeWallet() - this.estimatedWalletDiscount())
  );
  readonly hasUnavailableInCart = computed(() => this.cart.items().some((i) => !i.is_available));

  getSelectedBrand(group: ProductGroup): string {
    const saved = this.selectedBrands()[group.key];
    return saved && group.brands.includes(saved) ? saved : group.brands[0];
  }

  setSelectedBrand(group: ProductGroup, brand: string): void {
    this.selectedBrands.update((cur) => ({ ...cur, [group.key]: brand }));
    const weights = group.variants
      .filter((v) => (v.brand_name || 'Standard') === brand)
      .map((v) => v.unit_of_measure);
    const curWeight = this.selectedWeights()[group.key];
    if (weights.length > 0 && (!curWeight || !weights.includes(curWeight))) {
      this.selectedWeights.update((cur) => ({ ...cur, [group.key]: weights[0] }));
    }
  }

  getWeightsForBrand(group: ProductGroup): string[] {
    const brand = this.getSelectedBrand(group);
    const weights: string[] = [];
    for (const v of group.variants) {
      if ((v.brand_name || 'Standard') === brand && !weights.includes(v.unit_of_measure)) {
        weights.push(v.unit_of_measure);
      }
    }
    return weights;
  }

  getSelectedWeight(group: ProductGroup): string {
    const weights = this.getWeightsForBrand(group);
    const saved = this.selectedWeights()[group.key];
    return saved && weights.includes(saved) ? saved : weights[0];
  }

  setSelectedWeight(group: ProductGroup, weight: string): void {
    this.selectedWeights.update((cur) => ({ ...cur, [group.key]: weight }));
  }

  getSelectedQty(groupKey: string): number {
    return this.selectedQuantities()[groupKey] ?? 1;
  }

  setSelectedQty(groupKey: string, qty: number): void {
    const clean = Math.max(1, Math.floor(Number(qty) || 1));
    this.selectedQuantities.update((cur) => ({ ...cur, [groupKey]: clean }));
  }

  getSelectedVariant(group: ProductGroup): StoreInventoryItem {
    const brand = this.getSelectedBrand(group);
    const weight = this.getSelectedWeight(group);
    return (
      group.variants.find(
        (v) => (v.brand_name || 'Standard') === brand && v.unit_of_measure === weight
      ) ?? group.variants[0]
    );
  }

  ngOnInit(): void {
    this.loadStores();
    this.api.getCategories().subscribe((cats) => this.categories.set(cats));
    this.api.getFavorites().subscribe({
      next: (favs) => this.favoriteIds.set(new Set(favs.map((f) => f.product_id))),
    });
    if (this.cart.selectedStore()) {
      this.loadInventory();
    }
  }

  isFavorited(productId: number): boolean {
    return this.favoriteIds().has(productId);
  }

  toggleFavorite(productId: number): void {
    const currentlyFav = this.isFavorited(productId);
    const req = currentlyFav ? this.api.removeFavorite(productId) : this.api.addFavorite(productId);
    req.subscribe({
      next: () => {
        const next = new Set(this.favoriteIds());
        if (currentlyFav) next.delete(productId);
        else next.add(productId);
        this.favoriteIds.set(next);
      },
    });
  }

  loadStores(): void {
    this.api.getStores(this.storeSearch()).subscribe({
      next: (list) => this.stores.set(list),
      error: () => this.errorMsg.set('Unable to load stores.'),
    });
  }

  chooseStore(store: Store): void {
    this.cart.selectStore(store);
    this.changingStore.set(false);
    this.nearbyResult.set(null);
    this.loadInventory();
  }

  loadInventory(): void {
    const store = this.cart.selectedStore();
    if (!store) return;
    const isFiltered =
      this.productSearch().trim().length > 0 || this.selectedCategoryId() !== null;
    this.loadingInventory.set(true);
    this.api
      .getStoreInventory(store.store_id, this.productSearch(), this.selectedCategoryId())
      .subscribe({
        next: (items) => {
          this.inventory.set(items);
          if (!isFiltered) {
            this.allStoreInventory.set(items);
          } else if (this.allStoreInventory().length === 0) {
            this.api.getStoreInventory(store.store_id).subscribe({
              next: (full) => this.allStoreInventory.set(full),
            });
          }
          this.cart.reconcileWithInventory(items, isFiltered);
          this.loadingInventory.set(false);
        },
        error: () => {
          this.loadingInventory.set(false);
          this.errorMsg.set('Unable to load store inventory.');
        },
      });
  }

  checkNearby(item: StoreInventoryItem): void {
    const store = this.cart.selectedStore();
    if (!store) return;
    this.api.getNearbyStores(item.product_id, store.store_id).subscribe({
      next: (res) => this.nearbyResult.set(res),
      error: () => this.errorMsg.set('Unable to search nearby stores.'),
    });
  }

  switchToSuggestedStore(sug: NearbyStoreSuggestion): void {
    const match = this.stores().find((s) => s.store_id === sug.store_id);
    if (match) {
      this.chooseStore(match);
    } else {
      this.api.getStore(sug.store_id).subscribe((store) => this.chooseStore(store));
    }
  }

  placeOrder(): void {
    const store = this.cart.selectedStore();
    if (!store || this.cart.items().length === 0) return;

    const scheduledUtc =
      this.fulfillmentType() === 'delivery' && this.scheduledDeliveryLocal()
        ? new Date(this.scheduledDeliveryLocal()).toISOString()
        : null;

    this.placingOrder.set(true);
    this.errorMsg.set(null);
    this.api
      .createOrder({
        store_id: store.store_id,
        items: this.cart.items().map((i) => ({ product_id: i.product_id, quantity: i.quantity })),
        fulfillment_type: this.fulfillmentType(),
        travel_mode: this.fulfillmentType() === 'pickup' && this.walkOrCycle() ? 'walk_or_cycle' : 'standard',
        use_wallet: this.useWallet(),
        scheduled_delivery_at_utc: scheduledUtc,
      })
      .subscribe({
        next: (order) => {
          this.placingOrder.set(false);
          this.cart.clear();
          // Refresh current user wallet balance in memory
          this.auth.refreshToken().subscribe({ error: () => {} });
          this.router.navigate(['/orders', order.order_id]);
        },
        error: (err) => {
          this.placingOrder.set(false);
          this.errorMsg.set(err?.error?.error?.message || 'Unable to place order.');
        },
      });
  }

  private defaultDeliveryLocal(): string {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(10, 0, 0, 0);
    return this.toLocalInputValue(d);
  }

  private toLocalInputValue(d: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
}
