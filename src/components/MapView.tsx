import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import type { Feature, FeatureCollection, Point } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crop, Download, Flame, LocateFixed, UserPlus } from 'lucide-react';
import { exportLeadsCsv } from '../lib/export';
import { TIER_COLOR, TIER_LABEL, TIERS } from '../lib/scoring';
import { STATUS_LABEL, useStore } from '../lib/store';
import ProfileBadge from './ProfileBadge';
import { fmt } from '../lib/useLeads';
import { STAGE, stageOf } from '../lib/setup';
import { StageIcon } from './ProfileBadge';
import { MAP_STYLES, StyleToggle } from './NearbyMap'; // also registers the MapLibre worker

// keep the camera when the style is switched or the view is re-opened
let lastCam: { center: [number, number]; zoom: number; ds: string } | null = null;
const VIEW: Record<string, { center: [number, number]; zoom: number }> = {
  CA: { center: [-79.7, 43.75], zoom: 7.2 },
  IN: { center: [72.55, 23.03], zoom: 9.5 }, // Ahmedabad pilot
};
const SEQ = ['#94b8e2', '#5f92cf', '#3a7fc9', '#174f93', '#0d3c75', '#032858'];

export default function MapView({ idx }: { idx: Int32Array }) {
  const d = useStore((s) => s.dataset)!;
  const scores = useStore((s) => s.scores)!;
  const pipeline = useStore((s) => s.pipeline);
  const team = useStore((s) => s.team);
  const mapFocus = useStore((s) => s.mapFocus);
  const set = useStore((s) => s.set);
  const setFilters = useStore((s) => s.setFilters);
  const bulkUpdate = useStore((s) => s.bulkUpdate);
  const style = useStore((s) => s.mapStyle);
  const tiersOn = useStore((s) => s.filters.tiers);

  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const [bounds, setBounds] = useState<maplibregl.LngLatBounds | null>(null);
  const [heat, setHeat] = useState(false);
  const [assignTo, setAssignTo] = useState(team[0] ?? '');
  const [assignN, setAssignN] = useState(50);
  const [busy, setBusy] = useState<string | null>(null);

  // --- create map once per dataset
  useEffect(() => {
    if (!el.current) return;
    const v = lastCam?.ds === d.meta.id ? lastCam : VIEW[d.meta.country];
    const map = new maplibregl.Map({ container: el.current, style: MAP_STYLES[style], center: v.center, zoom: v.zoom, attributionControl: { compact: true }, dragRotate: false });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({}), 'bottom-left');
    // The side panel only needs the viewport, so don't wait for the basemap.
    setBounds(map.getBounds());
    map.on('moveend', () => {
      setBounds(map.getBounds());
      const c = map.getCenter();
      lastCam = { center: [c.lng, c.lat], zoom: map.getZoom(), ds: d.meta.id };
    });
    map.on('error', (e) => console.warn('[map]', e.error?.message ?? e));
    map.on('load', () => {
      map.addSource('leads', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
        cluster: true,
        clusterMaxZoom: 13,
        clusterRadius: 56,
        clusterProperties: { ssum: ['+', ['get', 's']], hot: ['+', ['case', ['<=', ['get', 't'], 1], 1, 0]] },
      });
      map.addSource('heat', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'heat',
        type: 'heatmap',
        source: 'heat',
        layout: { visibility: 'none' },
        paint: {
          'heatmap-weight': ['interpolate', ['linear'], ['get', 's'], 30, 0, 80, 1],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 12, 2],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 4, 8, 12, 24],
          'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(230,238,248,0)', 0.2, '#c4d7ef', 0.45, '#5f92cf', 0.7, '#174f93', 1, '#032858'],
          'heatmap-opacity': 0.8,
        },
      });
      const avg = ['/', ['get', 'ssum'], ['get', 'point_count']];
      map.addLayer({
        id: 'clusters',
        type: 'circle',
        source: 'leads',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': ['step', avg, SEQ[0], 35, SEQ[1], 40, SEQ[2], 45, SEQ[3], 50, SEQ[4], 55, SEQ[5]] as never,
          'circle-radius': ['step', ['get', 'point_count'], 14, 50, 18, 250, 23, 1000, 28, 5000, 34],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
          'circle-opacity': 0.92,
        },
      });
      map.addLayer({
        id: 'cluster-count',
        type: 'symbol',
        source: 'leads',
        filter: ['has', 'point_count'],
        layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 12 },
        paint: { 'text-color': ['step', avg, '#101010', 40, '#ffffff'] as never },
      });
      map.addLayer({
        id: 'points',
        type: 'circle',
        source: 'leads',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': ['match', ['get', 't'], 0, TIER_COLOR.A, 1, TIER_COLOR.B, 2, TIER_COLOR.C, TIER_COLOR.D],
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 5.5, 14, 7, 17, 10],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      });
      // Clinket profile: a coloured ring around businesses that are on Clinket (or being added)
      map.addSource('prof', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'prof-ring',
        type: 'circle',
        source: 'prof',
        paint: {
          'circle-color': 'rgba(0,0,0,0)',
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 5, 10, 9, 14, 11, 17, 14],
          'circle-stroke-color': ['match', ['get', 'k'], 'live', STAGE.live.color, 'created', STAGE.created.color, 'adding', STAGE.adding.color, STAGE.skip.color],
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 6, 2, 14, 3.5],
        },
      });
      map.addLayer({
        id: 'points-label',
        type: 'symbol',
        source: 'leads',
        filter: ['!', ['has', 'point_count']],
        minzoom: 14.5,
        layout: {
          'text-field': ['get', 'n'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 11.5,
          'text-offset': [0, 1.1],
          'text-anchor': 'top',
          'text-max-width': 10,
          'text-optional': true,
        },
        paint: { 'text-color': '#101010', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 },
      });
      map.on('click', 'clusters', async (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (!f) return;
        const src = map.getSource('leads') as GeoJSONSource;
        const z = await src.getClusterExpansionZoom(f.properties.cluster_id);
        map.easeTo({ center: (f.geometry as Point).coordinates as [number, number], zoom: z });
      });
      const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
      map.on('mousemove', 'points', (e: MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = 'pointer';
        const i = e.features?.[0]?.properties?.i as number;
        if (i == null) return;
        const st = useStore.getState();
        const ds = st.dataset!;
        const sc = st.scores!;
        popup
          .setLngLat((e.features![0].geometry as Point).coordinates as [number, number])
          .setHTML(
            `<b>${escapeHtml(ds.name[i])}</b><br>${escapeHtml(ds.cats[ds.cat[i]].label)} · ${escapeHtml(ds.area[i] >= 0 ? ds.areas[ds.area[i]] : ds.cities[ds.city[i]] ?? '')}<br>Score <b>${sc.score[i]}</b> (${TIER_LABEL[TIERS[sc.tier[i]]]}) · ${STATUS_LABEL[st.pipeline[ds.id[i]]?.s ?? 'new']}<br><span style="color:${STAGE[stageOf(st.pipeline[ds.id[i]])].color};font-weight:700">${STAGE[stageOf(st.pipeline[ds.id[i]])].label}</span>`,
          )
          .addTo(map);
      });
      map.on('mouseleave', 'points', () => {
        map.getCanvas().style.cursor = '';
        popup.remove();
      });
      map.on('mouseenter', 'clusters', () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', 'clusters', () => (map.getCanvas().style.cursor = ''));
      map.on('click', 'points', (e: MapLayerMouseEvent) => {
        const i = e.features?.[0]?.properties?.i as number;
        if (i != null) set({ selected: i });
      });
      setReady(true);
    });
    return () => {
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, set, style]);

  // --- push filtered data into the map
  const geo = useMemo(() => {
    const features: Feature[] = [];
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      if (Number.isNaN(d.lat[i])) continue;
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [d.lng[i], d.lat[i]] }, properties: { i, s: scores.score[i], t: scores.tier[i], n: d.name[i] } });
    }
    return { type: 'FeatureCollection', features } as FeatureCollection;
  }, [idx, d, scores]);

  const prof = useMemo(() => {
    const features: Feature[] = [];
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      const e = pipeline[d.id[i]];
      if (!e?.k || Number.isNaN(d.lat[i])) continue;
      const s = stageOf(e);
      if (s === 'skip') continue;
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [d.lng[i], d.lat[i]] }, properties: { k: s } });
    }
    return { type: 'FeatureCollection', features } as FeatureCollection;
  }, [idx, d, pipeline]);
  useEffect(() => {
    if (ready && mapRef.current) (mapRef.current.getSource('prof') as GeoJSONSource | undefined)?.setData(prof);
  }, [prof, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource('leads') as GeoJSONSource).setData(geo);
    (map.getSource('heat') as GeoJSONSource).setData(heat ? geo : { type: 'FeatureCollection', features: [] });
    map.setLayoutProperty('heat', 'visibility', heat ? 'visible' : 'none');
    map.setLayoutProperty('clusters', 'visibility', heat ? 'none' : 'visible');
    map.setLayoutProperty('cluster-count', 'visibility', heat ? 'none' : 'visible');
  }, [geo, ready, heat]);

  // --- fly to a lead (from drawer "Show on map")
  useEffect(() => {
    if (ready && mapFocus && mapRef.current) {
      mapRef.current.flyTo({ center: [mapFocus.lng, mapFocus.lat], zoom: mapFocus.zoom ?? 15 });
      set({ mapFocus: null });
    }
  }, [mapFocus, ready, set]);

  // --- leads in view (idx is already best-first)
  const inView = useMemo(() => {
    const top: number[] = [];
    const all: number[] = [];
    const tiers = [0, 0, 0, 0];
    if (!bounds) return { top, all, tiers };
    const w = bounds.getWest(), e = bounds.getEast(), s = bounds.getSouth(), n = bounds.getNorth();
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      const la = d.lat[i], lo = d.lng[i];
      if (la >= s && la <= n && lo >= w && lo <= e) {
        all.push(i);
        tiers[scores.tier[i]]++;
        if (top.length < 200) top.push(i);
      }
    }
    return { top, all, tiers };
  }, [bounds, idx, d, scores]);

  const assign = () => {
    const ids = inView.all.filter((i) => (pipeline[d.id[i]]?.s ?? 'new') === 'new' && !pipeline[d.id[i]]?.o).slice(0, assignN).map((i) => d.id[i]);
    if (!ids.length) return alert('No unassigned new leads in view.');
    if (!confirm(`Give the best ${ids.length} unassigned leads in this area to ${assignTo}? They'll show up on ${assignTo}'s Today list.`)) return;
    bulkUpdate(ids, { o: assignTo, s: 'queued' });
  };

  return (
    <div className="map-wrap">
      <div className="map">
        <div ref={el} style={{ position: 'absolute', inset: 0 }} />
        <div className="map-overlay">
          <div className="tier-toggle" role="group" aria-label="Show lead quality">
            {TIERS.map((t, k) => {
              const on = !tiersOn.length || tiersOn.includes(k);
              return (
                <button
                  key={t}
                  className={on ? 'on' : ''}
                  title={on ? `Hide ${TIER_LABEL[t]} leads` : `Show ${TIER_LABEL[t]} leads`}
                  onClick={() => {
                    const cur = tiersOn.length ? tiersOn : [0, 1, 2, 3];
                    const next = on ? cur.filter((x) => x !== k) : [...cur, k].sort();
                    setFilters({ tiers: next.length === 4 ? [] : next.length ? next : [k] });
                  }}
                >
                  <i style={{ background: TIER_COLOR[t] }} /> {TIER_LABEL[t]}
                </button>
              );
            })}
          </div>
          <div className="row">
            <StyleToggle />
            <button className={`chip ${heat ? 'on' : ''}`} onClick={() => setHeat(!heat)}>
              <Flame size={13} /> Hot spots
            </button>
          </div>
          <button
            className="btn sm lime"
            onClick={() => {
              const c = mapRef.current!.getCenter();
              setFilters({ near: { lat: c.lat, lng: c.lng, km: 2, label: 'Map centre' } });
              set({ view: 'nearby' });
            }}
          >
            <LocateFixed size={13} /> Closest leads to the map centre
          </button>
          <div className="tiny">Numbers are groups: click to zoom in. Names appear when you zoom in close.</div>
        </div>
      </div>
      <aside className="map-panel">
        <div className="hd">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <h3>
              <span className="num">{fmt(inView.all.length)}</span> leads in this area
            </h3>
            <span className="tiny">best first</span>
          </div>
          <div className="legend">
            {TIERS.map((t, i) => (
              <span key={t}>
                <i style={{ background: TIER_COLOR[t] }} />
                {TIER_LABEL[t]} {fmt(inView.tiers[i])}
              </span>
            ))}
            <span title="Businesses with a Clinket profile have a green ring on the map">
              <i className="ring" style={{ borderColor: STAGE.live.color }} />
              <StageIcon k="live" size={11} /> On Clinket {fmt(prof.features.filter((f) => f.properties!.k === 'live').length)}
            </span>
          </div>
          <div className="assign-box">
            <b style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <UserPlus size={14} /> Hand out this area
            </b>
            <div className="row">
              Give the best
              <input className="inp" type="number" min={1} max={1000} value={assignN} onChange={(e) => setAssignN(+e.target.value || 1)} style={{ width: 62, padding: '3px 6px' }} />
              to
              <select className="inp" value={assignTo} onChange={(e) => setAssignTo(e.target.value)} style={{ width: 'auto', padding: '3px 6px' }}>
                {team.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <button className="btn sm primary" onClick={assign}>
                Assign
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              className="btn sm"
              title="Only show leads in the area on screen, in every view"
              onClick={() => bounds && setFilters({ bbox: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()] })}
            >
              <Crop size={13} /> Use this area as a filter
            </button>
            <button
              className="btn sm"
              disabled={!!busy || !inView.all.length}
              onClick={async () => {
                setBusy('Exporting…');
                await exportLeadsCsv(d, inView.all, scores, pipeline, `clinket-${d.meta.id}-map-area`);
                setBusy(null);
              }}
            >
              <Download size={13} /> {busy ?? 'Export CSV'}
            </button>
          </div>
        </div>
        <div className="list">
          {inView.top.map((i) => (
            <div key={i} className="map-item" onClick={() => set({ selected: i })}>
              <span className="tier-pill" style={{ background: TIER_COLOR[TIERS[scores.tier[i]]] }}>
                {scores.score[i]}
              </span>
              <div style={{ minWidth: 0 }}>
                <div className="t">
                      <ProfileBadge id={d.id[i]} mode="icon" /> {d.name[i]}
                    </div>
                <div className="s">
                  {d.cats[d.cat[i]].label} · {d.area[i] >= 0 ? d.areas[d.area[i]] + ', ' : ''}
                  {d.cities[d.city[i]] ?? ''}
                  {pipeline[d.id[i]] ? ` · ${STATUS_LABEL[pipeline[d.id[i]].s]}` : ''}
                </div>
              </div>
            </div>
          ))}
          {inView.all.length > 200 && <div className="empty tiny">Showing the best 200. Zoom in or filter to see more.</div>}
          {inView.all.length === 0 && <div className="empty">No leads in this area. Zoom out or change filters.</div>}
        </div>
      </aside>
    </div>
  );
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
