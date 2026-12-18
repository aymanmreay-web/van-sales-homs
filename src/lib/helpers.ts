import type { Customer, Receivable, Visit } from '../types';

export const phoneOK = (p: string) => /^09\d{8}$/.test(p);
export const waUrl = (p: string) => 'https://wa.me/963' + p.slice(1);
export const telUrl = (p: string) => 'tel:+963' + p.slice(1);
export const fmtPhone = (p?: string) =>
  p && p.length === 10 ? `+963 ${p.slice(1, 4)} ${p.slice(4, 7)} ${p.slice(7)}` : p || '';

export const daysSince = (iso?: string | null) =>
  iso ? Math.floor((Date.now() - Date.parse(iso)) / 86400000) : 999;

export const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

export function getLastVisit(visits: Visit[], customerId: string): Visit | undefined {
  let latest: Visit | undefined;
  for (const v of visits) {
    if (v.customer_id === customerId && (!latest || v.visited_at > latest.visited_at)) {
      latest = v;
    }
  }
  return latest;
}

export function getCustomerDebt(visits: Visit[], receivables: Receivable[], customerId: string): number {
  const inv = visits
    .filter((v) => v.customer_id === customerId && v.purchased)
    .reduce((s, v) => s + (Number(v.order_total) || 0) - (Number(v.amount_paid) || 0), 0);
  const adj = receivables
    .filter((r) => r.customer_id === customerId)
    .reduce((s, r) => s + (Number(r.amount) || 0), 0);
  return Math.max(0, Math.round((inv + adj) * 100) / 100);
}

export function needsVisit(c: Customer, visits: Visit[], overdueDays: number): boolean {
  const v = getLastVisit(visits, c.id);
  const lim = c.grade === 'A' ? Math.max(7, Math.floor(overdueDays / 2)) : overdueDays;
  return !v || daysSince(v.visited_at) >= lim;
}

export async function hashPin(pin: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('vs_' + pin));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const gErr = (e: GeolocationPositionError) =>
  e.code === 1
    ? 'تم رفض إذن الموقع. فعّله من إعدادات المتصفح ← الأذونات ← الموقع ← السماح'
    : e.code === 2
      ? 'تعذر تحديد الموقع. تأكد من تشغيل GPS في الهاتف'
      : e.code === 3
        ? 'انتهت مهلة تحديد الموقع، حاول في مكان مفتوح'
        : 'خطأ GPS: ' + e.message;
