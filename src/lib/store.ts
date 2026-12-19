import { create } from 'zustand';
import type { Dataset, DatasetMeta } from './data';
import { defaultScoring, type ScoringConfig } from './scoring';
import type { Near } from './geo';
import { CLOUD, type Member } from './supabase';
import type { SetupStage } from './setup';

// ---------------------------------------------------------------- pipeline
export const STATUSES = [
  { id: 'new', label: 'New', short: 'New' },
  { id: 'queued', label: 'To contact', short: 'To contact' },
  { id: 'contacted', label: 'Contacted', short: 'Contacted' },
  { id: 'interested', label: 'Interested', short: 'Interested' },
  { id: 'onboarded', label: 'Signed up', short: 'Signed up' },
  { id: 'not_interested', label: 'Not interested', short: 'Not interested' },
  { id: 'bad_data', label: 'Wrong number / closed', short: 'Bad data' },
] as const;
export type Status = (typeof STATUSES)[number]['id'];
export const STATUS_LABEL = Object.fromEntries(STATUSES.map((s) => [s.id, s.label])) as Record<Status, string>;
// In-progress stages: ordinal blue ramp. Outcomes: reserved status colours (always shown with icon + label).
export const STATUS_COLOR: Record<Status, string> = {
  new: '#b5b5b5',
  queued: '#7fb0e3',
  contacted: '#3a7fc9',
  interested: '#174f93',
  onboarded: '#0aac23',
  not_interested: '#f18a59',
  bad_data: '#dc3c3d',
};

export type PipelineEntry = {
  s: Status;
  o?: string; // owner (team member)
  n?: string; // notes
  f?: string; // follow-up date yyyy-mm-dd
  u: number; // updated at (ms)
  h?: { t: number; s?: Status; o?: string; k?: SetupStage | 'none' | 'profile'; by?: string; note?: string }[];
  // Clinket setup (account created), independent of outreach
  k?: SetupStage | 'profile'; // Clinket profile stage ('profile' = older name for 'created')
  c?: string; // Clinket ID of their account
  kn?: string; // setup note (e.g. why skipped)
  ku?: number; // when the setup stage last changed (ms)
  kb?: string; // who changed it
};
export type Pipeline = Record<string, PipelineEntry>;
/** A change to a lead. k: '' clears the setup stage. kb: whose it is, when not mine (undoing a move gives it back). */
export type LeadPatch = Partial<Omit<PipelineEntry, 'u' | 'h' | 'k' | 'ku'>> & { k?: SetupStage | '' };

// ---------------------------------------------------------------- filters
export type Filters = {
  q: string;
  cats: number[];
  cities: number[];
  regions: number[];
  tiers: number[];
  statuses: Status[];
  owner: string; // '' any, '__me', '__none', or a name
  has: {
    phone?: boolean;
    email?: boolean;
    website?: boolean;
    noWebsite?: boolean;
    logo?: boolean;
    noLogo?: boolean;
    photos?: boolean;
    mobile?: boolean;
    social?: boolean;
    rated?: boolean; // rating >= 4.5
    flagged?: boolean; // possible duplicate / shared phone
  };
  hideFlagged: boolean;
  focusOnly: boolean; // only focus categories
  bbox: [number, number, number, number] | null; // [w,s,e,n] from map "use this area"
  near: Near | null; // only leads within near.km of a point
  setups: SetupFilter[]; // Clinket setup: any of these
};
export type SetupFilter = 'ready' | 'check' | 'missing' | SetupStage;

export const emptyFilters = (): Filters => ({
  q: '',
  cats: [],
  cities: [],
  regions: [],
  tiers: [],
  statuses: [],
  owner: '',
  has: {},
  hideFlagged: false,
  focusOnly: false,
  bbox: null,
  near: null,
  setups: [],
});

export type View = 'home' | 'nearby' | 'map' | 'leads' | 'pipeline' | 'setup' | 'insights';
export type SyncState = { state: 'off' | 'loading' | 'live' | 'saving' | 'error'; pending: number; error?: string };

// ---------------------------------------------------------------- persistence
const pipeKey = (ds: string) => (CLOUD ? 'cpipeline:' : 'pipeline:') + ds;

// Set by lib/sync.ts in cloud mode: called with the ids of leads changed on this device.
let pushHook: ((ds: string, ids: string[]) => void) | null = null;
export const setPushHook = (h: typeof pushHook) => (pushHook = h);
let settingsHook: ((key: string, value: unknown) => void) | null = null;
export const setSettingsHook = (h: typeof settingsHook) => (settingsHook = h);
export const LS = {
  get<T>(k: string, fallback: T): T {
    try {
      const v = localStorage.getItem('lcc:' + k);
      return v ? (JSON.parse(v) as T) : fallback;
    } catch {
      return fallback;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem('lcc:' + k, JSON.stringify(v));
    } catch (e) {
      console.warn('Could not save', k, e);
    }
  },
};

type State = {
  manifest: DatasetMeta[];
  datasetId: string;
  dataset: Dataset | null;
  loading: number | null; // progress 0..1 while loading
  error: string | null;
  scoring: ScoringConfig | null;
  scores: { score: Uint8Array; tier: Uint8Array } | null;
  filters: Filters;
  view: View;
  selected: number | null; // lead index for the drawer
  pipeline: Pipeline;
  team: string[];
  me: string;
  settingsOpen: boolean;
  mapFocus: { lng: number; lat: number; zoom?: number } | null;
  activeList: string | null;
  weeklyGoal: number;
  sidebarW: number;
  sidebarOpen: boolean;
  guideOpen: boolean;
  base: Near | null; // my usual area, per market (Today + Nearby)
  mapStyle: 'light' | 'streets';
  sync: SyncState;
  member: Member | null; // signed-in team member (cloud mode)
  filtered: Int32Array | null; // leads matching the filters, best first (set by App)
  toast: { id: number; msg: string; undo?: () => void; next?: boolean } | null;
  profileGoal: number; // team goal: Clinket profiles per week (shared)

  set: (p: Partial<State>) => void;
  setFilters: (p: Partial<Filters>) => void;
  resetFilters: () => void;
  setScoring: (s: ScoringConfig) => void;
  updateLead: (id: string, patch: LeadPatch, note?: string) => void;
  bulkUpdate: (ids: string[], patch: LeadPatch) => void;
  importPipeline: (p: Pipeline) => number;
  setTeam: (team: string[]) => void;
  setMe: (me: string) => void;
  setBase: (b: Near | null) => void;
  replacePipeline: (p: Pipeline) => void;
  notify: (msg: string, undo?: () => void, next?: boolean) => void;
  setProfileGoal: (n: number) => void;
};

/** Taking a business someone else holds, or one whose hold ran out, counts as a new claim. */
const reclaim = (prev: Partial<PipelineEntry>, k: LeadPatch['k'], who: string) =>
  k === 'adding' && prev.k === 'adding' && (prev.kb !== who || Date.now() - (prev.ku ?? 0) > 3600e3);

/** Every new visit opens on Profiles; a refresh stays where you were. */
const lastView = () => (sessionStorage.getItem('lcc:view') as View | null) ?? 'setup';

export const useStore = create<State>((set, get) => ({
  manifest: [],
  datasetId: LS.get('dataset', 'ontario'),
  dataset: null,
  loading: null,
  error: null,
  scoring: null,
  scores: null,
  filters: emptyFilters(),
  view: lastView(),
  weeklyGoal: LS.get('weeklyGoal', 25),
  sidebarW: LS.get('sidebarW', 280),
  sidebarOpen: LS.get('sidebarOpen', true),
  guideOpen: !LS.get('guideSeen', false),
  base: null,
  mapStyle: LS.get('mapStyle', 'light'),
  sync: { state: 'off', pending: 0 },
  member: null,
  filtered: null,
  toast: null,
  profileGoal: 50,
  selected: null,
  pipeline: {},
  team: LS.get('team', ['Me']),
  me: LS.get('me', 'Me'),
  settingsOpen: false,
  mapFocus: null,
  activeList: null,

  set: (p) => {
    if (p.view) sessionStorage.setItem('lcc:view', p.view);
    if (p.weeklyGoal != null) LS.set('weeklyGoal', p.weeklyGoal);
    if (p.sidebarW != null) LS.set('sidebarW', p.sidebarW);
    if (p.sidebarOpen != null) LS.set('sidebarOpen', p.sidebarOpen);
    if (p.guideOpen === false) LS.set('guideSeen', true);
    if (p.mapStyle) LS.set('mapStyle', p.mapStyle);
    set(p);
  },
  setFilters: (p) => set({ filters: { ...get().filters, ...p } }),
  resetFilters: () => set({ filters: emptyFilters(), activeList: null }),
  setScoring: (s) => {
    LS.set('scoring:' + get().datasetId, s);
    settingsHook?.('scoring:' + get().datasetId, s);
    set({ scoring: s });
  },
  updateLead: (id, patch, note) => {
    const { pipeline, datasetId, me } = get();
    const prev = pipeline[id] ?? { s: 'new' as Status, u: 0 };
    const h = [...(prev.h ?? [])];
    const ev: NonNullable<PipelineEntry['h']>[number] = { t: Date.now(), by: me };
    if (patch.s && patch.s !== prev.s) ev.s = patch.s;
    if (patch.o !== undefined && patch.o !== prev.o) ev.o = patch.o || '(unassigned)';
    const setupChanged = patch.k !== undefined && ((patch.k || undefined) !== prev.k || reclaim(prev, patch.k, patch.kb ?? me));
    if (setupChanged) ev.k = patch.k || 'none';
    if (note) ev.note = note;
    if (ev.s || ev.o || ev.k || ev.note) h.push(ev);
    const t = Date.now();
    const merged = { ...prev, ...patch, u: t, h: h.slice(-50), ...(setupChanged ? { ku: t, kb: patch.kb ?? me } : {}) };
    if (!merged.k) delete merged.k;
    const next = { ...pipeline, [id]: merged as PipelineEntry };
    LS.set(pipeKey(datasetId), next);
    set({ pipeline: next });
    pushHook?.(datasetId, [id]);
  },
  bulkUpdate: (ids, patch) => {
    const { pipeline, datasetId, me } = get();
    const next = { ...pipeline };
    const t = Date.now();
    for (const id of ids) {
      const prev = next[id] ?? { s: 'new' as Status, u: 0 };
      const setupChanged = patch.k !== undefined && ((patch.k || undefined) !== prev.k || reclaim(prev, patch.k, patch.kb ?? me));
      const ev = {
        t,
        by: me,
        ...(patch.s ? { s: patch.s } : {}),
        ...(patch.o !== undefined ? { o: patch.o || '(unassigned)' } : {}),
        ...(setupChanged ? { k: patch.k || ('none' as const) } : {}),
      };
      const merged = { ...prev, ...patch, u: t, h: [...(prev.h ?? []), ev].slice(-50), ...(setupChanged ? { ku: t, kb: patch.kb ?? me } : {}) };
      if (!merged.k) delete merged.k;
      next[id] = merged as PipelineEntry;
    }
    LS.set(pipeKey(datasetId), next);
    set({ pipeline: next });
    pushHook?.(datasetId, ids);
  },
  importPipeline: (incoming) => {
    // Merge: newest update wins per lead.
    const { pipeline, datasetId } = get();
    const next = { ...pipeline };
    const changed: string[] = [];
    for (const [id, e] of Object.entries(incoming)) {
      if (!next[id] || (e.u ?? 0) > next[id].u) {
        next[id] = e;
        changed.push(id);
      }
    }
    LS.set(pipeKey(datasetId), next);
    set({ pipeline: next });
    if (changed.length) pushHook?.(datasetId, changed);
    return changed.length;
  },
  setTeam: (team) => {
    LS.set('team', team);
    set({ team });
  },
  setMe: (me) => {
    LS.set('me', me);
    set({ me });
  },
  setBase: (b) => {
    LS.set('base:' + get().datasetId, b);
    set({ base: b });
  },
  notify: (msg, undo, next) => set({ toast: { id: Date.now(), msg, undo, next } }),
  setProfileGoal: (n) => {
    LS.set('profilegoal:' + get().datasetId, n);
    settingsHook?.('profilegoal:' + get().datasetId, n);
    set({ profileGoal: n });
  },
  replacePipeline: (p) => {
    LS.set(pipeKey(get().datasetId), p);
    set({ pipeline: p });
  },
}));

export function loadDatasetState(id: string, country: 'CA' | 'IN') {
  LS.set('dataset', id);
  const saved = LS.get<ScoringConfig | null>('scoring:' + id, null);
  const def = defaultScoring(country);
  return {
    scoring: saved ? { ...def, ...saved, weights: { ...def.weights, ...saved.weights } } : def,
    pipeline: LS.get<Pipeline>(pipeKey(id), {}),
    base: LS.get<Near | null>('base:' + id, null),
    profileGoal: LS.get<number>('profilegoal:' + id, 50),
  };
}

export const statusOf = (p: Pipeline, id: string): Status => p[id]?.s ?? 'new';

// ---------------------------------------------------------------- outreach template
export const DEFAULT_TEMPLATE: Record<'CA' | 'IN', string> = {
  CA: `Hi {name} team, this is {me} from Clinket. We help local {category} businesses in {city} get booked online: a free Clinket page with your services, prices and reviews, and customers who book you directly. Would you be open to a quick 10-minute call this week?`,
  IN: `Namaste {name} team, I'm {me} from Clinket. We're onboarding trusted {category} providers in {area} to Clinket: a free online page with your services and prices, and bookings from customers nearby. No website needed. Can I share details on a quick call or visit?`,
};
export function getTemplate(datasetId: string, country: 'CA' | 'IN') {
  return LS.get<string>('template:' + datasetId, DEFAULT_TEMPLATE[country]);
}
export function saveTemplate(datasetId: string, t: string) {
  LS.set('template:' + datasetId, t);
  settingsHook?.('template:' + datasetId, t);
}
