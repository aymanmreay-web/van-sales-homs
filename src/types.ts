export type Grade = 'A' | 'B' | 'C';
export type ShopType = 'بقالة' | 'سوبرماركت' | 'جملة' | 'كشك' | 'مطعم' | 'أخرى';
export type PaymentMethod = 'cash' | 'deferred' | 'partial';
export type StreetStatus = 'pending' | 'in_progress' | 'completed';

export interface BaseSyncEntity {
  id: string;
  rep_id?: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  version: number;
  device_id: string;
}

export interface Customer extends BaseSyncEntity {
  customer_number?: string;
  shop_name: string;
  owner_name?: string;
  phone?: string;
  phone_secondary?: string;
  neighborhood: string;
  sub_area?: string;
  street_name?: string;
  address_note?: string;
  lat?: number | null;
  lng?: number | null;
  acc?: number | null;
  category?: string;
  shop_type?: ShopType;
  grade?: Grade;
  is_vip?: boolean;
  working_hours?: string;
  credit_limit?: number | null;
  notes?: string;
  status?: 'active' | 'inactive' | 'closed_permanently';
}

export interface Visit extends BaseSyncEntity {
  customer_id: string;
  visited: boolean;
  purchased: boolean;
  visited_at: string;
  follow_up_needed: boolean;
  follow_up_date?: string | null;
  visit_lat?: number | null;
  visit_lng?: number | null;
  distance_from_shop_m?: number | null;
  order_total?: number | null;
  amount_paid?: number | null;
  payment_method?: PaymentMethod | null;
  no_purchase_reason_id?: number | null;
  no_purchase_note?: string | null;
}

export interface Track extends BaseSyncEntity {
  started_at: string;
  ended_at: string;
  distance_m: number;
  points: [number, number][];
}

export interface DailyPlan extends BaseSyncEntity {
  plan_date: string;
  nbs: string[];
  target_customer_ids: string[];
  status?: string;
}

export interface Street extends BaseSyncEntity {
  neighborhood: string;
  name: string;
  street_type: 'رئيسي' | 'فرعي';
  street_number: number;
  geometry: [number, number][];
  length_m: number;
  source: 'osm' | 'recorded' | 'manual';
  osm_id?: string;
  status: StreetStatus;
  _hits?: number;
}

export interface StreetVisit extends BaseSyncEntity {
  street_id: string;
  completed_at: string;
  method: 'auto_gps' | 'manual';
  coverage_pct: number;
}

export interface Receivable extends BaseSyncEntity {
  customer_id: string;
  type: 'invoice_deferred' | 'payment_received' | 'adjustment';
  amount: number;
  note?: string;
  occurred_at: string;
}

export interface Product extends BaseSyncEntity {
  name: string;
  unit: string;
  default_price: number;
  is_active: boolean;
}

export interface AppSettings {
  overdue_days: number;
  street_match_radius_m: number;
  undo_window_min: number;
  daily_target_visits: number;
  daily_target_sales: number;
  battery_saver: boolean;
  screen_off_mode: boolean;
  pin_enabled: boolean;
  base_layer: 'voyager' | 'dark' | 'osm' | 'satellite';
  google_places_key?: string;
}

export interface RepProfile {
  id: string;
  name: string | null;
  phone: string | null;
  role?: string;
  is_active?: boolean;
  assigned_neighborhoods?: string[];
}

export interface NeighborhoodBoundary {
  name_ar: string;
  rings: [number, number][][];
  source: 'osm' | 'manual' | 'kml' | 'db';
}
