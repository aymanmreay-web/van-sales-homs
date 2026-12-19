import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import * as XLSX from 'xlsx';
import type { User } from '@supabase/supabase-js';
import {
  DEFAULT_SETTINGS,
  EAST_NEIGHBORHOODS,
  getNeighborhoodSector,
  NEIGHBORHOODS,
  NO_PURCHASE_REASONS,
  TILE_LAYERS,
  WEST_NEIGHBORHOODS,
  type HomsSector,
} from './constants';
import { getAll, putRaw, saveEntity, softDeleteEntity } from './lib/db';
import {
  BUILT_IN_BOUNDARIES,
  detectNeighborhood,
  distToPolyMeters,
  fetchOverpassStreets,
  getBoundary,
  haversineMeters,
  optimizeRoute2Opt,
} from './lib/geo';
import {
  gErr,
  getCustomerDebt,
  getLastVisit,
  hashPin,
  isToday,
  needsVisit,
  phoneOK,
} from './lib/helpers';
import { isAdminUser, sb, syncNow } from './lib/supabase';
import type {
  AppSettings,
  Customer,
  DailyPlan,
  Product,
  Receivable,
  Street,
  Track,
  Visit,
} from './types';
import { MapView, type LayerVisibility } from './components/MapView';
import { CustomerCard } from './components/CustomerCard';
import { CustomerFormModal } from './components/CustomerFormModal';
import { VisitModal } from './components/VisitModal';
import { PlanSheet } from './components/PlanSheet';
import { DebtsSheet } from './components/DebtsSheet';
import { ProductsSheet } from './components/ProductsSheet';
import { ReportsSheet } from './components/ReportsSheet';
import { SettingsSheet } from './components/SettingsSheet';
import { AdminPortal } from './components/AdminPortal';

type SheetType =
  | null
  | 'list'
  | 'card'
  | 'form'
  | 'visit'
  | 'plan'
  | 'debts'
  | 'products'
  | 'reports'
  | 'settings'
  | 'sync'
  | 'layers'
  | 'nearby'
  | 'followups'
  | 'today'
  | 'trash'
  | 'admin'
  | 'street'
  | 'tourSummary'
  | 'guide';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginErr, setLoginErr] = useState('');

  const [pinLocked, setPinLocked] = useState(() => {
    const cfg = JSON.parse(localStorage.cfg || '{}');
    return Boolean(cfg.pin_enabled && localStorage.pinHash);
  });
  const [pinInput, setPinInput] = useState('');
  const [pinErr, setPinErr] = useState('');

  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...JSON.parse(localStorage.cfg || '{}'),
  }));

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [streets, setStreets] = useState<Street[]>([]);
  const [receivables, setReceivables] = useState<Receivable[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [queueCount, setQueueCount] = useState(0);
  const [planNbs, setPlanNbs] = useState<string[]>([]);
  const [planOrderIds, setPlanOrderIds] = useState<string[]>([]);
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [currentPlan, setCurrentPlan] = useState<DailyPlan | null>(null);

  const [selectedSector, setSelectedSector] = useState<'' | HomsSector>('');
  const [selectedNb, setSelectedNb] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  const [toastMsg, setToastMsg] = useState('');
  const [updateAvailable, setUpdateAvailable] = useState(false);

  const [sheet, setSheet] = useState<SheetType>(null);
  const [activeCustomer, setActiveCustomer] = useState<Customer | null>(null);
  const [formDraft, setFormDraft] = useState<Partial<Customer>>({});
  const [activeStreet, setActiveStreet] = useState<Street | null>(null);

  // List Filters
  const [qFilter, setQFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');
  const [onlyDebt, setOnlyDebt] = useState(false);
  const [onlyNeed, setOnlyNeed] = useState(false);
  const [onlyVip, setOnlyVip] = useState(false);

  // Map & GPS State
  const mapRef = useRef<L.Map | null>(null);
  const [me, setMe] = useState<[number, number] | null>(null);
  const [layerVis, setLayerVis] = useState<LayerVisibility>({
    customers: true,
    cluster: true,
    streets: true,
    boundaries: true,
    tracks: false,
    heat: false,
  });
  const [boundaryVersion, setBoundaryVersion] = useState(0);
  const [drawMode, setDrawMode] = useState(false);
  const [drawNb, setDrawNb] = useState('');
  const [drawPts, setDrawPts] = useState<[number, number][]>([]);
  const [pickLocationMode, setPickLocationMode] = useState(false);
  const [streetBrushMode, setStreetBrushMode] = useState(false);
  const [screenDimmed, setScreenDimmed] = useState(false);
  const [lastTourStats, setLastTourStats] = useState<{ distKm: string; ptsCount: number } | null>(null);

  // GPS Tracking Refs
  const [tracking, setTracking] = useState(false);
  const [trackPts, setTrackPts] = useState<[number, number][]>([]);
  const [trackDist, setTrackDist] = useState(0);
  const trackStateRef = useRef<{
    on: boolean;
    watchId: number | null;
    pts: [number, number][];
    dist: number;
    t0: string;
    wl: WakeLockSentinel | null;
    wasHidden: boolean;
  }>({ on: false, watchId: null, pts: [], dist: 0, t0: '', wl: null, wasHidden: false });

  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = useCallback((m: string, ms = 2800) => {
    setToastMsg(m);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(''), ms);
  }, []);

  const refresh = useCallback(async () => {
    const [cs, vs, trs, sts, rcs, prs, qs, pls] = await Promise.all([
      getAll<Customer>('customers'),
      getAll<Visit>('visits'),
      getAll<Track>('tracks'),
      getAll<Street>('streets'),
      getAll<Receivable>('receivables'),
      getAll<Product>('products'),
      getAll('queue'),
      getAll<DailyPlan>('plans'),
    ]);
    setCustomers(cs.filter((x) => !x.deleted_at));
    setVisits(vs.filter((x) => !x.deleted_at));
    setTracks(trs.filter((x) => !x.deleted_at));
    setStreets(sts.filter((x) => !x.deleted_at));
    setReceivables(rcs.filter((x) => !x.deleted_at));
    setProducts(prs.filter((x) => !x.deleted_at));
    setQueueCount(qs.length);

    const todayStr = new Date().toISOString().slice(0, 10);
    const tp = pls.find((x) => x.plan_date === todayStr && !x.deleted_at);
    if (tp && !currentPlan) {
      setCurrentPlan(tp);
      setPlanNbs(tp.nbs || []);
    }
  }, [currentPlan]);

  const handleSync = useCallback(
    async (u: User | null = user) => {
      try {
        const res = await syncNow(u);
        await refresh();
        if (res.pushed || res.pulled) {
          showToast(`✔ رُفع ${res.pushed} • نُزِّل ${res.pulled}`);
        } else {
          showToast('✔ البيانات متزامنة');
        }
        setBoundaryVersion((v) => v + 1);
      } catch (e: any) {
        showToast('فشلت المزامنة: ' + (e?.message || e));
      }
    },
    [user, refresh, showToast]
  );

  // Initial Load & Auth
  useEffect(() => {
    refresh();
    sb.auth.getSession().then(({ data }) => {
      setUser(data.session?.user ?? null);
      setAuthChecked(true);
      if (data.session?.user) {
        setTimeout(() => handleSync(data.session!.user), 300);
      }
    });
    const { data: sub } = sb.auth.onAuthStateChange((ev, s) => {
      setUser(s?.user ?? null);
      if (ev === 'SIGNED_IN' && s?.user) {
        setTimeout(() => handleSync(s.user), 100);
      }
    });

    const onOnline = () => {
      setOnline(true);
      sb.auth.getSession().then(({ data }) => {
        if (data.session?.user) handleSync(data.session.user);
      });
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('./sw.js')
        .then((reg) => {
          reg.addEventListener('updatefound', () => {
            const nw = reg.installing;
            nw?.addEventListener('statechange', () => {
              if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                setUpdateAvailable(true);
              }
            });
          });
        })
        .catch(() => {});
    }

    return () => {
      sub.subscription.unsubscribe();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Auto Street Matching during GPS tracking
  const streetsRef = useRef(streets);
  streetsRef.current = streets;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const matchStreetsAt = async (ll: [number, number]) => {
    const rad = settingsRef.current.street_match_radius_m || 20;
    let changed = false;
    for (const s of streetsRef.current) {
      if (s.status === 'completed' || !s.geometry || s.geometry.length < 2) continue;
      if (distToPolyMeters(ll, s.geometry) <= rad) {
        // Count how many vertices of this street have been visited
        const hitSet = new Set<number>((s as any)._hitIdx || []);
        s.geometry.forEach((pt, idx) => {
          if (haversineMeters(ll, pt) <= rad * 1.5) hitSet.add(idx);
        });
        (s as any)._hitIdx = [...hitSet];
        const coverage = hitSet.size / s.geometry.length;

        if (s.status === 'pending') {
          s.status = 'in_progress';
          await saveEntity('streets', s);
          changed = true;
        } else if (s.status === 'in_progress' && (coverage >= 0.6 || hitSet.size >= Math.min(3, s.geometry.length))) {
          s.status = 'completed';
          await saveEntity('streets', s);
          await saveEntity('street_visits', {
            street_id: s.id,
            completed_at: new Date().toISOString(),
            method: 'auto_gps',
            coverage_pct: Math.round(coverage * 100),
          });
          showToast(`✔ تم اجتياز شارع: ${s.name}`);
          changed = true;
        }
      }
    }
    if (changed) await refresh();
  };

  const startWatch = () => {
    const st = trackStateRef.current;
    const saver = settingsRef.current.battery_saver;
    st.watchId = navigator.geolocation.watchPosition(
      async (p) => {
        const ll: [number, number] = [p.coords.latitude, p.coords.longitude];
        setMe(ll);
        if (p.coords.accuracy > 50) return;
        const minDist = saver ? 8 : 4;
        const last = st.pts[st.pts.length - 1];
        if (last) {
          const d = haversineMeters(last, ll);
          if (d < minDist) return;
          if (st.wasHidden) {
            st.wasHidden = false;
          } else {
            st.dist += d;
            setTrackDist(st.dist);
          }
        }
        st.pts.push(ll);
        setTrackPts([...st.pts]);
        mapRef.current?.panTo(ll);
        await matchStreetsAt(ll);
      },
      (e) => showToast(gErr(e)),
      { enableHighAccuracy: !saver, maximumAge: saver ? 8000 : 2000, timeout: 20000 }
    );
  };

  const toggleTracking = async () => {
    const st = trackStateRef.current;
    if (!st.on) {
      if (!navigator.geolocation) return showToast('GPS غير مدعوم');
      st.on = true;
      st.pts = [];
      st.dist = 0;
      st.t0 = new Date().toISOString();
      st.wasHidden = false;
      setTracking(true);
      setTrackPts([]);
      setTrackDist(0);
      if (!settingsRef.current.screen_off_mode) {
        try {
          st.wl = (await navigator.wakeLock?.request('screen')) || null;
        } catch {
          // ignore
        }
        showToast('أبقِ الشاشة مضيئة أثناء التتبع (أو فعّل وضع إطفاء الشاشة لتوفير البطارية)');
      } else {
        setScreenDimmed(true);
        showToast('🌙 وضع إطفاء الشاشة مفعّل لتوفير البطارية');
      }
      startWatch();
    } else {
      if (st.watchId !== null) navigator.geolocation.clearWatch(st.watchId);
      st.on = false;
      setScreenDimmed(false);
      try {
        await st.wl?.release();
      } catch {
        // ignore
      }
      if (st.pts.length > 1) {
        await saveEntity('tracks', {
          started_at: st.t0,
          ended_at: new Date().toISOString(),
          distance_m: Math.round(st.dist),
          points: st.pts,
        });
      }
      setTracking(false);
      setLastTourStats({ distKm: (st.dist / 1000).toFixed(2), ptsCount: st.pts.length });
      setSheet('tourSummary');
      await refresh();
    }
  };

  useEffect(() => {
    const onVis = async () => {
      const st = trackStateRef.current;
      if (!st.on) return;
      if (document.visibilityState === 'hidden') {
        st.wasHidden = true;
      } else {
        try {
          st.wl = (await navigator.wakeLock?.request('screen')) || null;
        } catch {
          // ignore
        }
        if (st.watchId !== null) navigator.geolocation.clearWatch(st.watchId);
        startWatch();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const handleSelectNb = async (n: string) => {
    setSelectedNb(n);
    if (!n) {
      mapRef.current?.setView([34.7324, 36.7137], 14);
      return;
    }
    try {
      showToast('جارٍ تحميل حدود الحي…');
      const rg = await getBoundary(n);
      setBoundaryVersion((v) => v + 1);
      if (rg.length && mapRef.current) {
        const bounds = L.latLngBounds(rg.flat());
        mapRef.current.fitBounds(bounds, { padding: [25, 25] });
      } else {
        const cs = customers.filter((c) => c.neighborhood === n && c.lat != null && c.lng != null);
        if (cs.length && mapRef.current) {
          mapRef.current.fitBounds(
            L.latLngBounds(cs.map((c) => [c.lat!, c.lng!])),
            { padding: [50, 50], maxZoom: 17 }
          );
        } else {
          showToast(`حدود «${n}» غير متوفرة — يمكنك رسمها من 🗺️`);
        }
      }
    } catch (e: any) {
      showToast('تعذر جلب الحدود: ' + (e?.message || e));
    }
    setSheet('list');
  };

  const shownCustomers = customers.filter(
    (c) =>
      (!selectedSector || getNeighborhoodSector(c.neighborhood) === selectedSector) &&
      (!selectedNb || c.neighborhood === selectedNb)
  );
  const filteredList = shownCustomers.filter((c) => {
    const q = qFilter.trim().toLowerCase();
    if (
      q &&
      ![c.shop_name, c.owner_name, c.phone, c.customer_number, c.street_name]
        .join(' ')
        .toLowerCase()
        .includes(q)
    )
      return false;
    if (gradeFilter && c.grade !== gradeFilter) return false;
    if (onlyDebt && getCustomerDebt(visits, receivables, c.id) <= 0) return false;
    if (onlyNeed && !needsVisit(c, visits, settings.overdue_days)) return false;
    if (onlyVip && !c.is_vip) return false;
    return true;
  });

  const todayStr = new Date().toISOString().slice(0, 10);
  const followUpCount = customers.filter((c) => {
    const lv = getLastVisit(visits, c.id);
    return (
      (lv && lv.follow_up_needed && (!lv.follow_up_date || lv.follow_up_date <= todayStr)) ||
      needsVisit(c, visits, settings.overdue_days)
    );
  }).length;

  const isAdmin = isAdminUser(user);
  const detectedNb = detectNeighborhood(
    me || (mapRef.current ? [mapRef.current.getCenter().lat, mapRef.current.getCenter().lng] : null)
  );

  const exportJSON = async () => {
    const bds: Record<string, unknown> = {};
    NEIGHBORHOODS.forEach((n) => {
      const v = localStorage.getItem('bd_' + n);
      if (v) bds[n] = JSON.parse(v);
    });
    const data = {
      version: 3,
      exported_at: new Date().toISOString(),
      customers: await getAll('customers'),
      visits: await getAll('visits'),
      tracks: await getAll('tracks'),
      plans: await getAll('plans'),
      streets: await getAll('streets'),
      receivables: await getAll('receivables'),
      products: await getAll('products'),
      boundaries: bds,
    };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = `vansales-backup-${todayStr}.json`;
    a.click();
  };

  const importJSON = async (file: File) => {
    try {
      const d = JSON.parse(await file.text());
      await saveEntity('snapshots', { customers: customers.length, visits: visits.length });
      for (const t of ['customers', 'visits', 'tracks', 'plans', 'streets', 'receivables', 'products'] as const) {
        if (Array.isArray(d[t])) {
          for (const r of d[t]) await putRaw(t, r);
        }
      }
      if (d.boundaries) {
        Object.entries(d.boundaries).forEach(([k, v]) => localStorage.setItem('bd_' + k, JSON.stringify(v)));
        setBoundaryVersion((v) => v + 1);
      }
      await refresh();
      showToast('✔ تم استيراد النسخة الاحتياطية بنجاح');
    } catch (e: any) {
      showToast('ملف غير صالح: ' + (e?.message || e));
    }
  };

  const importCSV = async (file: File) => {
    try {
      const wb = XLSX.read(await file.arrayBuffer());
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[wb.SheetNames[0]]);
      let ok = 0;
      let bad = 0;
      for (const r of rows) {
        const name = String(r.shop_name || r['اسم المحل'] || '').trim();
        if (!name) {
          bad++;
          continue;
        }
        const p = String(r.phone || r['الهاتف'] || '').trim();
        await saveEntity('customers', {
          customer_number: `C-${String(customers.length + ok + 1).padStart(4, '0')}`,
          shop_name: name,
          owner_name: String(r.owner_name || r['المالك'] || '').trim(),
          phone: phoneOK(p) ? p : '',
          neighborhood: NEIGHBORHOODS.includes(r.neighborhood || r['الحي'])
            ? r.neighborhood || r['الحي']
            : selectedNb || NEIGHBORHOODS[0],
          grade: ['A', 'B', 'C'].includes(r.grade) ? r.grade : 'B',
          notes: String(r.notes || r['ملاحظات'] || '').trim(),
          lat: r.lat ? +r.lat : null,
          lng: r.lng ? +r.lng : null,
          status: 'active',
          category: 'غذائيات',
        });
        ok++;
      }
      await refresh();
      showToast(`✔ استُورد ${ok} عميل (تجاهل ${bad} صف غير صالح)`);
    } catch (e: any) {
      showToast('خطأ بالاستيراد: ' + (e?.message || e));
    }
  };

  const todayVisits = visits.filter((v) => isToday(v.visited_at));
  const todayPurchased = todayVisits.filter((v) => v.purchased);
  const todayTotalSales = todayPurchased.reduce((s, v) => s + (Number(v.order_total) || 0), 0);
  const todayTotalCash = todayPurchased.reduce((s, v) => s + (Number(v.amount_paid) || 0), 0);
  const todaySummaryText = [
    `📋 ملخص ${new Date().toLocaleDateString('ar-SY')}`,
    `الزيارات: ${todayVisits.length}`,
    `اشتروا: ${todayPurchased.length}`,
    `المبيعات: ${todayTotalSales}`,
    `المحصّل: ${todayTotalCash}`,
    `آجل: ${todayTotalSales - todayTotalCash}`,
    `المسافة المقطوعة: ${(trackDist / 1000).toFixed(2)} كم`,
  ].join('\n');

  return (
    <div className="h-full w-full relative overflow-hidden" dir="rtl">
      {/* Top Bar */}
      <header className="fixed top-0 inset-x-0 z-[1000] flex items-center gap-1.5 px-2.5 py-2 bg-[#0b0f14ee] backdrop-blur border-b border-line no-print">
        <select
          dir="rtl"
          aria-label="القطاع"
          value={selectedSector}
          onChange={(e) => {
            const sec = e.target.value as '' | HomsSector;
            setSelectedSector(sec);
            setSelectedNb('');
          }}
          className="bg-card border border-line rounded-xl px-2 min-h-[44px] text-xs sm:text-sm font-bold shrink-0"
        >
          <option value="">كل حمص</option>
          <option value="الشرقية">حمص الشرقية</option>
          <option value="الغربية">حمص الغربية</option>
        </select>
        <select
          dir="rtl"
          aria-label="الحي"
          value={selectedNb}
          onChange={(e) => handleSelectNb(e.target.value)}
          className="flex-1 min-w-0 bg-card border border-line rounded-xl px-2.5 min-h-[44px] text-xs sm:text-sm font-bold"
        >
          <option value="">
            {selectedSector ? `كل أحياء ${selectedSector}` : `كل الأحياء (${NEIGHBORHOODS.length})`}
          </option>
          {(!selectedSector || selectedSector === 'الشرقية') && (
            <optgroup label="أحياء حمص الشرقية">
              {EAST_NEIGHBORHOODS.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </optgroup>
          )}
          {(!selectedSector || selectedSector === 'الغربية') && (
            <optgroup label="أحياء حمص الغربية">
              {WEST_NEIGHBORHOODS.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </optgroup>
          )}
        </select>
        <div className="text-xs text-[#9aa7b8] whitespace-nowrap flex items-center gap-1.5">
          <span>{online ? '🟢' : '🔴'}</span>
          <bdi dir="ltr" className="font-mono">{queueCount}</bdi>
          {tracking && <span>• {(trackDist / 1000).toFixed(2)} كم</span>}
          {detectedNb && <span className="hidden sm:inline">• {detectedNb}</span>}
        </div>
      </header>

      {/* Map */}
      <MapView
        customers={customers}
        visits={visits}
        streets={streets}
        tracks={tracks}
        selectedNb={selectedNb}
        selectedSector={selectedSector}
        baseLayer={settings.base_layer}
        layerVis={layerVis}
        me={me}
        activeTrackPts={trackPts}
        boundaryVersion={boundaryVersion}
        drawMode={drawMode}
        drawPts={drawPts}
        pickLocationMode={pickLocationMode}
        onMapClickForDraw={(pt) => setDrawPts((prev) => [...prev, pt])}
        onMapClickForPick={(pt) => {
          setPickLocationMode(false);
          setFormDraft((d) => ({ ...d, lat: pt[0], lng: pt[1], acc: null }));
          setSheet('form');
        }}
        onSelectCustomer={(id) => {
          const c = customers.find((x) => x.id === id);
          if (c) {
            setActiveCustomer(c);
            setSheet('card');
          }
        }}
        onSelectStreet={async (id) => {
          const s = streets.find((x) => x.id === id);
          if (!s) return;
          if (streetBrushMode) {
            const nextStatus = s.status === 'completed' ? 'pending' : 'completed';
            await saveEntity('streets', { ...s, status: nextStatus });
            if (nextStatus === 'completed') {
              await saveEntity('street_visits', {
                street_id: s.id,
                completed_at: new Date().toISOString(),
                method: 'manual',
                coverage_pct: 100,
              });
            }
            await refresh();
            showToast(nextStatus === 'completed' ? `✔ لُوّن الشارع: ${s.name}` : `↩ أُلغي تلوين: ${s.name}`);
            return;
          }
          setActiveStreet(s);
          setSheet('street');
        }}
        onMapReady={(m) => {
          mapRef.current = m;
        }}
        onToast={showToast}
      />

      {/* Active Distribution HUD (Next Customer in Plan) */}
      {!sheet && !drawMode && planNbs.length > 0 && (() => {
        const cyc0 = localStorage.cycle0 || '1970';
        const unvisited = customers.filter(
          (c) =>
            planNbs.includes(c.neighborhood) &&
            !skippedIds.includes(c.id) &&
            !visits.some((v) => v.customer_id === c.id && isToday(v.visited_at)) &&
            (!getLastVisit(visits, c.id) || getLastVisit(visits, c.id)!.visited_at < cyc0)
        );
        const ordered = optimizeRoute2Opt(unvisited, me);
        const nextC = ordered[0];
        if (!nextC) return null;
        const dStr =
          me && nextC.lat != null && nextC.lng != null
            ? `${Math.round(haversineMeters(me, [nextC.lat, nextC.lng]))}م`
            : nextC.neighborhood;
        return (
          <div className="fixed top-16 inset-x-3 z-[1000] bg-[#10161df2] backdrop-blur border border-ac/60 rounded-2xl p-2.5 shadow-xl flex items-center justify-between gap-2 no-print">
            <div className="min-w-0">
              <div className="text-[11px] text-ac font-bold">التوزيع السريع • متبقي {ordered.length}</div>
              <div className="text-sm font-bold truncate">{nextC.shop_name}</div>
              <div className="text-xs text-[#9aa7b8] truncate">{nextC.neighborhood} • {dStr}</div>
            </div>
            <div className="flex gap-1.5 shrink-0">
              {nextC.lat != null && nextC.lng != null && (
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${nextC.lat},${nextC.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <button className="min-h-[40px] px-2.5 bg-[#38bdf8]/20 text-[#38bdf8] border border-[#38bdf8]/50 rounded-xl text-xs font-bold">
                    🧭
                  </button>
                </a>
              )}
              <button
                onClick={() => { setActiveCustomer(nextC); setSheet('visit'); }}
                className="min-h-[40px] px-3 bg-[#2ecc71] text-[#06210f] rounded-xl text-xs font-bold"
              >
                ✔ زيارة
              </button>
              <button
                onClick={() => setSkippedIds((prev) => [...prev, nextC.id])}
                className="min-h-[40px] px-2.5 bg-card border border-line rounded-xl text-xs font-bold"
                title="تخطي"
              >
                ⏭
              </button>
            </div>
          </div>
        );
      })()}

      {/* Street Brush Mode Banner */}
      {streetBrushMode && (
        <div className="fixed top-16 inset-x-3 z-[1500] bg-[#10161df2] border border-[#2ecc71] rounded-2xl p-2.5 flex items-center justify-between gap-2 no-print">
          <div className="text-xs sm:text-sm font-bold">🖌️ وضع تلوين الشوارع اليدوي: انقر على أي شارع لتلوينه أو إلغاء تلوينه</div>
          <button onClick={() => setStreetBrushMode(false)} className="px-3 py-1.5 bg-[#2ecc71] text-[#06210f] rounded-xl text-xs font-bold">
            إنهاء
          </button>
        </div>
      )}

      {/* Draw Boundary Bar */}
      {drawMode && (
        <div className="fixed top-16 inset-x-3 z-[1500] bg-[#10161df2] border border-ac rounded-2xl p-3 space-y-2 no-print">
          <div className="text-sm font-bold">
            ✏️ وضع رسم حدود الحي: <span className="text-ac">{drawNb}</span> — انقر على الخريطة لإضافة نقاط ({drawPts.length})
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setDrawPts((p) => p.slice(0, -1))}
              className="flex-1 min-h-[40px] bg-card border border-line rounded-xl text-sm font-bold"
            >
              ↩ تراجع نقطة
            </button>
            <button
              onClick={async () => {
                if (drawPts.length < 3) return showToast('أضف 3 نقاط على الأقل');
                const ring = [...drawPts, drawPts[0]];
                localStorage.setItem('bd_' + drawNb, JSON.stringify([ring]));
                localStorage.setItem('bd_src_' + drawNb, 'manual');
                if (isAdmin) {
                  await sb.from('neighborhoods').update({ boundary: [ring], boundary_source: 'manual' }).eq('name_ar', drawNb);
                }
                setDrawMode(false);
                setDrawPts([]);
                setBoundaryVersion((v) => v + 1);
                showToast(`✔ تم حفظ حدود «${drawNb}»`);
              }}
              className="flex-1 min-h-[40px] bg-[#2ecc71] text-[#06210f] rounded-xl text-sm font-bold"
            >
              ✔ حفظ الحدود
            </button>
            <button
              onClick={() => {
                setDrawMode(false);
                setDrawPts([]);
              }}
              className="flex-1 min-h-[40px] bg-[#ff5252] text-white rounded-xl text-sm font-bold"
            >
              ✕ إلغاء
            </button>
          </div>
        </div>
      )}

      {/* Left FABs */}
      <div className="fixed z-[1000] start-3 bottom-4 flex flex-col gap-2 no-print">
        <button
          onClick={toggleTracking}
          className={`min-w-[52px] min-h-[52px] rounded-full text-xl shadow-lg font-bold ${
            tracking ? 'bg-[#ff5252] text-white' : 'bg-ac text-black'
          }`}
          title="تتبع GPS"
        >
          {tracking ? '⏹' : '▶'}
        </button>
        <button
          onClick={() => {
            setFormDraft({ neighborhood: selectedNb || detectedNb || NEIGHBORHOODS[0] });
            setSheet('form');
          }}
          className="min-w-[52px] min-h-[52px] rounded-full text-xl bg-card border border-line shadow-lg"
          title="إضافة عميل"
        >
          ＋
        </button>
        <button
          onClick={() => setSheet('list')}
          className="relative min-w-[52px] min-h-[52px] rounded-full text-xl bg-card border border-line shadow-lg"
          title="العملاء"
        >
          ☰
          {followUpCount > 0 && (
            <span className="absolute -top-1 -end-1 bg-[#ff5252] text-white text-[11px] min-w-[20px] h-5 rounded-full px-1 flex items-center justify-center font-bold">
              {followUpCount > 99 ? '99+' : followUpCount}
            </span>
          )}
        </button>
        <button
          onClick={() => setSheet('plan')}
          className="min-w-[52px] min-h-[52px] rounded-full text-xl bg-card border border-line shadow-lg"
          title="خطة اليوم"
        >
          📅
        </button>
        <button
          onClick={() => setSheet('debts')}
          className="min-w-[52px] min-h-[52px] rounded-full text-xl bg-card border border-line shadow-lg"
          title="المستحقات"
        >
          💰
        </button>
        <button
          onClick={() => setSheet('reports')}
          className="min-w-[52px] min-h-[52px] rounded-full text-xl bg-card border border-line shadow-lg"
          title="التقارير"
        >
          📊
        </button>
        <button
          onClick={() => setSheet('sync')}
          className="min-w-[52px] min-h-[52px] rounded-full text-xl bg-card border border-line shadow-lg"
          title="المزامنة والإعدادات"
        >
          🔄
        </button>
      </div>

      {/* Right FABs */}
      <div className="fixed z-[1000] end-3 bottom-4 flex flex-col gap-2 no-print">
        {tracking && (
          <button
            onClick={() => setScreenDimmed(true)}
            className="min-w-[52px] min-h-[52px] rounded-full text-xl bg-black border border-ac text-ac shadow-lg"
            title="إطفاء الشاشة لتوفير البطارية"
          >
            🌙
          </button>
        )}
        <button
          onClick={() => setSheet('layers')}
          className="min-w-[52px] min-h-[52px] rounded-full text-xl bg-card border border-line shadow-lg"
          title="طبقات الخريطة"
        >
          🗺️
        </button>
        <button
          onClick={() => {
            if (!me) return showToast('فعّل GPS أو حدد موقعك أولًا');
            setSheet('nearby');
          }}
          className="min-w-[52px] min-h-[52px] rounded-full text-xl bg-card border border-line shadow-lg"
          title="عملاء قريبون"
        >
          📍
        </button>
      </div>

      {/* SW Update Banner */}
      {updateAvailable && (
        <div className="fixed bottom-20 inset-x-4 z-[3400] bg-card2 border border-ac rounded-xl p-3 flex items-center justify-between gap-2 no-print">
          <span className="text-sm font-bold">يتوفر تحديث جديد للتطبيق</span>
          <button onClick={() => window.location.reload()} className="bg-ac text-black px-3 py-1.5 rounded-lg text-xs font-bold">
            تحديث الآن
          </button>
        </div>
      )}

      {/* Toast */}
      {toastMsg && (
        <div className="fixed top-16 inset-x-4 z-[3500] bg-[#0b0f14f2] border border-ac rounded-xl px-4 py-2.5 text-center text-sm font-bold shadow-xl no-print">
          {toastMsg}
        </div>
      )}

      {/* Login Overlay */}
      {authChecked && !user && (
        <div className="fixed inset-0 z-[5000] bg-bg flex flex-col items-center justify-center p-6 text-center gap-4">
          <h2 className="text-2xl font-extrabold text-ac">
            <bdi dir="ltr">Van Sales</bdi> حمص الشرقية
          </h2>
          <p className="text-sm text-[#9aa7b8] max-w-sm">
            سجّل الدخول بحساب المندوب أو المدير للمتابعة والمزامنة السحابية.
          </p>
          <button
            onClick={async () => {
              const { error } = await sb.auth.signInWithOAuth({
                provider: 'google',
                options: { redirectTo: window.location.origin + window.location.pathname },
              });
              if (error) setLoginErr(error.message);
            }}
            className="w-full max-w-xs min-h-[48px] bg-ac text-black rounded-xl font-bold"
          >
            الدخول عبر <bdi dir="ltr">Google</bdi>
          </button>
          <div className="w-full max-w-xs border-t border-line pt-3 space-y-2">
            <input
              dir="ltr"
              type="email"
              placeholder="البريد الإلكتروني"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              className="w-full bg-card border border-line rounded-xl p-2.5 text-left"
            />
            <input
              dir="ltr"
              type="password"
              placeholder="كلمة المرور"
              value={loginPass}
              onChange={(e) => setLoginPass(e.target.value)}
              className="w-full bg-card border border-line rounded-xl p-2.5 text-left"
            />
            <button
              onClick={async () => {
                setLoginErr('');
                const { error } = await sb.auth.signInWithPassword({ email: loginEmail, password: loginPass });
                if (error) setLoginErr(error.message);
              }}
              className="w-full min-h-[44px] bg-card border border-line rounded-xl font-bold text-sm"
            >
              تسجيل الدخول بالبريد
            </button>
          </div>
          {loginErr && <p className="text-sm text-[#ff5252]">{loginErr}</p>}
        </div>
      )}

      {/* AMOLED Screen-Off Battery Saver Overlay */}
      {screenDimmed && (
        <div
          onDoubleClick={() => setScreenDimmed(false)}
          className="fixed inset-0 z-[5200] bg-black flex flex-col items-center justify-center p-6 text-center select-none"
        >
          <div className="text-neutral-600 text-xs mb-2">وضع توفير البطارية (<bdi dir="ltr">AMOLED</bdi>)</div>
          <div className="text-neutral-400 text-3xl font-mono font-bold mb-1">
            {(trackDist / 1000).toFixed(2)} km
          </div>
          <div className="text-neutral-600 text-xs mb-8">التتبع وتلوين الشوارع يعملان بالخلفية</div>
          <button
            onClick={() => setScreenDimmed(false)}
            className="px-5 py-3 rounded-2xl border border-neutral-800 text-neutral-400 text-sm"
          >
            👆 اضغط هنا أو انقر مرتين لإضاءة الشاشة
          </button>
        </div>
      )}

      {/* PIN Lock Overlay */}
      {pinLocked && (
        <div className="fixed inset-0 z-[5100] bg-bg flex flex-col items-center justify-center p-6 text-center gap-4">
          <h3 className="text-xl font-bold">🔒 التطبيق مقفل</h3>
          <p className="text-sm text-[#9aa7b8]">أدخل رمز <bdi dir="ltr">PIN</bdi> المكون من 4 أرقام</p>
          <input
            dir="ltr"
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            className="w-44 bg-card border border-line rounded-xl p-3 text-center text-2xl tracking-[0.5em] font-mono"
          />
          <button
            onClick={async () => {
              if ((await hashPin(pinInput.trim())) === localStorage.pinHash) {
                setPinLocked(false);
                setPinErr('');
              } else {
                setPinErr('رمز غير صحيح');
              }
            }}
            className="w-44 min-h-[46px] bg-ac text-black rounded-xl font-bold"
          >
            فتح القفل
          </button>
          {pinErr && <p className="text-sm text-[#ff5252]">{pinErr}</p>}
        </div>
      )}

      {/* Bottom Sheet */}
      {sheet && (
        <div className="fixed inset-x-0 bottom-0 z-[2000] max-h-[88vh] overflow-y-auto bg-[#10161d] border-t-2 border-line rounded-t-3xl p-4 pb-8 shadow-2xl">
          {sheet === 'form' && (
            <CustomerFormModal
              initial={formDraft}
              existingCustomers={customers}
              onPickOnMap={(d) => {
                setFormDraft(d);
                setSheet(null);
                setPickLocationMode(true);
                showToast('اضغط على موقع المحل في الخريطة');
              }}
              onSave={async (d) => {
                await saveEntity('customers', d);
                setSheet(null);
                await refresh();
                showToast('✔ تم حفظ العميل');
              }}
              onClose={() => setSheet(null)}
              onToast={showToast}
            />
          )}

          {sheet === 'card' && activeCustomer && (
            <div>
              <div className="flex justify-between items-center mb-2">
                <h3 className="text-lg font-bold">ملف العميل</h3>
                <button onClick={() => setSheet(null)} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">✕</button>
              </div>
              <CustomerCard
                customer={activeCustomer}
                visits={visits}
                receivables={receivables}
                overdueDays={settings.overdue_days}
                me={me}
                showHistory
                onVisit={(c) => { setActiveCustomer(c); setSheet('visit'); }}
                onLocate={(c) => { setSheet(null); if (c.lat != null && c.lng != null) mapRef.current?.setView([c.lat, c.lng], 18); }}
                onOpenCard={() => {}}
                onEdit={(c) => { setFormDraft(c); setSheet('form'); }}
                onDelete={async (c) => {
                  if (confirm(`حذف «${c.shop_name}»؟`)) {
                    await softDeleteEntity('customers', c);
                    setSheet(null);
                    await refresh();
                  }
                }}
              />
            </div>
          )}

          {sheet === 'visit' && activeCustomer && (
            <VisitModal
              customer={activeCustomer}
              products={products}
              me={me}
              onSave={async (v) => {
                await saveEntity('visits', v);
                setSheet(null);
                await refresh();
                showToast('✔ تم تسجيل الزيارة (يمكن التراجع من ملخص اليوم)');
              }}
              onClose={() => setSheet(null)}
              onToast={showToast}
            />
          )}

          {sheet === 'list' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">العملاء ({filteredList.length})</h3>
                <button onClick={() => setSheet(null)} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">✕</button>
              </div>
              <input
                dir="rtl"
                placeholder="🔍 بحث بالاسم أو الهاتف أو الرقم أو الشارع"
                value={qFilter}
                onChange={(e) => setQFilter(e.target.value)}
                className="w-full text-right bg-card border border-line rounded-xl p-2.5 min-h-[44px]"
              />
              <div className="flex flex-wrap gap-1.5 items-center">
                <select
                  dir="rtl"
                  value={gradeFilter}
                  onChange={(e) => setGradeFilter(e.target.value)}
                  className="bg-card border border-line rounded-xl px-2 py-1 text-sm"
                >
                  <option value="">كل التصنيفات</option>
                  <option value="A">A</option>
                  <option value="B">B</option>
                  <option value="C">C</option>
                </select>
                {[
                  ['مدين', onlyDebt, setOnlyDebt],
                  ['يحتاج زيارة', onlyNeed, setOnlyNeed],
                  ['VIP', onlyVip, setOnlyVip],
                ].map(([label, val, setter]: any) => (
                  <label key={label} className="inline-flex items-center gap-1 bg-card border border-line rounded-full px-3 py-1 text-xs cursor-pointer">
                    <input type="checkbox" checked={val} onChange={(e) => setter(e.target.checked)} />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <div className="flex gap-1.5 flex-wrap">
                <button onClick={() => setSheet('today')} className="flex-1 min-h-[40px] bg-card border border-line rounded-xl text-xs font-bold">📤 ملخص اليوم</button>
                <button onClick={() => setSheet('followups')} className="flex-1 min-h-[40px] bg-card border border-line rounded-xl text-xs font-bold">🔔 المتابعات</button>
                <button onClick={() => setSheet('trash')} className="flex-1 min-h-[40px] bg-card border border-line rounded-xl text-xs font-bold">🗑 المحذوفات</button>
              </div>
              <div className="flex gap-1.5 flex-wrap">
                <button onClick={exportJSON} className="flex-1 min-h-[40px] bg-card border border-line rounded-xl text-xs font-bold">💾 تصدير JSON</button>
                <label className="flex-1 min-h-[40px] bg-card border border-line rounded-xl text-xs font-bold flex items-center justify-center cursor-pointer">
                  <span>📥 استيراد JSON</span>
                  <input type="file" accept=".json" className="hidden" onChange={(e) => e.target.files?.[0] && importJSON(e.target.files[0])} />
                </label>
                <label className="flex-1 min-h-[40px] bg-card border border-line rounded-xl text-xs font-bold flex items-center justify-center cursor-pointer">
                  <span>📊 استيراد Excel</span>
                  <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => e.target.files?.[0] && importCSV(e.target.files[0])} />
                </label>
              </div>
              {filteredList.length ? (
                filteredList.map((c) => (
                  <CustomerCard
                    key={c.id}
                    customer={c}
                    visits={visits}
                    receivables={receivables}
                    overdueDays={settings.overdue_days}
                    me={me}
                    onVisit={(x) => { setActiveCustomer(x); setSheet('visit'); }}
                    onLocate={(x) => { setSheet(null); if (x.lat != null && x.lng != null) mapRef.current?.setView([x.lat, x.lng], 18); }}
                    onOpenCard={(x) => { setActiveCustomer(x); setSheet('card'); }}
                    onEdit={(x) => { setFormDraft(x); setSheet('form'); }}
                    onDelete={async (x) => {
                      if (confirm(`حذف «${x.shop_name}»؟`)) {
                        await softDeleteEntity('customers', x);
                        await refresh();
                      }
                    }}
                  />
                ))
              ) : (
                <p className="text-sm text-[#9aa7b8]">لا يوجد عملاء مطابقون.</p>
              )}
            </div>
          )}

          {sheet === 'plan' && (
            <PlanSheet
              customers={customers}
              visits={visits}
              streets={streets}
              receivables={receivables}
              selectedNbs={planNbs}
              customOrderIds={planOrderIds}
              skippedIds={skippedIds}
              dailyTargetVisits={settings.daily_target_visits}
              overdueDays={settings.overdue_days}
              me={me}
              onToggleNb={(n) => {
                setPlanOrderIds([]);
                setPlanNbs((prev) => (prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n]));
              }}
              onUpdateOrder={setPlanOrderIds}
              onSkipCustomer={(id) => setSkippedIds((prev) => [...prev, id])}
              onSavePlan={async (targetIds) => {
                const saved = await saveEntity('plans', {
                  ...(currentPlan || {}),
                  plan_date: todayStr,
                  nbs: planNbs,
                  target_customer_ids: targetIds,
                  status: 'active',
                });
                setCurrentPlan(saved as DailyPlan);
                await refresh();
                showToast('✔ تم حفظ خطة اليوم');
              }}
              onNewCycle={() => {
                if (confirm('بدء دورة زيارة جديدة؟')) {
                  localStorage.cycle0 = new Date().toISOString();
                  refresh();
                }
              }}
              onVisit={(c) => { setActiveCustomer(c); setSheet('visit'); }}
              onLocate={(c) => { setSheet(null); if (c.lat != null && c.lng != null) mapRef.current?.setView([c.lat, c.lng], 18); }}
              onOpenCard={(c) => { setActiveCustomer(c); setSheet('card'); }}
              onEdit={(c) => { setFormDraft(c); setSheet('form'); }}
              onDelete={async (c) => {
                if (confirm(`حذف «${c.shop_name}»؟`)) {
                  await softDeleteEntity('customers', c);
                  await refresh();
                }
              }}
              onClose={() => setSheet(null)}
            />
          )}

          {sheet === 'debts' && (
            <DebtsSheet
              customers={customers}
              visits={visits}
              receivables={receivables}
              onPayDebt={async (cid, amt) => {
                await saveEntity('receivables', {
                  customer_id: cid,
                  type: 'payment_received',
                  amount: -amt,
                  occurred_at: new Date().toISOString(),
                });
                await refresh();
                showToast('✔ تم تسجيل الدفعة');
              }}
              onClose={() => setSheet(null)}
            />
          )}

          {sheet === 'products' && (
            <ProductsSheet
              products={products}
              onAdd={async (p) => {
                await saveEntity('products', p);
                await refresh();
                showToast('✔ تم إضافة المنتج');
              }}
              onDelete={async (p) => {
                await softDeleteEntity('products', p);
                await refresh();
              }}
              onClose={() => setSheet(null)}
            />
          )}

          {sheet === 'reports' && (
            <ReportsSheet
              customers={customers}
              visits={visits}
              tracks={tracks}
              streets={streets}
              receivables={receivables}
              onClose={() => setSheet(null)}
            />
          )}

          {sheet === 'settings' && (
            <SettingsSheet
              settings={settings}
              counts={{ customers: customers.length, visits: visits.length, streets: streets.length }}
              onSaveSettings={(s) => {
                setSettings(s);
                localStorage.cfg = JSON.stringify(s);
              }}
              onClearTiles={async () => {
                await caches.delete('vs-tiles');
                showToast('✔ تم مسح كاش الخريطة');
              }}
              onClose={() => setSheet(null)}
              onToast={showToast}
            />
          )}

          {sheet === 'sync' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">🔄 المزامنة والإدارة</h3>
                <button onClick={() => setSheet(null)} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">✕</button>
              </div>
              <div className="bg-card border border-line rounded-xl p-3 text-sm space-y-1">
                <div>الحساب: <bdi dir="ltr" className="font-mono">{user?.email || '—'}</bdi></div>
                <div>بانتظار الرفع: <bdi dir="ltr" className="font-bold">{queueCount}</bdi></div>
                <div className="text-xs text-[#9aa7b8]">
                  آخر مزامنة: {localStorage.lastSync ? new Date(localStorage.lastSync).toLocaleString('ar-SY') : '—'}
                </div>
              </div>
              <button onClick={() => handleSync()} className="w-full min-h-[48px] bg-ac text-black rounded-xl font-bold">
                🔄 مزامنة الآن
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => setSheet('products')} className="min-h-[44px] bg-card border border-line rounded-xl font-bold text-sm">📦 المنتجات</button>
                <button onClick={() => setSheet('settings')} className="min-h-[44px] bg-card border border-line rounded-xl font-bold text-sm">⚙️ الإعدادات والصحة</button>
              </div>
              <button onClick={() => setSheet('guide')} className="w-full min-h-[44px] bg-card2 border border-line rounded-xl font-bold text-sm">
                📖 دليل الاستخدام السريع (مثال وادي الذهب)
              </button>
              {isAdmin && (
                <button onClick={() => setSheet('admin')} className="w-full min-h-[46px] bg-[#ff8a3d] text-black rounded-xl font-bold">
                  🧭 لوحة الإدارة المركزية (20+ مندوب)
                </button>
              )}
              <button
                onClick={async () => {
                  await sb.auth.signOut();
                  setSheet(null);
                }}
                className="w-full min-h-[44px] bg-[#ff5252] text-white rounded-xl font-bold text-sm"
              >
                تسجيل الخروج
              </button>
            </div>
          )}

          {sheet === 'admin' && isAdmin && (
            <AdminPortal
              onDrawBoundary={(n) => {
                setSheet(null);
                setSelectedNb(n);
                setDrawNb(n);
                setDrawPts([]);
                setDrawMode(true);
              }}
              onBoundariesUpdated={() => setBoundaryVersion((v) => v + 1)}
              onDataChanged={refresh}
              googlePlacesKey={settings.google_places_key}
              onClose={() => setSheet(null)}
              onToast={showToast}
            />
          )}

          {sheet === 'layers' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">🗺️ طبقات الخريطة والحدود</h3>
                <button onClick={() => setSheet(null)} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">✕</button>
              </div>
              <div>
                <label className="block text-xs text-[#9aa7b8] mb-1">خلفية الخريطة</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(Object.keys(TILE_LAYERS) as (keyof typeof TILE_LAYERS)[]).map((k) => (
                    <button
                      key={k}
                      onClick={() => {
                        const next = { ...settings, base_layer: k };
                        setSettings(next);
                        localStorage.cfg = JSON.stringify(next);
                      }}
                      className={`min-h-[40px] rounded-xl text-xs font-bold border ${
                        settings.base_layer === k ? 'bg-ac text-black border-ac' : 'bg-card border-line'
                      }`}
                    >
                      {TILE_LAYERS[k].label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['customers', 'العملاء'],
                    ['cluster', 'تجميع العلامات'],
                    ['streets', 'الشوارع'],
                    ['boundaries', 'الحدود'],
                    ['tracks', 'المسارات السابقة'],
                    ['heat', 'خريطة حرارية'],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k} className="inline-flex items-center gap-1.5 bg-card border border-line rounded-full px-3 py-1.5 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={layerVis[k]}
                      onChange={(e) => setLayerVis({ ...layerVis, [k]: e.target.checked })}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <div className="border-t border-line pt-2 space-y-2">
                <div className="text-sm font-bold">أدوات الحي: {selectedNb || 'اختر حيًا من الأعلى'}</div>
                <div className="flex gap-2">
                  <button
                    disabled={!selectedNb}
                    onClick={() => {
                      setSheet(null);
                      setDrawNb(selectedNb);
                      setDrawPts([]);
                      setDrawMode(true);
                    }}
                    className="flex-1 min-h-[42px] bg-ac text-black rounded-xl text-xs font-bold disabled:opacity-40"
                  >
                    ✏️ رسم الحدود يدويًا
                  </button>
                  <button
                    disabled={!selectedNb}
                    onClick={async () => {
                      localStorage.removeItem('bd_' + selectedNb);
                      setSheet(null);
                      await handleSelectNb(selectedNb);
                    }}
                    className="flex-1 min-h-[42px] bg-card border border-line rounded-xl text-xs font-bold disabled:opacity-40"
                  >
                    🔄 إعادة جلب من <bdi dir="ltr">OSM</bdi>
                  </button>
                </div>
                <button
                  disabled={!selectedNb}
                  onClick={async () => {
                    if (!selectedNb || !mapRef.current) return;
                    setSheet(null);
                    try {
                      showToast(`جارٍ جلب شوارع «${selectedNb}»…`);
                      const ring = BUILT_IN_BOUNDARIES[selectedNb]?.[0];
                      const targetBounds = ring?.length ? L.latLngBounds(ring) : mapRef.current.getBounds();
                      const existingOsm = new Set(streets.filter((s) => s.neighborhood === selectedNb).map((s) => s.osm_id || ''));
                      const maxNum = streets.filter((s) => s.neighborhood === selectedNb).reduce((m, s) => Math.max(m, s.street_number || 0), 0);
                      const newSt = await fetchOverpassStreets(selectedNb, targetBounds, existingOsm, maxNum);
                      for (const st of newSt) await saveEntity('streets', st);
                      await refresh();
                      showToast(`✔ تم جلب ${newSt.length} شارعًا`);
                    } catch (e: any) {
                      showToast('تعذر جلب الشوارع: ' + (e?.message || e));
                    }
                  }}
                  className="w-full min-h-[42px] bg-[#2ecc71] text-[#06210f] rounded-xl text-xs font-bold disabled:opacity-40"
                >
                  🛣️ جلب شبكة شوارع الحي
                </button>
                <button
                  onClick={() => {
                    setSheet(null);
                    setStreetBrushMode((v) => !v);
                  }}
                  className={`w-full min-h-[42px] rounded-xl text-xs font-bold border ${
                    streetBrushMode ? 'bg-[#ff8a3d] text-black border-[#ff8a3d]' : 'bg-card border-line'
                  }`}
                >
                  {streetBrushMode ? '🖌️ إيقاف فرشاة تلوين الشوارع' : '🖌️ تلوين / إلغاء تلوين الشوارع يدويًا'}
                </button>
              </div>
            </div>
          )}

          {sheet === 'street' && activeStreet && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">🛣️ {activeStreet.name} (<bdi dir="ltr">#{activeStreet.street_number}</bdi>)</h3>
                <button onClick={() => setSheet(null)} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">✕</button>
              </div>
              <div className="text-sm text-[#9aa7b8]">
                {activeStreet.neighborhood} • {activeStreet.street_type} • الطول: {activeStreet.length_m}م
              </div>
              <div className="flex gap-2">
                <button
                  onClick={async () => {
                    await saveEntity('streets', { ...activeStreet, status: 'completed' });
                    await saveEntity('street_visits', {
                      street_id: activeStreet.id,
                      completed_at: new Date().toISOString(),
                      method: 'manual',
                      coverage_pct: 100,
                    });
                    setSheet(null);
                    await refresh();
                    showToast('✔ تم تحديد الشارع كمكتمل');
                  }}
                  className="flex-1 min-h-[44px] bg-[#2ecc71] text-[#06210f] rounded-xl font-bold text-sm"
                >
                  ✔ تحديد كمكتمل
                </button>
                <button
                  onClick={async () => {
                    await saveEntity('streets', { ...activeStreet, status: 'pending' });
                    setSheet(null);
                    await refresh();
                  }}
                  className="flex-1 min-h-[44px] bg-[#ff8a3d] text-black rounded-xl font-bold text-sm"
                >
                  ↩ إعادة تعيين
                </button>
              </div>
            </div>
          )}

          {sheet === 'nearby' && me && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">📍 عملاء قريبون (250م)</h3>
                <button onClick={() => setSheet(null)} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">✕</button>
              </div>
              {customers
                .filter((c) => c.lat != null && c.lng != null)
                .map((c) => ({ c, d: haversineMeters(me, [c.lat!, c.lng!]) }))
                .filter((x) => x.d <= 250)
                .sort((a, b) => a.d - b.d)
                .map((x, idx) => (
                  <CustomerCard
                    key={x.c.id}
                    customer={x.c}
                    visits={visits}
                    receivables={receivables}
                    overdueDays={settings.overdue_days}
                    me={me}
                    index={idx + 1}
                    onVisit={(c) => { setActiveCustomer(c); setSheet('visit'); }}
                    onLocate={(c) => { setSheet(null); mapRef.current?.setView([c.lat!, c.lng!], 18); }}
                    onOpenCard={(c) => { setActiveCustomer(c); setSheet('card'); }}
                    onEdit={(c) => { setFormDraft(c); setSheet('form'); }}
                    onDelete={async (c) => { if (confirm(`حذف «${c.shop_name}»؟`)) { await softDeleteEntity('customers', c); await refresh(); } }}
                  />
                ))}
            </div>
          )}

          {sheet === 'followups' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">🔔 تنبيهات المتابعة</h3>
                <button onClick={() => setSheet(null)} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">✕</button>
              </div>
              {customers
                .filter((c) => needsVisit(c, visits, settings.overdue_days))
                .slice(0, 30)
                .map((c) => (
                  <CustomerCard
                    key={c.id}
                    customer={c}
                    visits={visits}
                    receivables={receivables}
                    overdueDays={settings.overdue_days}
                    me={me}
                    onVisit={(x) => { setActiveCustomer(x); setSheet('visit'); }}
                    onLocate={(x) => { setSheet(null); if (x.lat != null && x.lng != null) mapRef.current?.setView([x.lat, x.lng], 18); }}
                    onOpenCard={(x) => { setActiveCustomer(x); setSheet('card'); }}
                    onEdit={(x) => { setFormDraft(x); setSheet('form'); }}
                    onDelete={async (x) => { if (confirm(`حذف «${x.shop_name}»؟`)) { await softDeleteEntity('customers', x); await refresh(); } }}
                  />
                ))}
            </div>
          )}

          {sheet === 'today' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">📤 ملخص اليوم</h3>
                <button onClick={() => setSheet(null)} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">✕</button>
              </div>
              <pre className="bg-card border border-line rounded-xl p-3 text-sm whitespace-pre-wrap font-sans">
                {todaySummaryText}
              </pre>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(todaySummaryText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="block"
              >
                <button className="w-full min-h-[46px] bg-[#2ecc71] text-[#06210f] rounded-xl font-bold">
                  📤 مشاركة عبر واتساب
                </button>
              </a>
              {todayVisits.map((v) => {
                const c = customers.find((x) => x.id === v.customer_id);
                const canUndo = Date.now() - Date.parse(v.visited_at) <= (settings.undo_window_min || 10) * 60000;
                return (
                  <div key={v.id} className="bg-card border border-line rounded-xl p-3 flex items-center justify-between">
                    <div className="text-sm">
                      <b>{c?.shop_name || '؟'}</b> — {v.purchased ? `اشترى ${v.order_total || 0}` : 'لم يشترِ'}
                    </div>
                    {canUndo && (
                      <button
                        onClick={async () => {
                          await softDeleteEntity('visits', v);
                          await refresh();
                        }}
                        className="bg-[#ff5252] text-white px-3 py-1.5 rounded-lg text-xs font-bold"
                      >
                        ↩ تراجع
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {sheet === 'tourSummary' && lastTourStats && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">🏁 ملخص نهاية الجولة</h3>
                <button onClick={() => setSheet(null)} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">✕</button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-card border border-line rounded-xl p-3 text-center">
                  <div className="text-xs text-[#9aa7b8]">المسافة المقطوعة</div>
                  <b className="text-xl text-ac"><bdi dir="ltr">{lastTourStats.distKm} كم</bdi></b>
                </div>
                <div className="bg-card border border-line rounded-xl p-3 text-center">
                  <div className="text-xs text-[#9aa7b8]">زيارات اليوم</div>
                  <b className="text-xl text-[#2ecc71]"><bdi dir="ltr">{todayVisits.length}</bdi></b>
                </div>
                <div className="bg-card border border-line rounded-xl p-3 text-center">
                  <div className="text-xs text-[#9aa7b8]">المبيعات</div>
                  <b className="text-xl"><bdi dir="ltr">{todayTotalSales}</bdi></b>
                </div>
                <div className="bg-card border border-line rounded-xl p-3 text-center">
                  <div className="text-xs text-[#9aa7b8]">النقد المحصّل</div>
                  <b className="text-xl text-[#2ecc71]"><bdi dir="ltr">{todayTotalCash}</bdi></b>
                </div>
              </div>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(todaySummaryText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="block"
              >
                <button className="w-full min-h-[46px] bg-[#2ecc71] text-[#06210f] rounded-xl font-bold">
                  📤 مشاركة ملخص الجولة عبر واتساب
                </button>
              </a>
            </div>
          )}

          {sheet === 'guide' && (
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">📖 دليل الاستخدام اليومي (مثال: وادي الذهب)</h3>
                <button onClick={() => setSheet(null)} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">✕</button>
              </div>
              <div className="bg-card border border-line rounded-xl p-3 space-y-2">
                <b className="text-ac">1️⃣ تحضير الحي والشوارع (مرة واحدة):</b>
                <p className="text-[#9aa7b8]">اختر «وادي الذهب» من القائمة العلوية ← اضغط 🗺️ ← «🛣️ جلب شبكة شوارع الحي» لتظهر الشوارع باللون الرمادي.</p>
              </div>
              <div className="bg-card border border-line rounded-xl p-3 space-y-2">
                <b className="text-ac">2️⃣ رسم خطة اليوم الذكية:</b>
                <p className="text-[#9aa7b8]">اضغط 📅 ← اختر «وادي الذهب» ← فعّل «⚡ أولوية ذكية» ليتم ترتيب المحلات (الديون وVIP أولًا) بأقصر مسار، ثم اضغط «💾 حفظ الخطة».</p>
              </div>
              <div className="bg-card border border-line rounded-xl p-3 space-y-2">
                <b className="text-ac">3️⃣ الانطلاق في الجولة وتوفير البطارية:</b>
                <p className="text-[#9aa7b8]">اضغط ▶ لبدء تتبع GPS وتلوين الشوارع تلقائيًا. يمكنك الضغط على 🌙 لإطفاء الشاشة (AMOLED) وتوفير البطارية أثناء القيادة. سيظهر شريط «التوزيع السريع» بالأعلى للمحل التالي مع زر 🧭 للملاحة و✔ لتسجيل الزيارة.</p>
              </div>
              <div className="bg-card border border-line rounded-xl p-3 space-y-2">
                <b className="text-ac">4️⃣ نهاية اليوم والمزامنة:</b>
                <p className="text-[#9aa7b8]">اضغط ⏹ لإيقاف التتبع ورؤية ملخص الجولة، ثم راجع 💰 المستحقات لتسوية الصندوق، واضغط 🔄 لمزامنة كل البيانات مع السحابة.</p>
              </div>
            </div>
          )}

          {sheet === 'trash' && (
            <TrashView
              onRestored={refresh}
              onClose={() => setSheet(null)}
              onToast={showToast}
            />
          )}
        </div>
      )}
    </div>
  );
}

function TrashView({
  onRestored,
  onClose,
  onToast,
}: {
  onRestored: () => Promise<void>;
  onClose: () => void;
  onToast: (m: string) => void;
}) {
  const [delC, setDelC] = useState<Customer[]>([]);
  const [delV, setDelV] = useState<Visit[]>([]);

  const load = async () => {
    setDelC((await getAll<Customer>('customers')).filter((x) => x.deleted_at));
    setDelV((await getAll<Visit>('visits')).filter((x) => x.deleted_at));
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold">🗑 سلة المحذوفات</h3>
        <button onClick={onClose} className="min-w-[44px] min-h-[44px] bg-card border border-line rounded-xl">✕</button>
      </div>
      <h4 className="font-bold text-sm">عملاء محذوفون ({delC.length})</h4>
      {delC.map((c) => (
        <div key={c.id} className="bg-card border border-line rounded-xl p-2.5 flex items-center justify-between">
          <b>{c.shop_name}</b>
          <button
            onClick={async () => {
              await saveEntity('customers', { ...c, deleted_at: null });
              await load();
              await onRestored();
              onToast('✔ تم الاسترجاع');
            }}
            className="bg-[#2ecc71] text-[#06210f] px-3 py-1.5 rounded-lg text-xs font-bold"
          >
            ↩ استرجاع
          </button>
        </div>
      ))}
      <h4 className="font-bold text-sm">زيارات محذوفة ({delV.length})</h4>
      {delV.slice(0, 20).map((v) => (
        <div key={v.id} className="bg-card border border-line rounded-xl p-2.5 flex items-center justify-between">
          <span className="text-sm">
            {new Date(v.visited_at).toLocaleDateString('ar-SY')} — {v.purchased ? 'شراء' : 'بدون شراء'}
          </span>
          <button
            onClick={async () => {
              await saveEntity('visits', { ...v, deleted_at: null });
              await load();
              await onRestored();
              onToast('✔ تم الاسترجاع');
            }}
            className="bg-[#2ecc71] text-[#06210f] px-3 py-1.5 rounded-lg text-xs font-bold"
          >
            ↩ استرجاع
          </button>
        </div>
      ))}
    </div>
  );
}
