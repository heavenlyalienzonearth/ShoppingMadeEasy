import { Injectable, computed, signal } from '@angular/core';
import { Store, StoreInventoryItem } from '../models/api.models';

export interface CartItem {
  product_id: number;
  product_name: string;
  brand_name?: string;
  unit_of_measure: string;
  unit_price: number;
  quantity: number;
  available_quantity: number;
  is_available: boolean;
  notes?: string;
}

interface DraftState {
  store: Store | null;
  items: CartItem[];
  deferredNames: string[];
}

const STORAGE_KEY = 'gm_order_draft';

@Injectable({ providedIn: 'root' })
export class DraftCartService {
  private readonly state = signal<DraftState>(this.loadInitial());

  readonly selectedStore = computed(() => this.state().store);
  readonly items = computed(() => this.state().items);
  readonly deferredNames = computed(() => this.state().deferredNames);
  readonly totalItemsCount = computed(() =>
    this.state().items.reduce((sum, item) => sum + item.quantity, 0)
  );
  readonly estimatedSubtotal = computed(() =>
    this.state().items.reduce((sum, item) => sum + item.unit_price * item.quantity, 0)
  );

  private loadInitial(): DraftState {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        return JSON.parse(raw) as DraftState;
      }
    } catch {
      // Ignore corrupt session storage
    }
    return { store: null, items: [], deferredNames: [] };
  }

  private persist(next: DraftState): void {
    this.state.set(next);
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }

  selectStore(store: Store): void {
    const cur = this.state();
    this.persist({ ...cur, store });
  }

  addItem(inv: StoreInventoryItem, qty = 1): void {
    const cur = this.state();
    const existing = cur.items.find((i) => i.product_id === inv.product_id);
    const updatedItems = existing
      ? cur.items.map((i) =>
          i.product_id === inv.product_id
            ? {
                ...i,
                quantity: Math.min(i.quantity + qty, Math.max(inv.available_quantity, 1)),
                unit_price: Number(inv.unit_price),
                available_quantity: inv.available_quantity,
                is_available: inv.is_available,
              }
            : i
        )
      : [
          ...cur.items,
          {
            product_id: inv.product_id,
            product_name: inv.product_name,
            brand_name: inv.brand_name,
            unit_of_measure: inv.unit_of_measure,
            unit_price: Number(inv.unit_price),
            quantity: qty,
            available_quantity: inv.available_quantity,
            is_available: inv.is_available,
          },
        ];
    this.persist({ ...cur, items: updatedItems });
  }

  updateQuantity(productId: number, quantity: number): void {
    const cur = this.state();
    if (quantity <= 0) {
      this.removeItem(productId);
      return;
    }
    const updated = cur.items.map((i) =>
      i.product_id === productId ? { ...i, quantity } : i
    );
    this.persist({ ...cur, items: updated });
  }

  removeItem(productId: number): void {
    const cur = this.state();
    this.persist({
      ...cur,
      items: cur.items.filter((i) => i.product_id !== productId),
    });
  }

  deferProduct(productName: string): void {
    const cur = this.state();
    if (!cur.deferredNames.includes(productName)) {
      this.persist({ ...cur, deferredNames: [...cur.deferredNames, productName] });
    }
  }

  reconcileWithInventory(inventory: StoreInventoryItem[], isFiltered = false): void {
    const cur = this.state();
    const invMap = new Map(inventory.map((i) => [i.product_id, i]));
    const updatedItems = cur.items.map((item) => {
      const match = invMap.get(item.product_id);
      if (!match) {
        return isFiltered ? item : { ...item, available_quantity: 0, is_available: false };
      }
      return {
        ...item,
        unit_price: Number(match.unit_price),
        available_quantity: match.available_quantity,
        is_available: match.is_available && match.available_quantity >= item.quantity,
      };
    });
    this.persist({ ...cur, items: updatedItems });
  }

  clear(): void {
    this.persist({ store: null, items: [], deferredNames: [] });
  }
}
