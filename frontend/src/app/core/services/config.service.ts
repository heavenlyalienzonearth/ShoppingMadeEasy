import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { PublicConfig } from '../models/api.models';

@Injectable({ providedIn: 'root' })
export class ConfigService {
  private readonly http = inject(HttpClient);
  readonly config = signal<PublicConfig | null>(null);

  async load(): Promise<void> {
    try {
      const cfg = await firstValueFrom(
        this.http.get<PublicConfig>(`${environment.apiBaseUrl}/config/public`)
      );
      this.config.set(cfg);
    } catch {
      // Fallback safe defaults only if API is unreachable during startup
      this.config.set({
        app_name: 'GroceryManagement',
        default_timezone: 'Asia/Kolkata',
        order_currency: 'INR',
        order_allow_edit: true,
        order_allow_delete: true,
        order_delete_mode: 'soft',
        order_tax_rate: 0.05,
        order_edit_cutoff_hours: 3,
        nearby_store_search_enabled: true,
        nearby_store_search_radius_km: 2,
        store_distance_unit: 'km',
        auth_password_min_length: 12,
        auth_require_terms_acceptance: true,
        wallet_pickup_min_pct: 0.2,
        wallet_pickup_max_pct: 1.0,
        wallet_green_travel_bonus_pct: 0.3,
        sample_inventory_notice:
          'Availability and prices are based on sample store inventory data and are estimates only.',
      });
    }
  }
}
