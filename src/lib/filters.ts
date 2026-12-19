import { FLAG, type Dataset } from './data';
import { distKm, NEAR_MAX_GEOP } from './geo';
import type { ScoringConfig } from './scoring';
import { normStage, setupInfo } from './setup';
import { emptyFilters, type Filters, type Pipeline, type Status } from './store';

export function applyFilters(
  d: Dataset,
  scores: { score: Uint8Array; tier: Uint8Array },
  f: Filters,
  pipeline: Pipeline,
  scoring: ScoringConfig,
  me: string,
): Int32Array {
  const q = f.q.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');
  const catSet = f.cats.length ? new Set(f.cats) : null;
  const focusCats = f.focusOnly ? new Set(d.cats.map((c, i) => (scoring.catPriority[c.slug] === 'focus' ? i : -1)).filter((i) => i >= 0)) : null;
  const citySet = f.cities.length ? new Set(f.cities) : null;
  const regionSet = f.regions.length ? new Set(f.regions) : null;
  const tierSet = f.tiers.length ? new Set(f.tiers) : null;
  const statusSet = f.statuses.length ? new Set<Status>(f.statuses) : null;
  const areaMatch = q ? new Set(d.areas.map((a, i) => (a.toLowerCase().includes(q) ? i : -1)).filter((i) => i >= 0)) : null;
  const h = f.has;
  const setupSet = f.setups.length ? new Set<string>(f.setups) : null;
  const readiness = setupSet ? setupInfo(d).readiness : null;
  const READY_KEY = ['ready', 'check', 'missing'];
  const bb = f.bbox;
  const nr = f.near;
  const nrLat = nr ? nr.km / 111.32 : 0;
  const nrLng = nr ? nr.km / (111.32 * Math.cos((nr.lat * Math.PI) / 180)) : 0;
  const out: number[] = [];
  for (let i = 0; i < d.n; i++) {
    if (catSet && !catSet.has(d.cat[i])) continue;
    if (focusCats && !focusCats.has(d.cat[i])) continue;
    if (citySet && !citySet.has(d.city[i])) continue;
    if (regionSet && !regionSet.has(d.region[i])) continue;
    if (tierSet && !tierSet.has(scores.tier[i])) continue;
    const fl = d.flags[i];
    if (h.phone && !d.phone[i]) continue;
    if (h.email && !d.email[i]) continue;
    if (h.website && !d.website[i]) continue;
    if (h.noWebsite && d.website[i]) continue;
    if (h.logo && !(fl & FLAG.logo)) continue;
    if (h.noLogo && fl & FLAG.logo) continue;
    if (h.photos && !(fl & FLAG.photos)) continue;
    if (h.mobile && !(fl & FLAG.mobile)) continue;
    if (h.social && !(fl & (FLAG.facebook | FLAG.instagram))) continue;
    if (h.rated && !(d.rating[i] >= 4.5)) continue;
    if (f.hideFlagged && fl & (FLAG.dup | FLAG.sharedPhone)) continue;
    if (h.flagged && !(fl & (FLAG.dup | FLAG.sharedPhone))) continue;
    if (bb && !(d.lng[i] >= bb[0] && d.lng[i] <= bb[2] && d.lat[i] >= bb[1] && d.lat[i] <= bb[3])) continue;
    if (nr) {
      if (d.geoP[i] > NEAR_MAX_GEOP) continue;
      const la = d.lat[i], lo = d.lng[i];
      if (Math.abs(la - nr.lat) > nrLat || Math.abs(lo - nr.lng) > nrLng) continue;
      if (distKm(nr.lat, nr.lng, la, lo) > nr.km) continue;
    }
    if (setupSet) {
      const k = normStage(pipeline[d.id[i]]?.k);
      if (!setupSet.has(k ?? READY_KEY[readiness![i]])) continue;
    }
    if (statusSet || f.owner) {
      const e = pipeline[d.id[i]];
      if (statusSet && !statusSet.has(e?.s ?? 'new')) continue;
      if (f.owner === '__me' && e?.o !== me) continue;
      if (f.owner === '__none' && e?.o) continue;
      if (f.owner && f.owner[0] !== '_' && e?.o !== f.owner) continue;
    }
    if (q) {
      const hit =
        d.nameLower[i].includes(q) ||
        (areaMatch!.size > 0 && areaMatch!.has(d.area[i])) ||
        (qDigits.length >= 4 && d.phone[i].replace(/\D/g, '').includes(qDigits)) ||
        d.email[i].includes(q) ||
        d.postal[i].toLowerCase().replace(/\s/g, '').startsWith(q.replace(/\s/g, ''));
      if (!hit) continue;
    }
    out.push(i);
  }
  const arr = Int32Array.from(out);
  // default order: best score first
  arr.sort((a, b) => scores.score[b] - scores.score[a]);
  return arr;
}

export function activeFilterCount(f: Filters) {
  const e = emptyFilters();
  let n = 0;
  if (f.q) n++;
  n += +(f.cats.length > 0) + +(f.cities.length > 0) + +(f.regions.length > 0) + +(f.tiers.length > 0) + +(f.statuses.length > 0);
  if (f.owner !== e.owner) n++;
  n += Object.values(f.has).filter(Boolean).length;
  if (f.hideFlagged) n++;
  if (f.focusOnly) n++;
  if (f.bbox) n++;
  if (f.near) n++;
  if (f.setups.length) n++;
  return n;
}

export type SmartList = { id: string; title: string; sub: string; why: string; icon: string; filters: Partial<Filters>; country?: 'CA' | 'IN' };

export const SMART_LISTS: SmartList[] = [
  {
    id: 'call',
    icon: 'call',
    title: 'Best leads to call',
    sub: 'Hot & warm, nobody has called yet',
    why: 'Best-scoring leads with a phone number that nobody has contacted yet.',
    filters: { tiers: [0, 1], statuses: ['new', 'queued'], has: { phone: true }, hideFlagged: true },
  },
  {
    id: 'email',
    icon: 'email',
    title: 'Ready for email',
    sub: 'Focus categories with an email',
    why: 'Have an email address, in a focus category, not yet contacted.',
    filters: { has: { email: true }, focusOnly: true, statuses: ['new'], hideFlagged: true },
  },
  {
    id: 'openpage',
    icon: 'web',
    title: 'No website yet',
    sub: 'Pitch: “Clinket is your website”',
    why: 'Reachable businesses with no website: a free Clinket page is the strongest pitch for them.',
    filters: { has: { phone: true, noWebsite: true }, focusOnly: true, statuses: ['new'], hideFlagged: true },
  },
  {
    id: 'whatsapp',
    icon: 'wa',
    title: 'WhatsApp-able',
    sub: 'Mobile numbers, focus categories',
    why: 'Mobile numbers in focus categories: quick, personal first contact (one-to-one, no bulk blasts).',
    filters: { has: { mobile: true }, focusOnly: true, statuses: ['new'], hideFlagged: true },
    country: 'IN',
  },
  {
    id: 'rated',
    icon: 'star',
    title: 'Top rated',
    sub: '4.5★ and above',
    why: 'Strong public reputation: great anchor providers for a new market.',
    filters: { has: { rated: true, phone: true } },
  },
  {
    id: 'followup',
    icon: 'hand',
    title: 'Interested: close them',
    sub: 'They said yes; get them signed up',
    why: 'Leads who said yes. Get them onboarded.',
    filters: { statuses: ['interested'] },
  },
  {
    id: 'cleanup',
    icon: 'check',
    title: 'Needs checking',
    sub: 'Possible duplicates',
    why: 'Possible duplicates or phone numbers shared by several businesses.',
    filters: { has: { flagged: true } },
  },
];
