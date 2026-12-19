// Builds the compact datasets the Lead Control Center loads.
//
// Reads the raw scraper output straight from ../Grok-bot-data (zips + loose JSON),
// normalises the "schemaVersion 2.0" provider records, merges duplicate India sources,
// maps categories to one taxonomy, geocodes by postal code / locality / city with
// GeoNames reference data (../geo-reference), and writes:
//   public/data/<dataset>.json            index rows used by map, table and charts
//   public/data/<dataset>-d<N>.json        detail shards loaded on demand
//   public/data/manifest.json              list of datasets
//
// Run:  npm run build:data

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, '..');
const ROOT = path.resolve(APP, '..');
const RAW = path.join(ROOT, 'Grok-bot-data', 'Grok-bot-data');
const GEO = path.join(ROOT, 'geo-reference');
const OUT = path.join(APP, 'public', 'data');
const DETAIL_SHARDS = 24;

fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log('[build]', ...a);

// ---------------------------------------------------------------- helpers
const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/\bst\.?\s/g, 'saint ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const normName = (s) =>
  norm(s)
    .replace(/\b(pvt|private|ltd|limited|inc|llc|corp|co|the|and|services?|solutions?)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const digits = (s) => String(s ?? '').replace(/\D/g, '');
function nameSimilar(a, b) {
  const A = normName(a), B = normName(b);
  if (!A || !B) return false;
  if (A === B || A.includes(B) || B.includes(A)) return true;
  const ta = new Set(A.split(' ').filter((t) => t.length > 1));
  const tb = new Set(B.split(' ').filter((t) => t.length > 1));
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / Math.min(ta.size, tb.size) >= 0.5;
}
const hash = (s) => crypto.createHash('sha1').update(s).digest();
const shortId = (s) => hash(s).toString('base64url').slice(0, 10);
// djb2 — must match hashId() in src/lib/data.ts
const shardOf = (id) => {
  let h = 5381;
  for (let i = 0; i < id.length; i++) h = ((h * 33) ^ id.charCodeAt(i)) >>> 0;
  return h % DETAIL_SHARDS;
};
const round = (x, d = 5) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);
const domainOf = (url) => {
  if (!url) return null;
  try {
    const u = new URL(/^https?:/i.test(url) ? url : 'https://' + url);
    return u.hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
};
/** An http(s) URL we can show in the app (http is upgraded to https), or null. */
const cleanUrl = (url) => {
  if (!url || typeof url !== 'string') return null;
  try {
    const u = new URL(/^https?:/i.test(url.trim()) ? url.trim() : 'https://' + url.trim());
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null;
    u.protocol = 'https:';
    const s = u.toString();
    return s.length <= 500 ? s : null;
  } catch {
    return null;
  }
};

// Optional enrichment (e.g. logos found by a scraping run): enrich/<dataset>*.csv, columns
// lead_id, website, logo_url, and optionally confidence, logo_bg, notes. A logo here replaces ours
// (unless confidence is low); a website only fills a gap, and one found dead is dropped. White logos
// are marked with #dark so the app puts them on a dark background.
// Work photos: enrich/<dataset>*photos*.csv, columns lead_id, photo_url, service, caption, confidence.
// Low-confidence (possibly stock) photos are skipped.
// Git-ignored.
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') row.push(cell), (cell = '');
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell), rows.push(row), (row = []), (cell = '');
    } else cell += ch;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  const head = (rows.shift() || []).map((h) => h.trim().toLowerCase().replace(/^\ufeff/, ''));
  return rows.filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
function applyEnrichment(id, records) {
  const dir = path.join(APP, 'enrich');
  if (!fs.existsSync(dir)) return;
  const byId = new Map(records.map((r) => [r.id, r]));
  for (const f of fs.readdirSync(dir).filter((f) => f.startsWith(id) && f.endsWith('.csv') && !f.includes('photos')).sort()) {
    let logos = 0, sites = 0, dead = 0, unknown = 0;
    for (const row of parseCsv(fs.readFileSync(path.join(dir, f), 'utf8'))) {
      const r = byId.get(row.lead_id);
      if (!r) {
        unknown++;
        continue;
      }
      const logo = cleanUrl(row.logo_url);
      const dark = row.logo_bg ? row.logo_bg === 'dark' : /dark background/i.test(row.notes || '');
      if (logo && row.confidence !== 'low') (r.logo = logo.split('#')[0] + (dark ? '#dark' : '')), logos++;
      if (!row.website && r.website && /^site (down(?! \((no response|server error))|not live)|belongs to a different business/i.test(row.notes || '')) (r.website = null), dead++;
      const site = cleanUrl(row.website);
      if (site && !r.website) (r.website = site), sites++;
    }
    log(`  enrich/${f}: ${logos} logos, ${sites} new websites, ${dead} dead websites removed${unknown ? `, ${unknown} unknown lead_ids (skipped)` : ''}`);
  }
  for (const f of fs.readdirSync(dir).filter((f) => f.startsWith(id) && f.endsWith('.csv') && f.includes('photos')).sort()) {
    let added = 0, low = 0, unknown = 0;
    for (const row of parseCsv(fs.readFileSync(path.join(dir, f), 'utf8'))) {
      const r = byId.get(row.lead_id);
      if (!r) unknown++;
      else if (row.confidence === 'low') low++;
      else if (/^https:\/\//.test(row.photo_url)) {
        r.photos ||= [];
        if (r.photos.length >= MAX_PHOTOS || r.photos.some((p) => p.u === row.photo_url)) continue;
        r.photos.push({ u: row.photo_url, s: row.service || 'General', ...(row.caption ? { c: row.caption.slice(0, 160) } : {}) });
        added++;
      }
    }
    log(`  enrich/${f}: ${added} photos, ${low} possible stock photos skipped${unknown ? `, ${unknown} unknown lead_ids (skipped)` : ''}`);
  }
}
const MAX_PHOTOS = 12;

// Directory / social hosts are shared by many businesses: never a dedupe key.
const SHARED_HOSTS =
  /(facebook|instagram|justdial|sulekha|indiamart|google|goo\.gl|yellowpages|yelp|linkedin|twitter|x\.com|youtube|wix|blogspot|wordpress|business\.site|linktr|whatsapp|wa\.me|practo|lybrate|urbancompany|housejoy|tradeindia|bbb\.org|homestars|kijiji)/;

// ---------------------------------------------------------------- categories
// One taxonomy for both countries. Ontario already uses these slugs.
export const CATEGORY_LABELS = {
  'appliance-repair': 'Appliance repair',
  'auto-repair': 'Auto repair',
  'beauty-salon': 'Beauty & salon',
  catering: 'Catering & tiffin',
  childcare: 'Childcare',
  cleaning: 'Cleaning',
  'computer-repair': 'Computer & IT',
  dental: 'Dental',
  electrical: 'Electrical',
  events: 'Events',
  fitness: 'Fitness',
  flooring: 'Flooring',
  handyman: 'Handyman',
  healthcare: 'Healthcare & clinics',
  hvac: 'HVAC & AC',
  'interior-design': 'Interior design',
  landscaping: 'Landscaping',
  laundry: 'Laundry',
  locksmith: 'Locksmith',
  moving: 'Moving',
  painting: 'Painting',
  'pest-control': 'Pest control',
  'pet-services': 'Pet services',
  photography: 'Photography',
  plumbing: 'Plumbing',
  renovation: 'Renovation',
  roofing: 'Roofing',
  tailoring: 'Tailoring',
  tutoring: 'Tutoring',
  'wellness-therapy': 'Wellness & therapy',
  'other-services': 'Other services',
};
const CAT_RULES = [
  [/dent/, 'dental'],
  [/physio|spa\b|massage|wellness|therap|ayurved|yoga|health at home/, 'wellness-therapy'],
  [/hospital|clinic|doctor|medical|diagnos|laborator|pathol|nursing|eye/, 'healthcare'],
  [/vet|pet/, 'pet-services'],
  [/salon|beauty|parlou?r|makeup|mehe?ndi|barber|hair|nail/, 'beauty-salon'],
  [/gym|fitness/, 'fitness'],
  [/\bac\b|hvac|air condition|heating|furnace/, 'hvac'],
  [/appliance|refrigerat|washing machine|\bro\b|purifier/, 'appliance-repair'],
  [/auto|vehicle|car |mechanic|garage|tyre|bike/, 'auto-repair'],
  [/computer|\bit\b|laptop|mobile repair/, 'computer-repair'],
  [/plumb/, 'plumbing'],
  [/electric/, 'electrical'],
  [/pest/, 'pest-control'],
  [/clean|maid|domestic/, 'cleaning'],
  [/laundry|dry clean|ironing/, 'laundry'],
  [/tutor|education|coaching|class/, 'tutoring'],
  [/photo|video/, 'photography'],
  [/interior/, 'interior-design'],
  [/paint/, 'painting'],
  [/mover|packers|moving|shifting/, 'moving'],
  [/handyman|home repair|carpent/, 'handyman'],
  [/cater|tiffin|cook|chef/, 'catering'],
  [/tailor|stitch|boutique/, 'tailoring'],
  [/child|baby|daycare|creche|nanny/, 'childcare'],
  [/event|decor|wedding|dj/, 'events'],
  [/garden|landscap/, 'landscaping'],
  [/civil|construct|renovat|waterproof/, 'renovation'],
  [/lock/, 'locksmith'],
  [/roof/, 'roofing'],
  [/floor|tile/, 'flooring'],
];
function mapCategory(p) {
  const cats = p.categories || [];
  const primary = cats.find((c) => c.isPrimary) || cats[0] || {};
  const raw = primary.category || '';
  if (CATEGORY_LABELS[raw]) return { cat: raw, sub: primary.subcategory || null };
  const text = norm(`${raw} ${primary.subcategory || ''}`);
  for (const [re, slug] of CAT_RULES) if (re.test(text)) return { cat: slug, sub: raw || null };
  return { cat: 'other-services', sub: raw || null };
}

// ---------------------------------------------------------------- geo reference
function readTsv(file, onRow) {
  const text = fs.readFileSync(file, 'utf8');
  let start = 0;
  while (start < text.length) {
    let end = text.indexOf('\n', start);
    if (end === -1) end = text.length;
    const line = text.slice(start, end);
    if (line) onRow(line.split('\t'));
    start = end + 1;
  }
}
const meanPt = (pts) => {
  const n = pts.length;
  return [pts.reduce((a, p) => a + p[0], 0) / n, pts.reduce((a, p) => a + p[1], 0) / n];
};
const distKm = (a, b) => {
  const R = 6371, toR = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toR, dLng = (b[1] - a[1]) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

function loadGeo() {
  log('loading GeoNames reference…');
  // Canada: full postal codes (ON only) + FSA + place-name centroids
  const caPostal = new Map();
  const caFsaPts = new Map();
  const caPlacePts = new Map();
  readTsv(path.join(GEO, 'CA_full.txt'), (r) => {
    if (r[4] !== 'ON') return;
    const pc = r[1].replace(/\s/g, '').toUpperCase();
    const pt = [+r[9], +r[10]];
    if (!isFinite(pt[0])) return;
    caPostal.set(pc, pt);
    const fsa = pc.slice(0, 3);
    if (!caFsaPts.has(fsa)) caFsaPts.set(fsa, []);
    caFsaPts.get(fsa).push(pt);
    const pn = norm(r[2]);
    if (!caPlacePts.has(pn)) caPlacePts.set(pn, []);
    caPlacePts.get(pn).push(pt);
  });
  const caFsa = new Map([...caFsaPts].map(([k, v]) => [k, meanPt(v)]));

  // India: pincode -> places
  const inPin = new Map(); // pin -> {centroid, places: Map(normPlace -> pt)}
  const inPlaceByName = new Map(); // normPlace -> [pt]
  readTsv(path.join(GEO, 'IN.txt'), (r) => {
    const pin = r[1];
    const pt = [+r[9], +r[10]];
    if (!isFinite(pt[0]) || (pt[0] === 0 && pt[1] === 0)) return;
    if (!inPin.has(pin)) inPin.set(pin, { pts: [], places: new Map() });
    const e = inPin.get(pin);
    e.pts.push(pt);
    const pn = norm(r[2]).replace(/\b(b o|s o|h o|bo|so|ho|g p o|gpo)\b/g, '').trim();
    e.places.set(pn, pt);
    if (!inPlaceByName.has(pn)) inPlaceByName.set(pn, []);
    inPlaceByName.get(pn).push(pt);
    for (const admin of [r[5], r[7]]) {
      // districts / sub-districts help with city fallbacks
      const an = norm(admin);
      if (!an) continue;
      const key = 'admin:' + an;
      if (!inPlaceByName.has(key)) inPlaceByName.set(key, []);
      inPlaceByName.get(key).push(pt);
    }
  });
  for (const e of inPin.values()) e.centroid = meanPt(e.pts);

  // Cities (population >= 1000) for CA + IN, indexed by every name variant
  const cities = { CA: new Map(), IN: new Map() };
  readTsv(path.join(GEO, 'cities1000.txt'), (r) => {
    const cc = r[8];
    if (cc !== 'CA' && cc !== 'IN') return;
    if (cc === 'CA' && r[10] !== '08') return; // Ontario only
    const rec = { pt: [+r[4], +r[5]], pop: +r[14] || 0, admin1: r[10] };
    const names = new Set([norm(r[1]), norm(r[2]), ...String(r[3] || '').split(',').map(norm)]);
    for (const n of names) {
      if (!n) continue;
      const prev = cities[cc].get(n);
      if (!prev || prev.pop < rec.pop) cities[cc].set(n, rec);
    }
  });
  log(`geo: ${caPostal.size} ON postal codes, ${inPin.size} IN pincodes, ${cities.CA.size + cities.IN.size} city names`);
  return { caPostal, caFsa, caPlacePts, inPin, inPlaceByName, cities };
}

// City name clean-up (display + lookup). Left: as scraped. Right: canonical.
const IN_CITY_ALIASES = {
  'delhi ncr': 'Delhi',
  'south delhi': 'Delhi',
  'south west delhi': 'Delhi',
  benguluru: 'Bengaluru',
  fariadabad: 'Faridabad',
  vellorre: 'Vellore',
  'new mumbai': 'Navi Mumbai',
  'thane east': 'Thane',
  dombivali: 'Dombivli',
  hubli: 'Hubballi',
  'gautam buddh nagar': 'Noida',
  kachchh: 'Bhuj',
  khorda: 'Bhubaneswar',
  krishna: 'Vijayawada',
  allahabad: 'Prayagraj',
  thiruchirapalli: 'Tiruchirappalli',
  pondicherry: 'Puducherry',
  'chhatrapati sambhajinagar': 'Aurangabad',
  bulandshahar: 'Bulandshahr',
  mulashi: 'Mulshi',
  rapalle: 'Repalle',
  dharashiv: 'Osmanabad',
  ranipool: 'Ranipool',
  'benguluru urban': 'Bengaluru',
};
const titleCase = (s) => String(s).replace(/\b\w/g, (c) => c.toUpperCase());
function canonicalCity(country, raw) {
  const s = String(raw || '').trim().replace(/_/g, ' ');
  if (!s) return '';
  if (country === 'IN') return IN_CITY_ALIASES[norm(s)] || titleCase(s.toLowerCase());
  return s;
}

// Ontario amalgamated municipalities → their main town (lookup only).
const CA_CITY_LOOKUP = {
  clarington: 'bowmanville', georgina: 'keswick', 'kawartha lakes': 'lindsay', 'bradford west gwillimbury': 'bradford',
  'chatham kent': 'chatham', 'burk s falls': 'burks falls', pelham: 'fonthill', scugog: 'port perry',
  'north dundas': 'winchester', 'north grenville': 'kemptville', 'centre wellington': 'fergus', lakeshore: 'belle river',
  muskoka: 'bracebridge', haldimand: 'caledonia', norfolk: 'simcoe', 'west lincoln': 'smithville', essa: 'angus',
  tay: 'port mcnicoll', 'saint clair': 'corunna', beckwith: 'carleton place', 'rideau lakes': 'portland',
  'leeds and the thousand islands': 'lansdowne', 'alfred and plantagenet': 'plantagenet', prince: 'sault saint marie',
  'north algona wilberforce': 'golden lake', raigad: 'alibag',
};

function cityPoint(geo, country, city) {
  let n = norm(city);
  if (CA_CITY_LOOKUP[n]) n = CA_CITY_LOOKUP[n];
  if (!n) return null;
  const c = geo.cities[country].get(n) || geo.cities[country].get(n.replace(/^(city of|town of|township of|municipality of) /, ''));
  if (c) return c.pt;
  if (country === 'CA') {
    const pts = geo.caPlacePts.get(n);
    if (pts) return meanPt(pts);
  } else {
    const pts = geo.inPlaceByName.get('admin:' + n) || geo.inPlaceByName.get(n);
    if (pts) return meanPt(pts);
  }
  return null;
}

// Deterministic jitter so co-located points don't stack exactly on the map.
function jitter(id, pt, radiusKm) {
  const h = hash('j' + id);
  const ang = (h[0] / 255) * 2 * Math.PI;
  const r = Math.sqrt(h[1] / 255) * radiusKm;
  const dLat = (r / 111) * Math.cos(ang);
  const dLng = (r / (111 * Math.cos((pt[0] * Math.PI) / 180))) * Math.sin(ang);
  return [pt[0] + dLat, pt[1] + dLng];
}

// precision: 0 exact, 1 postal code, 2 locality / FSA, 3 city, 4 none
function geocode(geo, country, rec, cityCache) {
  if (rec.lat != null && rec.lng != null) return { pt: [rec.lat, rec.lng], p: 0 };
  const cityPt = cityCache(rec.city);
  if (country === 'CA') {
    const pc = (rec.postal || '').replace(/\s/g, '').toUpperCase();
    if (/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(pc) && geo.caPostal.has(pc)) return { pt: jitter(rec.id, geo.caPostal.get(pc), 0.08), p: 1 };
    if (/^[A-Z]\d[A-Z]/.test(pc) && geo.caFsa.has(pc.slice(0, 3))) return { pt: jitter(rec.id, geo.caFsa.get(pc.slice(0, 3)), 0.8), p: 2 };
    if (rec.area) {
      const pts = geo.caPlacePts.get(norm(rec.area));
      if (pts) return { pt: jitter(rec.id, meanPt(pts), 0.8), p: 2 };
    }
  } else {
    const pin = digits(rec.postal);
    const e = pin.length === 6 ? geo.inPin.get(pin) : null;
    if (e) {
      const a = norm(rec.area);
      if (a && e.places.has(a)) return { pt: jitter(rec.id, e.places.get(a), 0.35), p: 2 };
      const okCity = !cityPt || distKm(e.centroid, cityPt) < 60;
      if (okCity) return { pt: jitter(rec.id, e.centroid, 0.6), p: 1 };
    }
    if (rec.area && cityPt) {
      const cands = geo.inPlaceByName.get(norm(rec.area)) || [];
      let best = null, bd = 30;
      for (const c of cands) {
        const d = distKm(c, cityPt);
        if (d < bd) (bd = d), (best = c);
      }
      if (best) return { pt: jitter(rec.id, best, 0.5), p: 2 };
    }
  }
  if (cityPt) return { pt: jitter(rec.id, cityPt, 2.5), p: 3 };
  return { pt: null, p: 4 };
}

// ---------------------------------------------------------------- record normalisation
const SRC_TYPES = [
  'yellow_pages', 'business_website', 'google_business_profile', 'industry_directory', 'marketplace_listing',
  'licensing_body', 'government_registry', 'bbb', 'facebook', 'instagram', 'linkedin', 'yelp', 'other',
];
const srcBit = (t) => {
  const i = SRC_TYPES.indexOf(t);
  return 1 << (i === -1 ? SRC_TYPES.length - 1 : i);
};

function formatPhone(country, raw) {
  const d = digits(raw);
  if (country === 'CA') {
    const t = d.length === 11 && d[0] === '1' ? d.slice(1) : d;
    if (t.length === 10) return `(${t.slice(0, 3)}) ${t.slice(3, 6)}-${t.slice(6)}`;
    return String(raw).trim();
  }
  let t = d;
  if (t.length === 12 && t.startsWith('91')) t = t.slice(2);
  else if (t.length === 11 && t.startsWith('0')) t = t.slice(1);
  if (t.length === 10) return `+91 ${t.slice(0, 5)} ${t.slice(5)}`;
  return String(raw).trim();
}
const phoneKey = (raw) => digits(raw).slice(-10);
const isIndianMobile = (raw) => {
  const d = phoneKey(raw);
  return d.length === 10 && /^[6-9]/.test(d);
};

function normalise(p, country, fallbackCity) {
  const addr = (p.addresses || []).find((a) => a.isPrimary) || (p.addresses || [])[0] || {};
  const bc = p.contacts?.business || {};
  const oc = p.contacts?.owner || {};
  const phonesRaw = [...(bc.phones || []), ...(oc.phones || [])].map((x) => x?.number).filter(Boolean);
  const phones = [...new Map(phonesRaw.map((x) => [phoneKey(x), x])).values()].filter((x) => phoneKey(x).length >= 7);
  const emails = [...new Set([...(bc.emails || []), ...(oc.emails || [])].map((e) => (e?.address || e?.email || e || '').toString().trim().toLowerCase()).filter((e) => e.includes('@')))];
  const lineTypes = [...(bc.phones || []), ...(oc.phones || [])].map((x) => x?.lineType);
  const mobile = country === 'IN' ? phones.some(isIndianMobile) : lineTypes.includes('mobile');
  const { cat, sub } = mapCategory(p);
  const city = canonicalCity(country, addr.city || p.serviceAreas?.[0]?.name || fallbackCity);
  const sources = (p.sources || []).filter((s) => s && s.url);
  const sched = p.availability?.schedule || [];
  const hoursText =
    p.availability?.hoursText ||
    (sched.length
      ? sched
          .map((s) => `${s.day || s.dayOfWeek || ''} ${s.open || s.opens || ''}-${s.close || s.closes || ''}`.trim())
          .join('; ')
          .slice(0, 300)
      : null);
  const services = (p.services || []).map((s) => s?.name).filter(Boolean);
  return {
    name: (p.business?.name || '').trim(),
    cat,
    sub,
    catLabels: (p.categories || []).map((c) => c.category).filter(Boolean),
    city,
    area: (p.area || '').trim() || null,
    region: addr.province || p.serviceAreas?.[0]?.province || null,
    postal: (addr.postalCode || '').toString().trim() || null,
    street: [addr.unit, addr.street].filter(Boolean).join(' ').trim() || null,
    lat: addr.latitude ?? null,
    lng: addr.longitude ?? null,
    phones,
    emails,
    mobile,
    website: p.social?.website || null,
    logo: cleanUrl(p.media?.logoUrl),
    facebook: p.social?.facebook || null,
    instagram: p.social?.instagram || null,
    owner: oc.fullName || [oc.firstName, oc.lastName].filter(Boolean).join(' ') || null,
    ownerRole: oc.role || null,
    desc: p.business?.description || null,
    hours: hoursText,
    rating: p.externalRating?.rating ?? null,
    reviews: p.externalRating?.reviewCount ?? null,
    ratingSource: p.externalRating?.source || null,
    completeness: p.dataQuality?.completenessScore ?? null,
    dupFlag: (p.dataQuality?.possibleDuplicateOf || []).length > 0,
    dqNotes: p.dataQuality?.notes || null,
    srcMask: sources.reduce((m, s) => m | srcBit(s.type), 0),
    sources: sources.map((s) => ({ t: s.type, u: s.url })),
    services,
    scrapedAt: p.scrapedAt || null,
  };
}

// Merge b into a (a is kept). Fill gaps, union lists.
function merge(a, b) {
  for (const k of ['street', 'postal', 'area', 'website', 'logo', 'facebook', 'instagram', 'owner', 'ownerRole', 'desc', 'hours', 'rating', 'reviews', 'region', 'sub']) {
    if (a[k] == null && b[k] != null) a[k] = b[k];
  }
  if (a.lat == null && b.lat != null) (a.lat = b.lat), (a.lng = b.lng);
  const ph = new Map(a.phones.map((x) => [phoneKey(x), x]));
  for (const x of b.phones) if (!ph.has(phoneKey(x))) ph.set(phoneKey(x), x);
  a.phones = [...ph.values()];
  a.emails = [...new Set([...a.emails, ...b.emails])];
  a.mobile = a.mobile || b.mobile;
  a.completeness = Math.max(a.completeness ?? 0, b.completeness ?? 0);
  a.srcMask |= b.srcMask;
  const su = new Set(a.sources.map((s) => s.u));
  for (const s of b.sources) if (!su.has(s.u)) a.sources.push(s);
  a.services = [...new Set([...a.services, ...b.services])];
  a.catLabels = [...new Set([...a.catLabels, ...b.catLabels])];
  a.mergedCount = (a.mergedCount || 1) + (b.mergedCount || 1);
  return a;
}

// ---------------------------------------------------------------- readers
function* zipJson(zipPath, filter = () => true) {
  const zip = new AdmZip(zipPath);
  for (const e of zip.getEntries()) {
    if (e.isDirectory || !e.entryName.endsWith('.json') || !filter(e.entryName)) continue;
    let j;
    try {
      j = JSON.parse(e.getData().toString('utf8'));
    } catch {
      log('  ! could not parse', e.entryName);
      continue;
    }
    yield { name: e.entryName, json: j };
  }
}

function buildDataset({ id, label, country, currency, inputs, geo }) {
  log(`=== ${label}`);
  const records = [];
  const stats = { read: 0, merged: 0, skippedNoName: 0, bySource: {} };

  // Dedupe keys: phone, website domain, normalised name — always scoped to city.
  const byKey = new Map();
  const phoneNames = new Map(); // phone -> Set(normName), to detect shared numbers
  const pending = [];
  for (const input of inputs) {
    let n = 0;
    for (const { name, json } of input.read()) {
      const fallbackCity = name.split('/').slice(-2, -1)[0] || '';
      for (const p of json.providers || []) {
        const r = normalise(p, country, fallbackCity);
        if (!r.name) {
          stats.skippedNoName++;
          continue;
        }
        r.origin = input.label;
        pending.push(r);
        n++;
        for (const ph of r.phones) {
          const k = phoneKey(ph);
          if (!phoneNames.has(k)) phoneNames.set(k, new Set());
          phoneNames.get(k).add(normName(r.name));
        }
      }
    }
    stats.bySource[input.label] = n;
    stats.read += n;
    log(`  ${input.label}: ${n} records`);
  }
  const sharedPhones = new Set([...phoneNames].filter(([, s]) => s.size >= 4).map(([k]) => k));

  for (const r of pending) {
    const cityK = norm(r.city);
    const keys = [];
    for (const ph of r.phones) {
      const k = phoneKey(ph);
      if (k.length >= 10 && !sharedPhones.has(k)) keys.push(`p:${cityK}:${k}`);
    }
    const dom = domainOf(r.website);
    if (dom && !SHARED_HOSTS.test(dom)) keys.push(`w:${cityK}:${dom}`);
    const nn = normName(r.name);
    if (nn.length > 3) keys.push(`n:${cityK}:${nn}:${norm(r.area || r.street || '').slice(0, 12)}`);
    // Merge rules: a name match must come from a different source; a phone/website
    // match also needs similar names, so two businesses sharing one number stay apart.
    let target = null;
    for (const k of keys) {
      const t = byKey.get(k);
      if (!t) continue;
      if (k.startsWith('n:') ? t.origin !== r.origin : nameSimilar(t.name, r.name)) {
        target = t;
        break;
      }
    }
    if (target && country === 'IN') {
      merge(target, r);
      stats.merged++;
    } else {
      target = r;
      records.push(r);
    }
    for (const k of keys) if (!byKey.has(k)) byKey.set(k, target);
  }
  for (const r of records) r.sharedPhone = r.phones.some((x) => sharedPhones.has(phoneKey(x)));
  log(`  ${records.length} unique records (${stats.merged} merged, ${sharedPhones.size} shared phone numbers)`);

  // ids (stable across rebuilds)
  const seen = new Map();
  for (const r of records) {
    let base = shortId(`${id}|${normName(r.name)}|${phoneKey(r.phones[0] || '')}|${norm(r.city)}|${norm(r.street || '')}`);
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    r.id = n ? `${base}${n}` : base;
  }

  // geocode
  const cityCacheMap = new Map();
  const cityCache = (c) => {
    if (!cityCacheMap.has(c)) cityCacheMap.set(c, cityPoint(geo, country, c));
    return cityCacheMap.get(c);
  };
  const precisionCounts = [0, 0, 0, 0, 0];
  const missCities = {};
  for (const r of records) {
    const g = geocode(geo, country, r, cityCache);
    r.geoP = g.p;
    r.pt = g.pt;
    precisionCounts[g.p]++;
    if (g.p === 4) missCities[r.city] = (missCities[r.city] || 0) + 1;
  }
  log('  geocode precision [exact, postal, locality, city, none]:', precisionCounts);
  const misses = Object.entries(missCities).sort((a, b) => b[1] - a[1]);
  if (misses.length) log('  ungeocoded cities:', misses.slice(0, 25).map(([c, n]) => `${c}(${n})`).join(', '));

  // Ontario: region from postal district letter
  const ON_REGIONS = { K: 'Eastern Ontario', L: 'Central Ontario', M: 'Toronto', N: 'Southwestern Ontario', P: 'Northern Ontario' };
  for (const r of records) {
    if (country === 'CA') {
      const l = (r.postal || '').trim().toUpperCase()[0];
      r.region = ON_REGIONS[l] || (norm(r.city) === 'toronto' ? 'Toronto' : 'Ontario (no postal code)');
    } else {
      r.region = titleCase(String(r.region || 'Unknown').toLowerCase());
    }
  }

  applyEnrichment(id, records);

  // dictionaries
  const dict = (vals) => {
    const counts = new Map();
    for (const v of vals) if (v != null && v !== '') counts.set(v, (counts.get(v) || 0) + 1);
    const arr = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
    return { arr, idx: new Map(arr.map((v, i) => [v, i])) };
  };
  const dCat = dict(records.map((r) => r.cat));
  const dCity = dict(records.map((r) => r.city));
  const dArea = dict(records.map((r) => r.area));
  const dRegion = dict(records.map((r) => r.region));
  const dSub = dict(records.map((r) => r.sub));

  // flags
  const F = { mobile: 1, facebook: 2, instagram: 4, hours: 8, dup: 16, sharedPhone: 32, owner: 64, desc: 128, multiSource: 256, merged: 512, logo: 1024, photos: 2048 };
  const rows = records.map((r) => {
    let flags = 0;
    if (r.mobile) flags |= F.mobile;
    if (r.facebook) flags |= F.facebook;
    if (r.instagram) flags |= F.instagram;
    if (r.hours) flags |= F.hours;
    if (r.dupFlag) flags |= F.dup;
    if (r.sharedPhone) flags |= F.sharedPhone;
    if (r.owner) flags |= F.owner;
    if (r.desc) flags |= F.desc;
    if (r.sources.length > 1) flags |= F.multiSource;
    if ((r.mergedCount || 1) > 1) flags |= F.merged;
    if (r.logo) flags |= F.logo;
    if (r.photos) flags |= F.photos;
    return [
      r.id,
      r.name,
      dCat.idx.get(r.cat),
      r.sub != null ? dSub.idx.get(r.sub) : -1,
      r.city ? dCity.idx.get(r.city) : -1,
      r.area ? dArea.idx.get(r.area) : -1,
      dRegion.idx.get(r.region),
      r.postal || '',
      r.pt ? round(r.pt[0]) : null,
      r.pt ? round(r.pt[1]) : null,
      r.geoP,
      r.phones[0] ? formatPhone(country, r.phones[0]) : '',
      r.emails[0] || '',
      r.website || '',
      flags,
      r.rating,
      r.reviews,
      r.completeness != null ? Math.round(r.completeness * 100) : null,
      r.srcMask,
    ];
  });

  const index = {
    meta: {
      id,
      label,
      country,
      currency,
      generatedAt: new Date().toISOString(),
      records: rows.length,
      stats,
      geoPrecision: precisionCounts,
      detailShards: DETAIL_SHARDS,
      logos: records.filter((r) => r.logo).length,
    },
    fields: ['id', 'name', 'cat', 'sub', 'city', 'area', 'region', 'postal', 'lat', 'lng', 'geoP', 'phone', 'email', 'website', 'flags', 'rating', 'reviews', 'completeness', 'srcMask'],
    flagBits: F,
    srcTypes: SRC_TYPES,
    dict: {
      cats: dCat.arr.map((slug) => ({ slug, label: CATEGORY_LABELS[slug] || slug })),
      subs: dSub.arr,
      cities: dCity.arr,
      areas: dArea.arr,
      regions: dRegion.arr,
    },
    rows,
  };
  fs.writeFileSync(path.join(OUT, `${id}.json`), JSON.stringify(index));
  // logo URLs: a small separate file, so the index stays lean
  fs.writeFileSync(path.join(OUT, `${id}-logos.json`), JSON.stringify(Object.fromEntries(records.filter((r) => r.logo).map((r) => [r.id, r.logo]))));

  // detail shards
  const shards = Array.from({ length: DETAIL_SHARDS }, () => ({}));
  for (const r of records) {
    const s = shardOf(r.id);
    shards[s][r.id] = {
      street: r.street,
      phones: r.phones.map((x) => formatPhone(country, x)),
      emails: r.emails,
      facebook: r.facebook,
      instagram: r.instagram,
      owner: r.owner,
      ownerRole: r.ownerRole,
      desc: r.desc ? r.desc.slice(0, 600) : null,
      hours: r.hours,
      ratingSource: r.ratingSource,
      services: r.services.slice(0, 15),
      catLabels: r.catLabels.slice(0, 8),
      sources: r.sources.slice(0, 8),
      origin: r.origin,
      merged: r.mergedCount || 1,
      scrapedAt: r.scrapedAt,
      notes: r.dqNotes ? r.dqNotes.slice(0, 300) : null,
      ...(r.photos ? { photos: r.photos } : {}),
    };
  }
  shards.forEach((s, i) => fs.writeFileSync(path.join(OUT, `${id}-d${i}.json`), JSON.stringify(s)));
  const size = fs.statSync(path.join(OUT, `${id}.json`)).size;
  log(`  wrote ${id}.json (${(size / 1e6).toFixed(1)} MB) + ${DETAIL_SHARDS} detail shards`);
  return index.meta;
}

// ---------------------------------------------------------------- main
const geo = loadGeo();
const manifest = [];

manifest.push(
  buildDataset({
    id: 'ontario',
    label: 'Ontario, Canada',
    country: 'CA',
    currency: 'CAD',
    geo,
    inputs: [
      {
        label: 'Ontario v14 (YellowPages / web / BBB)',
        read: () => zipJson(path.join(RAW, 'Canada', 'clinket-ontario-v14-cities.zip'), (n) => !/diff|validate|report/i.test(n)),
      },
    ],
  }),
);

const indiaDir = path.join(RAW, 'India');
const looseFiles = fs
  .readdirSync(indiaDir)
  .filter((f) => /^providers \(\d+\)\.json$/.test(f))
  .sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
manifest.push(
  buildDataset({
    id: 'india',
    label: 'India',
    country: 'IN',
    currency: 'INR',
    geo,
    inputs: [
      // Order matters: the first source a business appears in becomes the base record.
      {
        label: 'Gujarat Google Places (exact coordinates)',
        read: () => zipJson(path.join(indiaDir, 'clinket_providers_by_city_category.zip')),
      },
      {
        label: 'Ahmedabad researched master',
        read: function* () {
          for (const f of looseFiles) yield { name: 'Ahmedabad/' + f, json: JSON.parse(fs.readFileSync(path.join(indiaDir, f), 'utf8')) };
        },
      },
      {
        label: 'India provider data v2 (directories / registries)',
        read: () => zipJson(path.join(indiaDir, 'clinket-india-provider-data-v2.zip'), (n) => !n.startsWith('_tools')),
      },
    ],
  }),
);

fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ generatedAt: new Date().toISOString(), datasets: manifest }, null, 2));
log('done.');
