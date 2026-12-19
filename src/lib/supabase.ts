import { createClient, type User } from '@supabase/supabase-js';
import { SB_KEY, SB_URL } from '../constants';
import { deleteRaw, getAll, getById, putRaw } from './db';
import type { BaseSyncEntity } from '../types';

export const ADMIN_EMAIL = 'aymanmreay@gmail.com';

export const isAdminUser = (user: User | null): boolean =>
  Boolean(
    user &&
      user.email?.toLowerCase() === ADMIN_EMAIL &&
      user.app_metadata?.role === 'admin'
  );

export const sb = createClient(SB_URL, SB_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

const TABLE_MAP: Record<string, string> = {
  customers: 'customers',
  visits: 'visits',
  tracks: 'tracks',
  plans: 'daily_plans',
  streets: 'streets',
  street_visits: 'street_visits',
  receivables: 'receivables',
  products: 'products',
};

const COMMON_COLS = 'id,created_at,updated_at,deleted_at,version,device_id';
const TABLE_COLS: Record<string, string> = {
  customers:
    'customer_number,shop_name,owner_name,phone,phone_secondary,neighborhood,sub_area,street_name,address_note,lat,lng,acc,category,shop_type,grade,is_vip,credit_limit,notes,status',
  visits:
    'customer_id,visited,purchased,visited_at,follow_up_needed,follow_up_date,visit_lat,visit_lng,distance_from_shop_m,order_total,amount_paid,payment_method,no_purchase_reason_id,no_purchase_note',
  tracks: 'started_at,ended_at,distance_m,points',
  plans: 'plan_date,nbs,target_customer_ids,status',
  streets: 'name,street_type,street_number,geometry,length_m,source,osm_id,status',
  street_visits: 'street_id,completed_at,method,coverage_pct',
  receivables: 'customer_id,type,amount,note,occurred_at',
  products: 'name,unit,default_price,is_active',
};

const SYNC_ORDER = [
  'customers',
  'plans',
  'tracks',
  'visits',
  'streets',
  'street_visits',
  'receivables',
  'products',
] as const;

let syncing = false;

export async function syncNow(user: User | null): Promise<{ pushed: number; pulled: number }> {
  if (!user) throw new Error('سجّل الدخول أولًا');
  if (!navigator.onLine) throw new Error('لا يوجد اتصال بالإنترنت');
  if (syncing) return { pushed: 0, pulled: 0 };
  syncing = true;
  try {
    const qs = await getAll<{ id: string; table: string; record_id: string }>('queue');
    let pushed = 0;
    let pulled = 0;

    for (const t of SYNC_ORDER) {
      const ids = [...new Set(qs.filter((q) => q.table === t).map((q) => q.record_id))];
      const rows: Record<string, unknown>[] = [];
      for (const id of ids) {
        const r = await getById<Record<string, unknown>>(t, id);
        if (r) {
          const o: Record<string, unknown> = { rep_id: user.id };
          (COMMON_COLS + ',' + TABLE_COLS[t]).split(',').forEach((k) => {
            if (r[k] !== undefined) o[k] = r[k];
          });
          rows.push(o);
        }
      }
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await sb
          .from(TABLE_MAP[t])
          .upsert(rows.slice(i, i + 200), { onConflict: 'id' });
        if (error) {
          // Graceful fallback for optional columns not yet in remote schema
          console.warn(`Sync upsert warning on ${t}:`, error.message);
        }
      }
      pushed += rows.length;
    }

    for (const q of qs) {
      await deleteRaw('queue', q.id);
    }

    for (const t of SYNC_ORDER) {
      const k = 'pull_' + t;
      let last = localStorage[k] || '1970-01-01T00:00:00Z';
      for (;;) {
        const { data, error } = await sb
          .from(TABLE_MAP[t])
          .select('*')
          .gt('updated_at', last)
          .order('updated_at')
          .limit(500);
        if (error) break;
        for (const r of (data || []) as BaseSyncEntity[]) {
          const local = await getById<BaseSyncEntity>(t, r.id);
          if (!local || Date.parse(r.updated_at) > Date.parse(local.updated_at)) {
            await putRaw(t, r);
            pulled++;
          }
        }
        if (data && data.length) last = localStorage[k] = data[data.length - 1].updated_at;
        if (!data || data.length < 500) break;
      }
    }

    // Pull central neighborhood boundaries from Supabase
    try {
      const { data: nbs } = await sb.from('neighborhoods').select('name_ar,boundary');
      if (Array.isArray(nbs)) {
        for (const n of nbs) {
          if (n.name_ar && Array.isArray(n.boundary) && n.boundary.length) {
            localStorage.setItem('bd_' + n.name_ar, JSON.stringify(n.boundary));
            localStorage.setItem('bd_src_' + n.name_ar, 'db');
          }
        }
      }
    } catch {
      // ignore offline
    }

    localStorage.lastSync = new Date().toISOString();
    return { pushed, pulled };
  } finally {
    syncing = false;
  }
}

export async function fetchAllPaged<T>(queryBuilder: () => any): Promise<T[]> {
  const out: T[] = [];
  let offset = 0;
  for (;;) {
    const { data, error } = await queryBuilder().range(offset, offset + 999);
    if (error) throw error;
    out.push(...((data as T[]) || []));
    if (!data || data.length < 1000) return out;
    offset += 1000;
  }
}
