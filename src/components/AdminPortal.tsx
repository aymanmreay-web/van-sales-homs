import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { getNeighborhoodSector, NEIGHBORHOODS } from '../constants';
import { BUILT_IN_BOUNDARIES, fetchNeighborhoodPOIs, getBoundary, parseKmlOrGeoJson, type DiscoveredPOI } from '../lib/geo';
import { saveEntity } from '../lib/db';
import { fetchAllPaged, sb } from '../lib/supabase';
import type { RepProfile } from '../types';

interface AdminPortalProps {
  onDrawBoundary: (nb: string) => void;
  onBoundariesUpdated: () => void;
  onDataChanged: () => Promise<void>;
  googlePlacesKey?: string;
  onClose: () => void;
  onToast: (m: string) => void;
}

interface AdminCustomer {
  id: string;
  rep_id: string;
  shop_name: string;
  neighborhood: string;
  lat: number | null;
  lng: number | null;
}
interface AdminVisit {
  id: string;
  rep_id: string;
  customer_id: string;
  purchased: boolean;
  order_total: number | null;
  amount_paid: number | null;
  visited_at: string;
}
interface AdminTrack {
  id: string;
  rep_id: string;
  distance_m: number | null;
  points: [number, number][] | null;
  started_at: string;
}

export function AdminPortal({
  onDrawBoundary,
  onBoundariesUpdated,
  onDataChanged,
  googlePlacesKey,
  onClose,
  onToast,
}: AdminPortalProps) {
  const [tab, setTab] = useState<'overview' | 'reps' | 'boundaries' | 'pois'>('overview');
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('day');
  const [repFilter, setRepFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const [reps, setReps] = useState<RepProfile[]>([]);
  const [customers, setCustomers] = useState<AdminCustomer[]>([]);
  const [visits, setVisits] = useState<AdminVisit[]>([]);
  const [tracks, setTracks] = useState<AdminTrack[]>([]);
  const [dbBoundaries, setDbBoundaries] = useState<Record<string, boolean>>({});
  const [kmlTargetNb, setKmlTargetNb] = useState<string>(NEIGHBORHOODS[0]);
  const [poiNb, setPoiNb] = useState<string>('وادي الذهب');
  const [discoveredPois, setDiscoveredPois] = useState<DiscoveredPOI[]>([]);
  const [poiLoading, setPoiLoading] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);

  const loadData = async () => {
    setLoading(true);
    setErr('');
    try {
      const d0 = new Date();
      d0.setHours(0, 0, 0, 0);
      if (period === 'week') d0.setDate(d0.getDate() - 6);
      if (period === 'month') d0.setDate(d0.getDate() - 29);

      const [rData, cData, vData, tData] = await Promise.all([
        fetchAllPaged<RepProfile>(() => sb.from('reps').select('id,name,phone,is_active').order('name')),
        fetchAllPaged<AdminCustomer>(() =>
          sb.from('customers').select('id,rep_id,shop_name,neighborhood,lat,lng').is('deleted_at', null).order('id')
        ),
        fetchAllPaged<AdminVisit>(() =>
          sb
            .from('visits')
            .select('id,rep_id,customer_id,purchased,order_total,amount_paid,visited_at')
            .is('deleted_at', null)
            .gte('visited_at', d0.toISOString())
            .order('id')
        ),
        fetchAllPaged<AdminTrack>(() =>
          sb
            .from('tracks')
            .select('id,rep_id,distance_m,points,started_at')
            .is('deleted_at', null)
            .gte('started_at', d0.toISOString())
            .order('started_at', { ascending: false })
        ),
      ]);

      setReps(rData);
      setCustomers(cData);
      setVisits(vData);
      setTracks(tData);

      const { data: nbs } = await sb.from('neighborhoods').select('name_ar,boundary');
      const mapDb: Record<string, boolean> = {};
      (nbs || []).forEach((n: any) => {
        if (n.name_ar && Array.isArray(n.boundary) && n.boundary.length) {
          mapDb[n.name_ar] = true;
          localStorage.setItem('bd_' + n.name_ar, JSON.stringify(n.boundary));
        }
      });
      setDbBoundaries(mapDb);
    } catch (e: any) {
      setErr(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [period]);

  const repNameMap = Object.fromEntries(reps.map((r) => [r.id, r.name || r.id.slice(0, 6)]));
  const fCustomers = repFilter ? customers.filter((c) => c.rep_id === repFilter) : customers;
  const fVisits = repFilter ? visits.filter((v) => v.rep_id === repFilter) : visits;
  const fTracks = repFilter ? tracks.filter((t) => t.rep_id === repFilter) : tracks;

  useEffect(() => {
    if (tab !== 'overview' || loading || !mapContainerRef.current) return;
    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }
    const m = L.map(mapContainerRef.current).setView([34.7324, 36.7137], 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OSM' }).addTo(m);
    const pts: [number, number][] = [];
    fCustomers.forEach((c) => {
      if (c.lat != null && c.lng != null) {
        pts.push([c.lat, c.lng]);
        L.circleMarker([c.lat, c.lng], {
          radius: 6,
          color: '#fff',
          weight: 1,
          fillColor: '#ffb300',
          fillOpacity: 0.9,
        })
          .bindPopup(`${c.shop_name} (${repNameMap[c.rep_id] || ''})`)
          .addTo(m);
      }
    });
    fTracks.forEach((t) => {
      if (t.points && t.points.length > 1) {
        L.polyline(t.points, { color: '#38bdf8', weight: 3, opacity: 0.8 })
          .bindPopup(`مسار: ${repNameMap[t.rep_id] || ''} • ${((t.distance_m || 0) / 1000).toFixed(2)} كم`)
          .addTo(m);
      }
    });
    if (pts.length) m.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 16 });
    mapRef.current = m;
    return () => {
      m.remove();
      mapRef.current = null;
    };
  }, [tab, loading, repFilter, customers.length, tracks.length]);

  const saveBoundaryToDb = async (nbName: string, rings: [number, number][][], source: string) => {
    localStorage.setItem('bd_' + nbName, JSON.stringify(rings));
    localStorage.setItem('bd_src_' + nbName, source);
    const { error } = await sb
      .from('neighborhoods')
      .update({ boundary: rings, boundary_source: source })
      .eq('name_ar', nbName);
    if (error) onToast('حُفظ محليًا فقط (تعذر التحديث السحابي: ' + error.message + ')');
    else {
      setDbBoundaries((prev) => ({ ...prev, [nbName]: true }));
      onToast(`✔ تم حفظ حدود «${nbName}» مركزيًا لكل المندوبين`);
    }
    onBoundariesUpdated();
  };

  const handleKmlUpload = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseKmlOrGeoJson(text);
      if (!parsed.length) return onToast('لم يتم العثور على مضلعات صالحة في الملف');

      let savedCount = 0;
      if (parsed.length === 1) {
        const matched = NEIGHBORHOODS.find((n) => parsed[0].name.includes(n)) || kmlTargetNb;
        await saveBoundaryToDb(matched, parsed[0].rings, 'manual');
        savedCount = 1;
      } else {
        for (const item of parsed) {
          const matched = NEIGHBORHOODS.find((n) => item.name.includes(n));
          if (matched) {
            await saveBoundaryToDb(matched, item.rings, 'manual');
            savedCount++;
          }
        }
      }
      onToast(`✔ تم استيراد وحفظ حدود ${savedCount} حي مركزيًا`);
    } catch (e: any) {
      onToast('فشل قراءة الملف: ' + (e?.message || e));
    }
  };

  const toggleRepActive = async (rep: RepProfile) => {
    const next = rep.is_active === false;
    const { error } = await sb.from('reps').update({ is_active: next }).eq('id', rep.id);
    if (error) return onToast('تعذر التحديث: ' + error.message);
    setReps((prev) => prev.map((r) => (r.id === rep.id ? { ...r, is_active: next } : r)));
    onToast(next ? '✔ تم تفعيل المندوب' : 'تم تعطيل المندوب');
  };

  const purchased = fVisits.filter((v) => v.purchased);
  const totSales = purchased.reduce((s, v) => s + (Number(v.order_total) || 0), 0);
  const totCash = purchased.reduce((s, v) => s + (Number(v.amount_paid) || 0), 0);
  const totKm = (fTracks.reduce((s, t) => s + (Number(t.distance_m) || 0), 0) / 1000).toFixed(2);

  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold">🧭 الإدارة المركزية (<bdi dir="ltr">Admin Portal</bdi>)</h3>
        <button onClick={onClose} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl no-print">
          ✕
        </button>
      </div>

      <div className="flex gap-1.5 flex-wrap no-print">
        {(
          [
            ['overview', '📊 الخريطة والأداء'],
            ['reps', `👥 المندوبون (${reps.length})`],
            ['boundaries', '🗺️ الحدود'],
            ['pois', '🏪 استيراد محلات'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`flex-1 min-w-[90px] min-h-[42px] rounded-xl text-xs font-bold border ${
              tab === k ? 'bg-ac text-black border-ac' : 'bg-card border-line'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {err && <div className="text-sm text-[#ff5252] bg-card p-3 rounded-xl border border-[#ff5252]">{err}</div>}

      {tab === 'overview' && (
        <div className="space-y-3">
          <div className="flex gap-2 flex-wrap no-print">
            {(
              [
                ['day', 'اليوم'],
                ['week', '7 أيام'],
                ['month', '30 يومًا'],
              ] as const
            ).map(([p, l]) => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className={`px-3 min-h-[40px] rounded-xl text-sm font-bold border ${
                  period === p ? 'bg-ac text-black border-ac' : 'bg-card border-line'
                }`}
              >
                {l}
              </button>
            ))}
            <select
              dir="rtl"
              value={repFilter}
              onChange={(e) => setRepFilter(e.target.value)}
              className="flex-1 min-w-[140px] bg-card border border-line rounded-xl px-2 min-h-[40px] text-sm"
            >
              <option value="">كل المندوبين ({reps.length})</option>
              {reps.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name || r.id.slice(0, 6)}
                </option>
              ))}
            </select>
            <button onClick={loadData} className="min-h-[40px] px-3 bg-card border border-line rounded-xl text-sm">
              🔄
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="bg-card border border-line rounded-xl p-2.5 text-center">
              <div className="text-xs text-[#9aa7b8]">العملاء</div>
              <b className="text-lg text-ac"><bdi dir="ltr">{fCustomers.length}</bdi></b>
            </div>
            <div className="bg-card border border-line rounded-xl p-2.5 text-center">
              <div className="text-xs text-[#9aa7b8]">الزيارات</div>
              <b className="text-lg"><bdi dir="ltr">{fVisits.length}</bdi></b>
            </div>
            <div className="bg-card border border-line rounded-xl p-2.5 text-center">
              <div className="text-xs text-[#9aa7b8]">المبيعات (نقدي {totCash})</div>
              <b className="text-lg text-[#2ecc71]"><bdi dir="ltr">{totSales}</bdi></b>
            </div>
            <div className="bg-card border border-line rounded-xl p-2.5 text-center">
              <div className="text-xs text-[#9aa7b8]">المسافة</div>
              <b className="text-lg text-[#38bdf8]"><bdi dir="ltr">{totKm} كم</bdi></b>
            </div>
          </div>

          <div ref={mapContainerRef} className="h-[300px] rounded-2xl border border-line overflow-hidden" />
          <div className="bg-card border border-[#ff5252]/40 rounded-2xl p-3 flex items-center justify-between gap-2">
            <div>
              <b className="text-sm text-[#ff5252]">🧹 تنظيف البيانات التجريبية</b>
              <div className="text-xs text-[#9aa7b8]">حذف كل العملاء الوهميين (<bdi dir="ltr">T-001..T-096</bdi>) وزياراتهم من القاعدة.</div>
            </div>
            <button
              onClick={async () => {
                if (!confirm('هل تريد حذف جميع العملاء الوهميين (T-%) وزياراتهم نهائيًا؟')) return;
                try {
                  const now = new Date().toISOString();
                  await sb.from('visits').update({ deleted_at: now, updated_at: now }).eq('device_id', 'seed');
                  await sb.from('customers').update({ deleted_at: now, updated_at: now }).like('customer_number', 'T-%');
                  await loadData();
                  await onDataChanged();
                  onToast('✔ تم حذف العملاء الوهميين');
                } catch (e: any) {
                  onToast('تعذر الحذف: ' + (e?.message || e));
                }
              }}
              className="px-3 py-2 bg-[#ff5252] text-white rounded-xl text-xs font-bold shrink-0"
            >
              حذف الوهميين
            </button>
          </div>
        </div>
      )}

      {tab === 'reps' && (
        <div className="space-y-2">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-card">
                  <th className="border border-line p-2">المندوب</th>
                  <th className="border border-line p-2">الحالة</th>
                  <th className="border border-line p-2">عملاء</th>
                  <th className="border border-line p-2">زيارات</th>
                  <th className="border border-line p-2">مبيعات</th>
                  <th className="border border-line p-2">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {reps.map((r) => {
                  const rv = visits.filter((x) => x.rep_id === r.id);
                  const rp = rv.filter((x) => x.purchased);
                  const sales = rp.reduce((s, x) => s + (Number(x.order_total) || 0), 0);
                  const active = r.is_active !== false;
                  return (
                    <tr key={r.id}>
                      <td className="border border-line p-2 font-bold">{r.name || r.id.slice(0, 6)}</td>
                      <td className="border border-line p-2">
                        <span className={active ? 'text-[#2ecc71]' : 'text-[#ff5252]'}>
                          {active ? 'نشط' : 'معطّل'}
                        </span>
                      </td>
                      <td className="border border-line p-2"><bdi dir="ltr">{customers.filter((c) => c.rep_id === r.id).length}</bdi></td>
                      <td className="border border-line p-2"><bdi dir="ltr">{rv.length}</bdi></td>
                      <td className="border border-line p-2"><bdi dir="ltr">{sales}</bdi></td>
                      <td className="border border-line p-2">
                        <button
                          onClick={() => toggleRepActive(r)}
                          className="px-2 py-1 rounded-lg text-xs bg-card2 border border-line"
                        >
                          {active ? 'تعطيل' : 'تفعيل'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-[#9aa7b8]">
            لترقية مندوب لمدير أو إضافة قائمة سماح، يتم ذلك بأمان عبر سياسات <bdi dir="ltr">Supabase Auth</bdi>.
          </p>
        </div>
      )}

      {tab === 'boundaries' && (
        <div className="space-y-3">
          <div className="bg-card border border-line rounded-2xl p-3 space-y-2">
            <h4 className="font-bold text-sm">📥 استيراد من <bdi dir="ltr">Google My Maps (KML)</bdi> أو <bdi dir="ltr">GeoJSON</bdi></h4>
            <p className="text-xs text-[#9aa7b8]">
              ارسم الأحياء مجانًا على <bdi dir="ltr">mymaps.google.com</bdi> وصدّرها بصيغة <bdi dir="ltr">KML</bdi> ثم ارفع الملف هنا ليتم حفظه مركزيًا لجميع المندوبين.
            </p>
            <select
              dir="rtl"
              value={kmlTargetNb}
              onChange={(e) => setKmlTargetNb(e.target.value)}
              className="w-full bg-card2 border border-line rounded-xl p-2 min-h-[42px] text-sm"
            >
              {NEIGHBORHOODS.map((n) => (
                <option key={n} value={n}>الحي المستهدف (لملف المضلع الواحد): {n}</option>
              ))}
            </select>
            <input
              type="file"
              accept=".kml,.geojson,.json"
              onChange={(e) => e.target.files?.[0] && handleKmlUpload(e.target.files[0])}
              className="w-full text-xs bg-card2 border border-line rounded-xl p-2"
            />
          </div>

          <div className="space-y-1.5">
            {NEIGHBORHOODS.map((n) => {
              const hasLocal = Boolean(localStorage.getItem('bd_' + n));
              const hasBuiltIn = Boolean(BUILT_IN_BOUNDARIES[n]?.length);
              const hasDb = Boolean(dbBoundaries[n]);
              return (
                <div key={n} className="bg-card border border-line rounded-xl p-2.5 flex items-center justify-between gap-2">
                  <div>
                    <b className="text-sm">{n}</b>{' '}
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-card2 border border-line text-[#9aa7b8]">
                      حمص {getNeighborhoodSector(n)}
                    </span>
                    <div className="text-xs text-[#9aa7b8]">
                      {hasDb ? '✅ محفوظة مركزيًا' : hasBuiltIn ? '📦 مضمّنة بالتطبيق' : hasLocal ? '💾 محفوظة محليًا' : '⚠️ غير محددة'}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      onClick={async () => {
                        try {
                          onToast(`جارٍ جلب «${n}» من OSM…`);
                          const rg = await getBoundary(n, true);
                          if (rg.length) await saveBoundaryToDb(n, rg, 'osm');
                          else onToast('لم يُعثر على حدود في OSM — استخدم الرسم اليدوي');
                        } catch (e: any) {
                          onToast('تعذر الجلب: ' + (e?.message || e));
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-card2 border border-line text-xs font-bold"
                    >
                      🔄 <bdi dir="ltr">OSM</bdi>
                    </button>
                    <button
                      onClick={() => onDrawBoundary(n)}
                      className="px-2.5 py-1.5 rounded-xl bg-ac text-black text-xs font-bold"
                    >
                      ✏️ رسم
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'pois' && (
        <div className="space-y-3">
          <div className="bg-card border border-line rounded-2xl p-3 space-y-2">
            <h4 className="font-bold text-sm">🏪 اكتشاف وإضافة البقاليات والسوبرماركت والمولات</h4>
            <p className="text-xs text-[#9aa7b8]">
              يجلب المحلات الغذائية المسجلة داخل حدود الحي من الخريطة لتتمكن من إضافتها فورًا لجدول العملاء.
            </p>
            <div className="flex gap-2">
              <select
                dir="rtl"
                value={poiNb}
                onChange={(e) => setPoiNb(e.target.value)}
                className="flex-1 bg-card2 border border-line rounded-xl p-2 min-h-[42px] text-sm"
              >
                {NEIGHBORHOODS.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
              <button
                disabled={poiLoading}
                onClick={async () => {
                  setPoiLoading(true);
                  try {
                    const ring = BUILT_IN_BOUNDARIES[poiNb]?.[0] || (() => {
                      const s = localStorage.getItem('bd_' + poiNb);
                      return s ? JSON.parse(s)[0] : null;
                    })();
                    if (!ring?.length) {
                      setPoiLoading(false);
                      return onToast('حدود هذا الحي غير مرسومة بعد — ارسمها من استوديو الحدود أولًا');
                    }
                    const b = L.latLngBounds(ring);
                    const found = await fetchNeighborhoodPOIs(poiNb, b, googlePlacesKey);
                    setDiscoveredPois(found);
                    onToast(`تم العثور على ${found.length} محل في «${poiNb}»`);
                  } catch (e: any) {
                    onToast('تعذر الجلب: ' + (e?.message || e));
                  } finally {
                    setPoiLoading(false);
                  }
                }}
                className="px-4 min-h-[42px] bg-ac text-black rounded-xl text-xs font-bold"
              >
                {poiLoading ? 'جارٍ البحث…' : '🔍 بحث في الحي'}
              </button>
            </div>
          </div>

          {discoveredPois.length > 0 && (
            <div className="space-y-2">
              <button
                onClick={async () => {
                  let added = 0;
                  for (const p of discoveredPois) {
                    const dup = customers.some((c) => c.shop_name === p.name && c.neighborhood === poiNb);
                    if (dup) continue;
                    await saveEntity('customers', {
                      customer_number: `C-${String(customers.length + added + 1).padStart(4, '0')}`,
                      shop_name: p.name,
                      neighborhood: poiNb,
                      shop_type: p.shop_type,
                      grade: 'B',
                      lat: p.lat,
                      lng: p.lng,
                      category: 'غذائيات',
                      status: 'active',
                      notes: `مستورد من ${p.source === 'google' ? 'Google Maps' : 'OSM'}`,
                    });
                    added++;
                  }
                  await onDataChanged();
                  onToast(`✔ تم استيراد ${added} محل جديد إلى «${poiNb}»`);
                }}
                className="w-full min-h-[44px] bg-[#2ecc71] text-[#06210f] rounded-xl font-bold text-sm"
              >
                ✔ استيراد الكل ({discoveredPois.length} محل) إلى «{poiNb}»
              </button>

              {discoveredPois.map((p, idx) => (
                <div key={idx} className="bg-card border border-line rounded-xl p-2.5 flex items-center justify-between gap-2">
                  <div>
                    <b className="text-sm">{p.name}</b>
                    <div className="text-xs text-[#9aa7b8]">
                      {p.shop_type} • <bdi dir="ltr">{p.lat.toFixed(5)}, {p.lng.toFixed(5)}</bdi>
                    </div>
                  </div>
                  <button
                    onClick={async () => {
                      await saveEntity('customers', {
                        customer_number: `C-${String(customers.length + 1).padStart(4, '0')}`,
                        shop_name: p.name,
                        neighborhood: poiNb,
                        shop_type: p.shop_type,
                        grade: 'B',
                        lat: p.lat,
                        lng: p.lng,
                        category: 'غذائيات',
                        status: 'active',
                      });
                      await onDataChanged();
                      onToast(`✔ أُضيف «${p.name}»`);
                    }}
                    className="px-3 py-1.5 bg-card2 border border-line rounded-lg text-xs font-bold"
                  >
                    ＋ إضافة
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
