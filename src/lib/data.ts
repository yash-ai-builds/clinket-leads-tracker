// Loads the compact datasets produced by scripts/build-data.mjs into columnar arrays.
import { BUCKET, CLOUD, DATA_FROM_CLOUD, SUPABASE_KEY, SUPABASE_URL, supabase } from './supabase';

export const FLAG = {
  mobile: 1,
  facebook: 2,
  instagram: 4,
  hours: 8,
  dup: 16,
  sharedPhone: 32,
  owner: 64,
  desc: 128,
  multiSource: 256,
  merged: 512,
  logo: 1024,
  photos: 2048,
} as const;

export const GEO_PRECISION = ['Exact (Google listing)', 'Postal code', 'Locality / postal district', 'City centre (approximate)', 'Not mapped'];

export type DatasetMeta = {
  id: string;
  label: string;
  country: 'CA' | 'IN';
  currency: string;
  generatedAt: string;
  records: number;
  stats: { read: number; merged: number; skippedNoName: number; bySource: Record<string, number> };
  geoPrecision: number[];
  detailShards: number;
  logos?: number;
};

export type Dataset = {
  meta: DatasetMeta;
  n: number;
  srcTypes: string[];
  cats: { slug: string; label: string }[];
  subs: string[];
  cities: string[];
  areas: string[];
  regions: string[];
  id: string[];
  name: string[];
  nameLower: string[];
  cat: Uint8Array;
  sub: Int32Array;
  city: Int32Array;
  area: Int32Array;
  region: Uint8Array;
  postal: string[];
  lat: Float64Array; // NaN = not mapped
  lng: Float64Array;
  geoP: Uint8Array;
  phone: string[];
  email: string[];
  website: string[];
  flags: Uint16Array;
  rating: Float32Array; // NaN = unknown
  reviews: Int32Array; // -1 = unknown
  completeness: Int8Array; // -1 = unknown
  srcMask: Uint16Array;
  /** logo image URL by row (only businesses that have one) */
  logo: Map<number, string>;
  /** rows whose logo is white and needs a dark background */
  logoDark: Set<number>;
  indexById: Map<string, number>;
};

export type LeadDetail = {
  street: string | null;
  phones: string[];
  emails: string[];
  facebook: string | null;
  instagram: string | null;
  owner: string | null;
  ownerRole: string | null;
  desc: string | null;
  hours: string | null;
  ratingSource: string | null;
  services: string[];
  catLabels: string[];
  sources: { t: string; u: string }[];
  origin: string;
  merged: number;
  scrapedAt: string | null;
  notes: string | null;
  /** photos of their work: url, service, caption */
  photos?: { u: string; s: string; c?: string }[];
};

/** Fetch a data file from the private Supabase bucket (cloud) or from /data/ (local). */
async function fetchData(path: string): Promise<Response> {
  if (DATA_FROM_CLOUD) {
    const { data } = await supabase!.auth.getSession();
    return fetch(`${SUPABASE_URL}/storage/v1/object/authenticated/${BUCKET}/${path}`, {
      headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}`, apikey: SUPABASE_KEY! },
    });
  }
  return fetch(`${import.meta.env.BASE_URL}data/${path}`);
}

export async function loadManifest(): Promise<DatasetMeta[]> {
  const r = await fetchData('manifest.json');
  if (!r.ok)
    throw new Error(
      DATA_FROM_CLOUD
        ? `Lead data isn't uploaded yet (or you don't have access). Run \`npm run upload:data\`. (${r.status})`
        : !CLOUD && !import.meta.env.DEV
          ? 'This site is not connected to Supabase yet. Set the VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY repository variables, then re-run the deploy.'
          : 'Run `npm run build:data` first: public/data/manifest.json is missing.',
    );
  return (await r.json()).datasets;
}

type RawIndex = {
  meta: DatasetMeta;
  fields: string[];
  srcTypes: string[];
  dict: { cats: { slug: string; label: string }[]; subs: string[]; cities: string[]; areas: string[]; regions: string[] };
  rows: (string | number | null)[][];
};

export async function loadDataset(id: string, onProgress?: (p: number) => void): Promise<Dataset> {
  // logos are optional (older data has no logo file)
  const logosP = fetchData(`${id}-logos.json`)
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, string>>) : {}))
    .catch(() => ({}) as Record<string, string>);
  const res = await fetchData(`${id}.json`);
  if (!res.ok || !res.body) throw new Error(`Could not load dataset ${id}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    if (total && onProgress) onProgress(Math.min(1, got / total));
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) (buf.set(c, o), (o += c.length));
  const raw: RawIndex = JSON.parse(new TextDecoder().decode(buf));
  const F = Object.fromEntries(raw.fields.map((f, i) => [f, i]));
  const n = raw.rows.length;
  const d: Dataset = {
    meta: raw.meta,
    n,
    srcTypes: raw.srcTypes,
    ...raw.dict,
    id: new Array(n),
    name: new Array(n),
    nameLower: new Array(n),
    cat: new Uint8Array(n),
    sub: new Int32Array(n),
    city: new Int32Array(n),
    area: new Int32Array(n),
    region: new Uint8Array(n),
    postal: new Array(n),
    lat: new Float64Array(n),
    lng: new Float64Array(n),
    geoP: new Uint8Array(n),
    phone: new Array(n),
    email: new Array(n),
    website: new Array(n),
    flags: new Uint16Array(n),
    rating: new Float32Array(n),
    reviews: new Int32Array(n),
    completeness: new Int8Array(n),
    srcMask: new Uint16Array(n),
    logo: new Map(),
    logoDark: new Set(),
    indexById: new Map(),
  };
  for (let i = 0; i < n; i++) {
    const r = raw.rows[i];
    d.id[i] = r[F.id] as string;
    d.name[i] = r[F.name] as string;
    d.nameLower[i] = (r[F.name] as string).toLowerCase();
    d.cat[i] = r[F.cat] as number;
    d.sub[i] = r[F.sub] as number;
    d.city[i] = r[F.city] as number;
    d.area[i] = r[F.area] as number;
    d.region[i] = r[F.region] as number;
    d.postal[i] = r[F.postal] as string;
    d.lat[i] = r[F.lat] == null ? NaN : (r[F.lat] as number);
    d.lng[i] = r[F.lng] == null ? NaN : (r[F.lng] as number);
    d.geoP[i] = r[F.geoP] as number;
    d.phone[i] = r[F.phone] as string;
    d.email[i] = r[F.email] as string;
    d.website[i] = r[F.website] as string;
    d.flags[i] = (r[F.flags] as number) & ~FLAG.logo; // set from the logo file below
    d.rating[i] = r[F.rating] == null ? NaN : (r[F.rating] as number);
    d.reviews[i] = r[F.reviews] == null ? -1 : (r[F.reviews] as number);
    d.completeness[i] = r[F.completeness] == null ? -1 : (r[F.completeness] as number);
    d.srcMask[i] = r[F.srcMask] as number;
    d.indexById.set(d.id[i], i);
  }
  const logos = await logosP;
  for (const [lid, url] of Object.entries(logos)) {
    const i = d.indexById.get(lid);
    if (i != null && /^https:\/\//.test(url)) {
      const dark = url.endsWith('#dark');
      d.logo.set(i, dark ? url.slice(0, -5) : url);
      if (dark) d.logoDark.add(i);
      d.flags[i] |= FLAG.logo;
    }
  }
  return d;
}

// ---- detail shards (loaded on demand)
const shardCache = new Map<string, Promise<Record<string, LeadDetail>>>();

function shardOf(id: string, shards: number) {
  return hashId(id) % shards;
}

function loadShard(ds: string, s: number) {
  const key = `${ds}-d${s}`;
  if (!shardCache.has(key)) shardCache.set(key, fetchData(`${key}.json`).then((r) => r.json()));
  return shardCache.get(key)!;
}

export async function loadDetail(d: Dataset, id: string): Promise<LeadDetail | null> {
  const shard = await loadShard(d.meta.id, shardOf(id, d.meta.detailShards));
  return shard[id] ?? null;
}

export async function loadDetails(d: Dataset, ids: string[], onProgress?: (p: number) => void) {
  const need = new Set(ids.map((id) => shardOf(id, d.meta.detailShards)));
  let done = 0;
  const shards = await Promise.all(
    [...need].map((s) =>
      loadShard(d.meta.id, s).then((x) => {
        onProgress?.(++done / need.size);
        return [s, x] as const;
      }),
    ),
  );
  const m = new Map(shards);
  const out = new Map<string, LeadDetail>();
  for (const id of ids) {
    const det = m.get(shardOf(id, d.meta.detailShards))?.[id];
    if (det) out.set(id, det);
  }
  return out;
}

// djb2 string hash — must match shardOf() in scripts/build-data.mjs
function hashId(id: string): number {
  let h = 5381;
  for (let i = 0; i < id.length; i++) h = ((h * 33) ^ id.charCodeAt(i)) >>> 0;
  return h;
}
