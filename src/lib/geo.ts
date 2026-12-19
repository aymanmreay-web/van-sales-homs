import L from 'leaflet';
import { NEIGHBORHOODS } from '../constants';
import type { Customer } from '../types';
import builtInBoundaries from '../data/boundaries.json';

export const BUILT_IN_BOUNDARIES = builtInBoundaries as unknown as Record<string, [number, number][][]>;

const OVS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

export async function ovRings(q: string): Promise<[number, number][][]> {
  let why = '';
  const mk = (a: [number, number][][]) => a.filter((r) => r.length > 1);
  for (const u of OVS) {
    try {
      const r = await fetch(u, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(q),
      });
      const t = (await r.text()).trim();
      if (!r.ok) {
        why = 'HTTP ' + r.status;
        continue;
      }
      if (t[0] === '{') {
        const j = JSON.parse(t);
        const rs: [number, number][][] = [];
        (j.elements || []).forEach((e: any) => {
          if (e.type === 'way' && e.geometry) rs.push(e.geometry.map((p: any) => [p.lat, p.lon]));
          if (e.type === 'relation')
            (e.members || []).forEach((m: any) => {
              if (m.geometry && m.role !== 'inner') rs.push(m.geometry.map((p: any) => [p.lat, p.lon]));
            });
        });
        return mk(rs);
      }
      const d = new DOMParser().parseFromString(t, 'text/xml');
      if (d.querySelector('parsererror') || d.querySelector('html')) {
        why = t.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 90);
        continue;
      }
      const rm = d.querySelector('remark');
      if (rm && /error|timed out|rate|busy/i.test(rm.textContent || '')) {
        why = (rm.textContent || '').trim().slice(0, 90);
        continue;
      }
      const nd = (el: Element): [number, number][] =>
        [...el.querySelectorAll('nd')].map((n) => [
          +(n.getAttribute('lat') || 0),
          +(n.getAttribute('lon') || 0),
        ]);
      const rs: [number, number][][] = [];
      d.querySelectorAll('osm > way').forEach((w) => rs.push(nd(w)));
      d.querySelectorAll('osm > relation').forEach((rel) =>
        rel.querySelectorAll('member').forEach((m) => {
          if (m.getAttribute('type') === 'way' && m.getAttribute('role') !== 'inner') rs.push(nd(m));
        })
      );
      return mk(rs);
    } catch (e: any) {
      why = String(e?.message || e);
    }
  }
  throw new Error(why || 'تعذر الاتصال بخوادم Overpass');
}

const inHoms = (rs: [number, number][][]) =>
  rs.some((r) => r.some((p) => p[0] > 34.6 && p[0] < 34.9 && p[1] > 36.5 && p[1] < 36.95));

export async function nomRings(n: string): Promise<[number, number][][]> {
  const r = await fetch(
    'https://nominatim.openstreetmap.org/search?format=json&polygon_geojson=1&limit=5&accept-language=ar&q=' +
      encodeURIComponent(n + '، حمص')
  );
  if (!r.ok) return [];
  for (const x of await r.json()) {
    const g = x.geojson;
    if (!g) continue;
    let rs: [number, number][][] = [];
    if (g.type === 'Polygon') rs = [g.coordinates[0].map((c: number[]) => [c[1], c[0]])];
    else if (g.type === 'MultiPolygon')
      rs = g.coordinates.map((p: number[][][]) => p[0].map((c: number[]) => [c[1], c[0]]));
    if (rs.length && inHoms(rs)) return rs;
  }
  return [];
}

export async function getBoundary(n: string, force = false): Promise<[number, number][][]> {
  const k = 'bd_' + n;
  if (!force) {
    try {
      const s = localStorage.getItem(k);
      if (s) return JSON.parse(s);
    } catch {
      // ignore
    }
    if (BUILT_IN_BOUNDARIES[n]?.length) {
      return BUILT_IN_BOUNDARIES[n];
    }
  }
  const bb = '(34.60,36.50,34.90,36.95)';
  const pl2 = '["place"~"suburb|neighbourhood|quarter|city_block|village|locality"]';
  const q = `[timeout:25];(nwr["name:ar"="${n}"]${pl2}${bb};nwr["name"="${n}"]${pl2}${bb};relation["name:ar"="${n}"]["boundary"]${bb};);out geom;`;
  let rings: [number, number][][] = [];
  let err: unknown = null;
  try {
    rings = await ovRings(q);
  } catch (e) {
    err = e;
  }
  if (!rings.length) {
    try {
      rings = await nomRings(n);
    } catch (e) {
      err = err || e;
    }
  }
  if (!rings.length && err) throw err;
  if (rings.length) {
    try {
      localStorage.setItem(k, JSON.stringify(rings));
      localStorage.setItem('bd_src_' + n, 'osm');
    } catch {
      // ignore
    }
  }
  return rings;
}

export function parseKmlOrGeoJson(text: string): { name: string; rings: [number, number][][] }[] {
  const trimmed = text.trim();
  const out: { name: string; rings: [number, number][][] }[] = [];

  if (trimmed.startsWith('{')) {
    const j = JSON.parse(trimmed);
    const features = j.type === 'FeatureCollection' ? j.features : j.type === 'Feature' ? [j] : [];
    for (const f of features) {
      const g = f.geometry;
      if (!g) continue;
      const name = f.properties?.name_ar || f.properties?.name || f.properties?.Name || '';
      if (g.type === 'Polygon') {
        out.push({ name, rings: [g.coordinates[0].map((c: number[]) => [c[1], c[0]])] });
      } else if (g.type === 'MultiPolygon') {
        out.push({
          name,
          rings: g.coordinates.map((p: number[][][]) => p[0].map((c: number[]) => [c[1], c[0]])),
        });
      }
    }
    return out;
  }

  // KML (e.g. from Google My Maps)
  const doc = new DOMParser().parseFromString(trimmed, 'text/xml');
  const placemarks = [...doc.querySelectorAll('Placemark')];
  for (const pm of placemarks) {
    const name = pm.querySelector('name')?.textContent?.trim() || '';
    const coordsEls = [...pm.querySelectorAll('Polygon coordinates')];
    const rings: [number, number][][] = [];
    for (const el of coordsEls) {
      const pts = (el.textContent || '')
        .trim()
        .split(/\s+/)
        .map((pair) => {
          const [lng, lat] = pair.split(',').map(Number);
          return [lat, lng] as [number, number];
        })
        .filter((p) => !Number.isNaN(p[0]) && !Number.isNaN(p[1]));
      if (pts.length >= 3) rings.push(pts);
    }
    if (rings.length) out.push({ name, rings });
  }
  return out;
}

export function pointInRing(pt: [number, number], ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0],
      yi = ring[i][1],
      xj = ring[j][0],
      yj = ring[j][1];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function detectNeighborhood(pt: [number, number] | null): string {
  if (!pt) return '';
  for (const n of NEIGHBORHOODS) {
    try {
      const s = localStorage.getItem('bd_' + n);
      const rs: [number, number][][] | undefined = s ? JSON.parse(s) : BUILT_IN_BOUNDARIES[n];
      if (rs && rs.some((r) => pointInRing(pt, r))) return n;
    } catch {
      // ignore
    }
  }
  return '';
}

export function haversineMeters(a: [number, number], b: [number, number]): number {
  return L.latLng(a[0], a[1]).distanceTo(L.latLng(b[0], b[1]));
}

export function distToPolyMeters(p: [number, number], poly: [number, number][]): number {
  let min = 1e9;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const ab = haversineMeters(a, b);
    let d: number;
    if (ab < 1) {
      d = haversineMeters(p, a);
    } else {
      const t = Math.max(
        0,
        Math.min(
          1,
          ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) /
            ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2)
        )
      );
      d = haversineMeters(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
    if (d < min) min = d;
  }
  return min;
}

export function optimizeRoute2Opt(list: Customer[], startPos: [number, number] | null): Customer[] {
  const withCoords = list.filter((c) => c.lat != null && c.lng != null);
  const withoutCoords = list.filter((c) => c.lat == null || c.lng == null);
  const r: Customer[] = [];
  let cur: [number, number] | null =
    startPos || (withCoords[0] ? [withCoords[0].lat!, withCoords[0].lng!] : null);

  const pool = [...withCoords];
  while (pool.length && cur) {
    let bestIdx = 0;
    let bestDist = 1e18;
    for (let i = 0; i < pool.length; i++) {
      const d = haversineMeters(cur, [pool[i].lat!, pool[i].lng!]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const chosen = pool.splice(bestIdx, 1)[0];
    r.push(chosen);
    cur = [chosen.lat!, chosen.lng!];
  }

  let improved = true;
  let iter = 0;
  while (improved && iter < 25 && r.length > 3) {
    improved = false;
    iter++;
    for (let i = 0; i < r.length - 2; i++) {
      for (let j = i + 2; j < r.length - 1; j++) {
        const d1 =
          haversineMeters([r[i].lat!, r[i].lng!], [r[i + 1].lat!, r[i + 1].lng!]) +
          haversineMeters([r[j].lat!, r[j].lng!], [r[j + 1].lat!, r[j + 1].lng!]);
        const d2 =
          haversineMeters([r[i].lat!, r[i].lng!], [r[j].lat!, r[j].lng!]) +
          haversineMeters([r[i + 1].lat!, r[i + 1].lng!], [r[j + 1].lat!, r[j + 1].lng!]);
        if (d2 < d1) {
          const seg = r.slice(i + 1, j + 1).reverse();
          r.splice(i + 1, j - i, ...seg);
          improved = true;
        }
      }
    }
  }

  return [...r, ...withoutCoords];
}

export async function fetchOverpassStreets(
  nb: string,
  bounds: L.LatLngBounds,
  existingOsmIds: Set<string>,
  startNumber: number
) {
  const bb = `(${bounds.getSouth().toFixed(4)},${bounds.getWest().toFixed(4)},${bounds
    .getNorth()
    .toFixed(4)},${bounds.getEast().toFixed(4)})`;
  const q = `[out:json][timeout:25];way["highway"~"residential|secondary|tertiary|primary|unclassified|living_street"]${bb};out geom;`;
  const r = await fetch(OVS[0], {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(q),
  });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  let num = startNumber;
  const results: {
    neighborhood: string;
    name: string;
    street_type: 'رئيسي' | 'فرعي';
    street_number: number;
    geometry: [number, number][];
    length_m: number;
    source: 'osm';
    osm_id: string;
    status: 'pending';
  }[] = [];
  for (const e of j.elements || []) {
    if (e.type !== 'way' || !e.geometry || e.geometry.length < 2) continue;
    if (existingOsmIds.has(String(e.id))) continue;
    const geom: [number, number][] = e.geometry.map((p: any) => [p.lat, p.lon]);
    let len = 0;
    for (let i = 0; i < geom.length - 1; i++) len += haversineMeters(geom[i], geom[i + 1]);
    num++;
    results.push({
      neighborhood: nb,
      name: e.tags?.['name:ar'] || e.tags?.name || 'شارع ' + num,
      street_type: /primary|secondary/.test(e.tags?.highway || '') ? 'رئيسي' : 'فرعي',
      street_number: num,
      geometry: geom,
      length_m: Math.round(len),
      source: 'osm',
      osm_id: String(e.id),
      status: 'pending',
    });
  }
  return results;
}

export interface DiscoveredPOI {
  name: string;
  shop_type: 'بقالة' | 'سوبرماركت' | 'جملة' | 'كشك' | 'مطعم' | 'أخرى';
  lat: number;
  lng: number;
  source: 'osm' | 'google';
}

export async function fetchNeighborhoodPOIs(
  nb: string,
  bounds: L.LatLngBounds,
  googleKey?: string
): Promise<DiscoveredPOI[]> {
  const ring = BUILT_IN_BOUNDARIES[nb]?.[0] || (() => {
    try {
      const s = localStorage.getItem('bd_' + nb);
      return s ? JSON.parse(s)[0] : null;
    } catch {
      return null;
    }
  })();

  const inPoly = (lat: number, lng: number) => !ring || pointInRing([lat, lng], ring);

  // If Google Places Key is provided, try Google Places API first
  if (googleKey?.trim()) {
    const center = bounds.getCenter();
    const rad = Math.min(3000, Math.round(haversineMeters([bounds.getSouth(), bounds.getWest()], [bounds.getNorth(), bounds.getEast()]) / 2));
    const url = `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${center.lat},${center.lng}&radius=${rad}&type=supermarket|grocery_or_supermarket|convenience_store|shopping_mall&language=ar&key=${encodeURIComponent(googleKey.trim())}`;
    const r = await fetch(url);
    if (r.ok) {
      const j = await r.json();
      if (Array.isArray(j.results) && j.results.length) {
        return j.results
          .filter((p: any) => p.geometry?.location && inPoly(p.geometry.location.lat, p.geometry.location.lng))
          .map((p: any) => {
            const types: string[] = p.types || [];
            const shop_type: DiscoveredPOI['shop_type'] = types.includes('supermarket')
              ? 'سوبرماركت'
              : types.includes('shopping_mall')
                ? 'أخرى'
                : 'بقالة';
            return {
              name: p.name,
              shop_type,
              lat: p.geometry.location.lat,
              lng: p.geometry.location.lng,
              source: 'google' as const,
            };
          });
      }
    }
  }

  // Free 100% Overpass API fallback/default
  const bb = `(${bounds.getSouth().toFixed(4)},${bounds.getWest().toFixed(4)},${bounds.getNorth().toFixed(4)},${bounds.getEast().toFixed(4)})`;
  const q = `[out:json][timeout:25];(node["shop"~"supermarket|convenience|mall|general|greengrocer|bakery|kiosk"]${bb};way["shop"~"supermarket|convenience|mall|general|greengrocer|bakery|kiosk"]${bb};);out center;`;
  const res = await fetch(OVS[0], {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'data=' + encodeURIComponent(q),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const j = await res.json();
  const pois: DiscoveredPOI[] = [];
  for (const e of j.elements || []) {
    const lat = e.lat ?? e.center?.lat;
    const lng = e.lon ?? e.center?.lon;
    if (lat == null || lng == null || !inPoly(lat, lng)) continue;
    const name = e.tags?.['name:ar'] || e.tags?.name || e.tags?.brand;
    if (!name) continue;
    const sh = e.tags?.shop || '';
    const shop_type: DiscoveredPOI['shop_type'] =
      sh === 'supermarket' ? 'سوبرماركت' : sh === 'kiosk' ? 'كشك' : sh === 'mall' ? 'أخرى' : 'بقالة';
    pois.push({ name, shop_type, lat, lng, source: 'osm' });
  }
  return pois;
}

