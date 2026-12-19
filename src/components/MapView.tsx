import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import 'leaflet.markercluster';
import 'leaflet.heat';
import { getNeighborhoodSector, NEIGHBORHOODS, TILE_LAYERS, type HomsSector } from '../constants';
import type { AppSettings, Customer, Street, Track, Visit } from '../types';
import { getLastVisit } from '../lib/helpers';
import { BUILT_IN_BOUNDARIES } from '../lib/geo';

export interface LayerVisibility {
  customers: boolean;
  cluster: boolean;
  streets: boolean;
  boundaries: boolean;
  tracks: boolean;
  heat: boolean;
}

interface MapViewProps {
  customers: Customer[];
  visits: Visit[];
  streets: Street[];
  tracks: Track[];
  selectedNb: string;
  selectedSector: '' | HomsSector;
  baseLayer: AppSettings['base_layer'];
  layerVis: LayerVisibility;
  me: [number, number] | null;
  activeTrackPts: [number, number][];
  boundaryVersion: number;
  drawMode: boolean;
  drawPts: [number, number][];
  pickLocationMode: boolean;
  onMapClickForDraw: (pt: [number, number]) => void;
  onMapClickForPick: (pt: [number, number]) => void;
  onSelectCustomer: (id: string) => void;
  onSelectStreet: (id: string) => void;
  onMapReady: (map: L.Map) => void;
  onToast: (msg: string) => void;
}

const nbColor = (n: string) => `hsl(${(Math.max(0, NEIGHBORHOODS.indexOf(n as any)) * 47) % 360}, 85%, 60%)`;

export function MapView({
  customers,
  visits,
  streets,
  tracks,
  selectedNb,
  selectedSector,
  baseLayer,
  layerVis,
  me,
  activeTrackPts,
  boundaryVersion,
  drawMode,
  drawPts,
  pickLocationMode,
  onMapClickForDraw,
  onMapClickForPick,
  onSelectCustomer,
  onSelectStreet,
  onMapReady,
  onToast,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const clusterRef = useRef<L.LayerGroup | null>(null);
  const plainRef = useRef<L.LayerGroup | null>(null);
  const streetsRef = useRef<L.LayerGroup | null>(null);
  const boundaryRef = useRef<L.LayerGroup | null>(null);
  const tracksRef = useRef<L.LayerGroup | null>(null);
  const heatRef = useRef<L.Layer | null>(null);
  const meMarkerRef = useRef<L.CircleMarker | null>(null);
  const activeLineRef = useRef<L.Polyline | null>(null);
  const drawPolyRef = useRef<L.Polygon | null>(null);

  const callbacksRef = useRef({
    drawMode,
    pickLocationMode,
    onMapClickForDraw,
    onMapClickForPick,
    onSelectCustomer,
    onSelectStreet,
    onToast,
  });
  callbacksRef.current = {
    drawMode,
    pickLocationMode,
    onMapClickForDraw,
    onMapClickForPick,
    onSelectCustomer,
    onSelectStreet,
    onToast,
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const m = L.map(containerRef.current, { zoomControl: false }).setView([34.7324, 36.7137], 14);
    mapRef.current = m;

    clusterRef.current = (L as any).markerClusterGroup({
      disableClusteringAtZoom: 17,
      spiderfyOnMaxZoom: true,
    });
    plainRef.current = L.layerGroup();
    streetsRef.current = L.layerGroup().addTo(m);
    boundaryRef.current = L.layerGroup().addTo(m);
    tracksRef.current = L.layerGroup();
    activeLineRef.current = L.polyline([], { color: '#ffb300', weight: 5 }).addTo(m);
    drawPolyRef.current = L.polygon([], { color: '#ffb300', weight: 3, fillOpacity: 0.2 }).addTo(m);

    m.on('click', (ev: L.LeafletMouseEvent) => {
      const pt: [number, number] = [ev.latlng.lat, ev.latlng.lng];
      if (callbacksRef.current.drawMode) callbacksRef.current.onMapClickForDraw(pt);
      else if (callbacksRef.current.pickLocationMode) callbacksRef.current.onMapClickForPick(pt);
    });

    onMapReady(m);
    return () => {
      m.remove();
      mapRef.current = null;
    };
  }, []);

  // Base Tile Layer with fallback
  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;
    if (tileRef.current) m.removeLayer(tileRef.current);
    const cfg = TILE_LAYERS[baseLayer] || TILE_LAYERS.voyager;
    let errs = 0;
    const tl = L.tileLayer(cfg.url, {
      maxZoom: 19,
      attribution: cfg.attr,
      crossOrigin: true,
    }).addTo(m);
    tl.on('tileerror', () => {
      if (++errs === 6) {
        callbacksRef.current.onToast('تعذر تحميل بعض بلاطات الخريطة — يمكنك تبديل الطبقة من 🗺️');
      }
    });
    tileRef.current = tl;
  }, [baseLayer]);

  // Customers Layer
  useEffect(() => {
    const m = mapRef.current;
    const cl = clusterRef.current;
    const pl = plainRef.current;
    if (!m || !cl || !pl) return;
    cl.clearLayers();
    pl.clearLayers();
    if (!layerVis.customers) {
      if (m.hasLayer(cl)) m.removeLayer(cl);
      if (m.hasLayer(pl)) m.removeLayer(pl);
      return;
    }
    const target = layerVis.cluster ? cl : pl;
    if (layerVis.cluster) {
      if (m.hasLayer(pl)) m.removeLayer(pl);
      if (!m.hasLayer(cl)) m.addLayer(cl);
    } else {
      if (m.hasLayer(cl)) m.removeLayer(cl);
      if (!m.hasLayer(pl)) m.addLayer(pl);
    }
    const filtered = customers.filter(
      (c) =>
        (!selectedSector || getNeighborhoodSector(c.neighborhood) === selectedSector) &&
        (!selectedNb || c.neighborhood === selectedNb)
    );
    for (const c of filtered) {
      if (c.lat == null || c.lng == null) continue;
      const v = getLastVisit(visits, c.id);
      const fill = !v ? '#7b8794' : v.purchased ? '#2ecc71' : '#ff8a3d';
      const marker = L.circleMarker([c.lat, c.lng], {
        radius: c.is_vip ? 11 : 8,
        color: '#fff',
        weight: 2,
        fillColor: fill,
        fillOpacity: 0.95,
      });
      marker.on('click', () => callbacksRef.current.onSelectCustomer(c.id));
      target.addLayer(marker);
    }
  }, [customers, visits, selectedNb, selectedSector, layerVis.customers, layerVis.cluster]);

  // Streets Layer
  useEffect(() => {
    const sl = streetsRef.current;
    if (!sl) return;
    sl.clearLayers();
    if (!layerVis.streets) return;
    const filtered = streets.filter(
      (s) =>
        (!selectedSector || getNeighborhoodSector(s.neighborhood) === selectedSector) &&
        (!selectedNb || s.neighborhood === selectedNb)
    );
    for (const s of filtered) {
      if (!s.geometry?.length) continue;
      const color =
        s.status === 'completed' ? '#2ecc71' : s.status === 'in_progress' ? '#ff8a3d' : '#64748b';
      const line = L.polyline(s.geometry, {
        color,
        weight: s.status === 'pending' ? 3 : 5,
        opacity: 0.85,
      });
      line.on('click', () => callbacksRef.current.onSelectStreet(s.id));
      line.addTo(sl);
    }
  }, [streets, selectedNb, selectedSector, layerVis.streets]);

  // Boundary Layer (renders selected neighborhood or all East Homs polygons with crisp labels)
  useEffect(() => {
    const bl = boundaryRef.current;
    const m = mapRef.current;
    if (!bl || !m) return;
    bl.clearLayers();
    if (!layerVis.boundaries) return;

    const toRender = selectedNb ? [selectedNb] : Object.keys(BUILT_IN_BOUNDARIES);
    for (const nbName of toRender) {
      try {
        const raw = localStorage.getItem('bd_' + nbName);
        const rings: [number, number][][] | undefined = raw
          ? JSON.parse(raw)
          : BUILT_IN_BOUNDARIES[nbName];
        if (rings?.length) {
          const col = nbColor(nbName);
          const isSel = nbName === selectedNb;
          rings.forEach((r) =>
            L.polygon(r, {
              color: col,
              weight: isSel ? 4 : 2,
              dashArray: isSel ? undefined : '5,5',
              fillColor: col,
              fillOpacity: isSel ? 0.16 : 0.06,
            }).addTo(bl)
          );
          if (rings[0]?.length) {
            const center = L.polygon(rings[0]).getBounds().getCenter();
            L.marker(center, {
              interactive: false,
              icon: L.divIcon({
                className: 'nb-label',
                html: `<div style="background:rgba(11,15,20,0.82);color:${col};border:1px solid ${col};padding:2px 8px;border-radius:99px;font-size:11px;font-weight:800;white-space:nowrap;transform:translate(-50%,-50%)">${nbName}</div>`,
              }),
            }).addTo(bl);
          }
        }
      } catch {
        // ignore
      }
    }
  }, [selectedNb, layerVis.boundaries, boundaryVersion]);

  // Previous Tracks Layer
  useEffect(() => {
    const m = mapRef.current;
    const tl = tracksRef.current;
    if (!m || !tl) return;
    tl.clearLayers();
    if (!layerVis.tracks) {
      if (m.hasLayer(tl)) m.removeLayer(tl);
      return;
    }
    if (!m.hasLayer(tl)) m.addLayer(tl);
    for (const t of tracks) {
      if (t.points?.length > 1) {
        L.polyline(t.points, { color: '#38bdf8', weight: 3, opacity: 0.65, dashArray: '6,6' }).addTo(tl);
      }
    }
  }, [tracks, layerVis.tracks]);

  // Heatmap Layer
  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;
    if (heatRef.current) {
      m.removeLayer(heatRef.current);
      heatRef.current = null;
    }
    if (!layerVis.heat || typeof (L as any).heatLayer !== 'function') return;
    const filtered = customers.filter(
      (c) =>
        (!selectedSector || getNeighborhoodSector(c.neighborhood) === selectedSector) &&
        (!selectedNb || c.neighborhood === selectedNb) &&
        c.lat != null
    );
    const pts = filtered.map((c) => {
      const tot = visits
        .filter((v) => v.customer_id === c.id && v.purchased)
        .reduce((s, v) => s + (Number(v.order_total) || 0), 0);
      return [c.lat!, c.lng!, Math.max(0.3, Math.min(1, tot / 500000 + 0.3))];
    });
    if (pts.length) {
      heatRef.current = (L as any).heatLayer(pts, { radius: 28, blur: 18, maxZoom: 17 }).addTo(m);
    }
  }, [customers, visits, selectedNb, selectedSector, layerVis.heat]);

  // Current GPS Position
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !me) return;
    if (meMarkerRef.current) {
      meMarkerRef.current.setLatLng(me);
    } else {
      meMarkerRef.current = L.circleMarker(me, {
        radius: 9,
        color: '#fff',
        fillColor: '#2d8cff',
        fillOpacity: 1,
      }).addTo(m);
    }
  }, [me]);

  // Active Track Line
  useEffect(() => {
    if (activeLineRef.current) {
      activeLineRef.current.setLatLngs(activeTrackPts);
    }
  }, [activeTrackPts]);

  // Draw Polygon Preview
  useEffect(() => {
    if (drawPolyRef.current) {
      drawPolyRef.current.setLatLngs(drawMode ? drawPts : []);
    }
  }, [drawMode, drawPts]);

  return <div ref={containerRef} className="fixed inset-0 z-[1]" />;
}
