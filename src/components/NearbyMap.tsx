import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import type { Feature, FeatureCollection, Point } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { circleRing, type Near } from '../lib/geo';
import { TIER_COLOR } from '../lib/scoring';
import { useStore } from '../lib/store';

maplibregl.setWorkerUrl(workerUrl);

export const MAP_STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  streets: 'https://tiles.openfreemap.org/styles/bright',
} as const;

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
const TIER_MATCH = ['match', ['get', 't'], 0, TIER_COLOR.A, 1, TIER_COLOR.B, 2, TIER_COLOR.C, TIER_COLOR.D] as never;

/** A small map around one point: radius circle, leads as tier-coloured dots, names when zoomed in. */
export default function NearbyMap({
  near,
  idx,
  hover,
  onPick,
  interactive = true,
}: {
  near: Near;
  idx: ArrayLike<number>;
  hover?: number | null;
  onPick?: (lat: number, lng: number) => void;
  interactive?: boolean;
}) {
  const d = useStore((s) => s.dataset)!;
  const scores = useStore((s) => s.scores)!;
  const style = useStore((s) => s.mapStyle);
  const set = useStore((s) => s.set);
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!el.current) return;
    const map = new maplibregl.Map({
      container: el.current,
      style: MAP_STYLES[style],
      center: [near.lng, near.lat],
      zoom: 13,
      attributionControl: { compact: true },
      scrollZoom: interactive,
      dragRotate: false,
    });
    mapRef.current = map;
    if (interactive) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({}), 'bottom-left');

    const pin = document.createElement('div');
    pin.className = 'near-pin';
    pin.title = onPick ? 'Drag to move' : '';
    markerRef.current = new maplibregl.Marker({ element: pin, draggable: !!onPick }).setLngLat([near.lng, near.lat]).addTo(map);
    markerRef.current.on('dragend', () => {
      const p = markerRef.current!.getLngLat();
      pickRef.current?.(p.lat, p.lng);
    });

    map.on('load', () => {
      map.addSource('radius', { type: 'geojson', data: EMPTY });
      map.addSource('pts', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'radius-fill', type: 'fill', source: 'radius', paint: { 'fill-color': '#032858', 'fill-opacity': 0.05 } });
      map.addLayer({ id: 'radius-line', type: 'line', source: 'radius', paint: { 'line-color': '#032858', 'line-width': 2, 'line-dasharray': [2, 2] } });
      map.addLayer({
        id: 'hl',
        type: 'circle',
        source: 'pts',
        filter: ['==', ['get', 'i'], -1],
        paint: { 'circle-radius': 13, 'circle-color': '#97ef29', 'circle-opacity': 0.9 },
      });
      map.addLayer({
        id: 'pts',
        type: 'circle',
        source: 'pts',
        paint: {
          'circle-color': TIER_MATCH,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 4, 13, 6.5, 16, 9],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      });
      map.addLayer({
        id: 'pts-label',
        type: 'symbol',
        source: 'pts',
        minzoom: 14,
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
      map.on('click', (e) => {
        const f = map.queryRenderedFeatures(e.point, { layers: ['pts'] })[0];
        if (f) set({ selected: f.properties.i as number });
        else pickRef.current?.(e.lngLat.lat, e.lngLat.lng);
      });
      const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
      map.on('mousemove', 'pts', (e: MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = 'pointer';
        const f = e.features?.[0];
        if (f) popup.setLngLat((f.geometry as Point).coordinates as [number, number]).setText(f.properties.n).addTo(map);
      });
      map.on('mouseleave', 'pts', () => {
        map.getCanvas().style.cursor = pickRef.current ? 'crosshair' : '';
        popup.remove();
      });
      if (pickRef.current) map.getCanvas().style.cursor = 'crosshair';
      setReady(true);
    });
    return () => {
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, style, interactive]);

  // radius + pin + framing
  useEffect(() => {
    const map = mapRef.current;
    markerRef.current?.setLngLat([near.lng, near.lat]);
    if (!map || !ready) return;
    const ring = circleRing(near.lat, near.lng, near.km);
    (map.getSource('radius') as GeoJSONSource).setData({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: {} });
    const lngs = ring.map((p) => p[0]), lats = ring.map((p) => p[1]);
    map.fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: 24, duration: 500 },
    );
  }, [near.lat, near.lng, near.km, ready]);

  const geo = useMemo(() => {
    const features: Feature[] = [];
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      if (Number.isNaN(d.lat[i])) continue;
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [d.lng[i], d.lat[i]] }, properties: { i, t: scores.tier[i], n: d.name[i] } });
    }
    // draw best leads on top
    features.sort((a, b) => (b.properties!.t as number) - (a.properties!.t as number));
    return { type: 'FeatureCollection', features } as FeatureCollection;
  }, [idx, d, scores]);

  useEffect(() => {
    if (ready) (mapRef.current!.getSource('pts') as GeoJSONSource).setData(geo);
  }, [geo, ready]);

  useEffect(() => {
    if (ready) mapRef.current!.setFilter('hl', ['==', ['get', 'i'], hover ?? -1]);
  }, [hover, ready]);

  return <div ref={el} className="nearby-map" style={{ position: 'absolute', inset: 0 }} />;
}

export function StyleToggle() {
  const style = useStore((s) => s.mapStyle);
  const set = useStore((s) => s.set);
  return (
    <div className="seg" role="group" aria-label="Map style">
      <button className={style === 'light' ? 'on' : ''} onClick={() => set({ mapStyle: 'light' })}>
        Light
      </button>
      <button className={style === 'streets' ? 'on' : ''} onClick={() => set({ mapStyle: 'streets' })}>
        Streets
      </button>
    </div>
  );
}
