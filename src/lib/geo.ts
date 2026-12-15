// Distance + "find a place" helpers for the Nearby view. Everything runs on the
// loaded dataset: no external geocoder, so typed places never leave the browser.
import type { Dataset } from './data';

export type Near = { lat: number; lng: number; km: number; label: string };

export const RADII = [1, 2, 5, 10, 25];

/** Leads located to at least this precision get a distance (0 exact, 1 postal code, 2 locality). */
export const NEAR_MAX_GEOP = 2;

const RAD = Math.PI / 180;
export function distKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const dLat = (lat2 - lat1) * RAD;
  const dLng = (lng2 - lng1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

export function fmtKm(km: number) {
  if (km < 1) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

/** Can this lead be given a meaningful distance? */
export const hasPreciseLocation = (d: Dataset, i: number) => d.geoP[i] <= NEAR_MAX_GEOP && !Number.isNaN(d.lat[i]);

/** Distances (km) from `near` for the given lead indexes; NaN where the location is too rough. */
export function distancesFrom(d: Dataset, idx: ArrayLike<number>, near: { lat: number; lng: number }) {
  const out = new Float32Array(idx.length);
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k];
    out[k] = hasPreciseLocation(d, i) ? distKm(near.lat, near.lng, d.lat[i], d.lng[i]) : NaN;
  }
  return out;
}

/** Polygon ring approximating a circle, for drawing the radius on the map. */
export function circleRing(lat: number, lng: number, km: number, steps = 72): [number, number][] {
  const ring: [number, number][] = [];
  const dLat = km / 111.32;
  const dLng = km / (111.32 * Math.cos(lat * RAD));
  for (let s = 0; s <= steps; s++) {
    const a = (s / steps) * Math.PI * 2;
    ring.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return ring;
}

// ---------------------------------------------------------------- place search
export type Place = { kind: 'area' | 'city' | 'postal' | 'lead'; label: string; sub: string; lat: number; lng: number; n: number; i?: number };

/** Centroids of neighbourhoods, cities and postal codes, computed from the leads themselves. */
export function buildPlaces(d: Dataset): Place[] {
  const acc = new Map<string, { kind: Place['kind']; label: string; sub: string; la: number; lo: number; n: number }>();
  const add = (key: string, kind: Place['kind'], label: string, sub: string, la: number, lo: number) => {
    const a = acc.get(key);
    if (a) (a.la += la, a.lo += lo, a.n++);
    else acc.set(key, { kind, label, sub, la, lo, n: 1 });
  };
  const isCA = d.meta.country === 'CA';
  for (let i = 0; i < d.n; i++) {
    const la = d.lat[i], lo = d.lng[i];
    if (Number.isNaN(la)) continue;
    const city = d.cities[d.city[i]] ?? '';
    add('c' + d.city[i], 'city', city, d.regions[d.region[i]] ?? '', la, lo);
    if (d.geoP[i] > NEAR_MAX_GEOP) continue;
    if (d.area[i] >= 0) add(`a${d.area[i]}|${d.city[i]}`, 'area', d.areas[d.area[i]], city, la, lo);
    const pc = (d.postal[i] || '').replace(/\s/g, '').toUpperCase();
    const code = isCA ? pc.slice(0, 3) : pc;
    if (code.length >= 3) add('p' + code, 'postal', code, city, la, lo);
  }
  const out: Place[] = [];
  for (const a of acc.values()) if (a.label && a.n >= 3) out.push({ kind: a.kind, label: a.label, sub: a.sub, lat: a.la / a.n, lng: a.lo / a.n, n: a.n });
  return out.sort((a, b) => b.n - a.n);
}

export function searchPlaces(d: Dataset, places: Place[], q: string, limit = 8): Place[] {
  const s = q.trim().toLowerCase();
  if (s.length < 2) return [];
  const sNoSpace = s.replace(/\s/g, '');
  const starts: Place[] = [];
  const contains: Place[] = [];
  for (const p of places) {
    const l = p.label.toLowerCase();
    if (l.startsWith(s) || (p.kind === 'postal' && sNoSpace.startsWith(l))) starts.push(p);
    else if (l.includes(s)) contains.push(p);
    if (starts.length >= limit) break;
  }
  const res = [...starts, ...contains].slice(0, Math.max(3, limit - 3));
  // a few businesses by name ("near Moose Barbershop")
  if (s.length >= 3) {
    let k = 0;
    for (let i = 0; i < d.n && k < 3; i++) {
      if (!hasPreciseLocation(d, i) || !d.nameLower[i].startsWith(s)) continue;
      res.push({ kind: 'lead', label: d.name[i], sub: `${d.cats[d.cat[i]].label} · ${d.cities[d.city[i]] ?? ''}`, lat: d.lat[i], lng: d.lng[i], n: 1, i });
      k++;
    }
  }
  return res.slice(0, limit);
}
