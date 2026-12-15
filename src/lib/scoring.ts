// Lead score: 0–100, built from four plain-language parts the team can tune.
import { FLAG, type Dataset } from './data.ts';

export type CatPriority = 'focus' | 'normal' | 'low';

export type ScoringConfig = {
  weights: {
    phone: number; // has any phone
    mobile: number; // mobile / WhatsApp-able number
    email: number;
    website: number;
    social: number; // facebook or instagram
    profile: number; // completeness of the scraped profile
    hours: number;
    owner: number; // owner name known
    rating: number;
    category: number; // fit with focus categories
    location: number; // fit with focus cities / localities
  };
  penalties: { duplicate: number; sharedPhone: number };
  catPriority: Record<string, CatPriority>; // by category slug; missing = normal
  focusCities: string[];
  focusAreas: string[];
  tiers: { A: number; B: number; C: number }; // min score for each tier
};

export const TIERS = ['A', 'B', 'C', 'D'] as const;
export type Tier = (typeof TIERS)[number];
export const TIER_LABEL: Record<Tier, string> = { A: 'Hot', B: 'Warm', C: 'Cool', D: 'Cold' };
// Ordinal one-hue ramp (validated with the dataviz validator, --ordinal)
export const TIER_COLOR: Record<Tier, string> = { A: '#032858', B: '#174f93', C: '#3a7fc9', D: '#7fb0e3' };
export const TIER_HINT: Record<Tier, string> = {
  A: 'Best leads: contact first',
  B: 'Good leads: contact next',
  C: 'Some gaps in their info',
  D: 'Missing contact info or off-focus',
};

const BASE_WEIGHTS: ScoringConfig['weights'] = {
  phone: 15,
  mobile: 5,
  email: 12,
  website: 5,
  social: 3,
  profile: 12,
  hours: 4,
  owner: 4,
  rating: 15,
  category: 15,
  location: 10,
};

export function defaultScoring(country: 'CA' | 'IN'): ScoringConfig {
  if (country === 'CA') {
    return {
      weights: { ...BASE_WEIGHTS },
      penalties: { duplicate: 10, sharedPhone: 10 },
      // Clinket's live categories in Hamilton/Toronto: Salon & Beauty, Wellness, Tutoring (+ cleaning demand)
      catPriority: { 'beauty-salon': 'focus', 'wellness-therapy': 'focus', tutoring: 'focus', cleaning: 'focus', 'other-services': 'low' },
      focusCities: ['Hamilton', 'Toronto'],
      focusAreas: [],
      tiers: { A: 60, B: 48, C: 38 },
    };
  }
  return {
    weights: { ...BASE_WEIGHTS, mobile: 8, phone: 12 }, // WhatsApp-able mobiles matter more in India
    penalties: { duplicate: 10, sharedPhone: 10 },
    // Ahmedabad GTM pilot: women's beauty, electrician, plumber (+ seasonal cleaning).
    catPriority: {
      'beauty-salon': 'focus',
      electrical: 'focus',
      plumbing: 'focus',
      cleaning: 'focus',
      healthcare: 'low',
      dental: 'low',
      'other-services': 'low',
    },
    focusCities: ['Ahmedabad'],
    focusAreas: ['Bopal', 'South Bopal', 'Shela'],
    tiers: { A: 60, B: 48, C: 38 },
  };
}

export const WEIGHT_GROUPS: { title: string; hint: string; keys: (keyof ScoringConfig['weights'])[] }[] = [
  { title: 'Can we reach them?', hint: 'Contact details we can actually use', keys: ['phone', 'mobile', 'email', 'website', 'social'] },
  { title: 'How complete is the profile?', hint: 'Less work to onboard', keys: ['profile', 'hours', 'owner'] },
  { title: 'Reputation', hint: 'Public rating where available (unknown counts as half)', keys: ['rating'] },
  { title: 'Fit with our plan', hint: 'Focus categories and focus cities / localities', keys: ['category', 'location'] },
];

export const WEIGHT_LABEL: Record<keyof ScoringConfig['weights'], string> = {
  phone: 'Has a phone number',
  mobile: 'Mobile / WhatsApp number',
  email: 'Has an email',
  website: 'Has a website',
  social: 'Facebook or Instagram',
  profile: 'Profile completeness',
  hours: 'Opening hours listed',
  owner: 'Owner name known',
  rating: 'Public rating',
  category: 'Focus category',
  location: 'Focus city / locality',
};

export type ScoreParts = { key: string; label: string; points: number; max: number }[];

type Ctx = {
  maxTotal: number;
  catFactor: Float32Array; // by cat index
  cityFocus: Set<number>;
  areaFocus: Set<number>;
};

function context(d: Dataset, cfg: ScoringConfig): Ctx {
  const w = cfg.weights;
  const maxTotal = Object.values(w).reduce((a, b) => a + b, 0) || 1;
  const catFactor = new Float32Array(d.cats.length);
  d.cats.forEach((c, i) => {
    const p = cfg.catPriority[c.slug] ?? 'normal';
    catFactor[i] = p === 'focus' ? 1 : p === 'normal' ? 0.4 : 0;
  });
  const cityFocus = new Set(cfg.focusCities.map((c) => d.cities.indexOf(c)).filter((i) => i >= 0));
  const areaLower = new Set(cfg.focusAreas.map((a) => a.toLowerCase()));
  const areaFocus = new Set<number>();
  d.areas.forEach((a, i) => areaLower.has(a.toLowerCase()) && areaFocus.add(i));
  return { maxTotal, catFactor, cityFocus, areaFocus };
}

function parts(d: Dataset, cfg: ScoringConfig, ctx: Ctx, i: number): number[] {
  const w = cfg.weights;
  const f = d.flags[i];
  const hasPhone = d.phone[i] !== '' && !(f & FLAG.sharedPhone);
  const r = d.rating[i];
  const comp = d.completeness[i];
  let loc = 0;
  if (ctx.areaFocus.has(d.area[i])) loc = 1;
  else if (ctx.cityFocus.has(d.city[i])) loc = ctx.areaFocus.size ? 0.7 : 1;
  return [
    hasPhone ? w.phone : 0,
    f & FLAG.mobile ? w.mobile : 0,
    d.email[i] ? w.email : 0,
    d.website[i] ? w.website : 0,
    f & (FLAG.facebook | FLAG.instagram) ? w.social : 0,
    comp >= 0 ? (w.profile * Math.min(comp, 100)) / 100 : 0,
    f & FLAG.hours ? w.hours : 0,
    f & FLAG.owner ? w.owner : 0,
    Number.isNaN(r) ? w.rating * 0.5 : (w.rating * Math.max(0, r - 1)) / 4,
    w.category * ctx.catFactor[d.cat[i]],
    w.location * loc,
  ];
}

const PART_KEYS: (keyof ScoringConfig['weights'])[] = ['phone', 'mobile', 'email', 'website', 'social', 'profile', 'hours', 'owner', 'rating', 'category', 'location'];

export function computeScores(d: Dataset, cfg: ScoringConfig) {
  const ctx = context(d, cfg);
  const score = new Uint8Array(d.n);
  const tier = new Uint8Array(d.n); // 0=A … 3=D
  for (let i = 0; i < d.n; i++) {
    const p = parts(d, cfg, ctx, i);
    let s = 0;
    for (const x of p) s += x;
    s = (s / ctx.maxTotal) * 100;
    if (d.flags[i] & FLAG.dup) s -= cfg.penalties.duplicate;
    if (d.flags[i] & FLAG.sharedPhone) s -= cfg.penalties.sharedPhone;
    const v = Math.max(0, Math.min(100, Math.round(s)));
    score[i] = v;
    tier[i] = v >= cfg.tiers.A ? 0 : v >= cfg.tiers.B ? 1 : v >= cfg.tiers.C ? 2 : 3;
  }
  return { score, tier };
}

export function explainScore(d: Dataset, cfg: ScoringConfig, i: number) {
  const ctx = context(d, cfg);
  const p = parts(d, cfg, ctx, i);
  const scale = 100 / ctx.maxTotal;
  const items: ScoreParts = PART_KEYS.map((k, j) => ({ key: k, label: WEIGHT_LABEL[k], points: p[j] * scale, max: cfg.weights[k] * scale }));
  const penalties: { label: string; points: number }[] = [];
  if (d.flags[i] & FLAG.dup) penalties.push({ label: 'Possible duplicate listing', points: -cfg.penalties.duplicate });
  if (d.flags[i] & FLAG.sharedPhone) penalties.push({ label: 'Phone shared by several businesses', points: -cfg.penalties.sharedPhone });
  return { items, penalties };
}
