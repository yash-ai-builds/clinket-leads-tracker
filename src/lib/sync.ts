// Cloud sync for the pipeline (cloud mode only).
// - On start: pull every row for the market, then keep up with live changes.
// - Catch-up pulls (only rows changed since the last one) on reconnect, when the tab comes back,
//   when the network returns and every few minutes, so a dropped live connection never leaves a
//   screen out of date.
// - Local edits are queued in this browser (nothing is lost offline or if the tab closes) and sent
//   in batches. A row the server can't accept never blocks the others.
// - The server is the source of truth for every lead that has no unsent local change.
// - The database keeps the newer of two changes, merges their history and logs everything
//   (see supabase/migrations/002_go_live.sql).
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { SetupStage } from './setup';
import { LS, setPushHook, setSettingsHook, useStore, type Pipeline, type PipelineEntry, type Status } from './store';

type Row = {
  dataset: string;
  lead_id: string;
  status: string;
  owner: string | null;
  notes: string | null;
  follow_up: string | null;
  history: PipelineEntry['h'] | null;
  updated_at: string;
  updated_by: string | null;
  setup_stage: string | null;
  clinket_ref: string | null;
  setup_note: string | null;
  setup_at: string | null;
  setup_by: string | null;
  server_at?: string;
};

const toEntry = (r: Row): PipelineEntry => ({
  s: r.status as Status,
  ...(r.owner ? { o: r.owner } : {}),
  ...(r.notes ? { n: r.notes } : {}),
  ...(r.follow_up ? { f: r.follow_up } : {}),
  u: Date.parse(r.updated_at),
  h: Array.isArray(r.history) ? r.history : [],
  ...(r.setup_stage ? { k: r.setup_stage as SetupStage | 'profile' } : {}),
  ...(r.clinket_ref ? { c: r.clinket_ref } : {}),
  ...(r.setup_note ? { kn: r.setup_note } : {}),
  ...(r.setup_at ? { ku: Date.parse(r.setup_at) } : {}),
  ...(r.setup_by ? { kb: r.setup_by } : {}),
});

const toRow = (ds: string, id: string, e: PipelineEntry, me: string): Omit<Row, 'server_at'> => ({
  dataset: ds,
  lead_id: id,
  status: e.s,
  owner: e.o || null,
  notes: e.n || null,
  follow_up: e.f || null,
  history: e.h ?? [],
  updated_at: new Date(e.u).toISOString(),
  updated_by: me,
  setup_stage: e.k ?? null,
  clinket_ref: e.c || null,
  setup_note: e.kn || null,
  setup_at: e.ku ? new Date(e.ku).toISOString() : null,
  setup_by: e.kb || null,
});

/** Union of two histories (same event = same time + author), oldest first. */
function mergeHistory(a: PipelineEntry['h'] = [], b: PipelineEntry['h'] = []) {
  const seen = new Map<string, NonNullable<PipelineEntry['h']>[number]>();
  for (const h of [...a, ...b]) seen.set(`${h.t}|${h.by ?? ''}`, h);
  return [...seen.values()].sort((x, y) => x.t - y.t).slice(-50);
}

const NEEDS_UPDATE =
  'The database needs a one-time update before changes can be saved: run supabase/migrations/002_go_live.sql in the Supabase SQL Editor. Your changes are kept safely in this browser until then.';
/** Supabase errors in plain words. */
function explain(e: unknown) {
  const m = (e as { message?: string })?.message ?? String(e);
  if (/setup_|clinket_ref|server_at|schema cache/.test(m)) return NEEDS_UPDATE;
  if (/JWT|jwt|401|not authorized|permission denied|row-level security/i.test(m)) return 'Your sign-in has expired or your access was removed. Sign out and in again; your changes are kept in this browser.';
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Offline. Changes are kept in this browser and sent when the connection is back.';
  return m;
}
/** A problem with the data itself (retrying won't help), as opposed to network or sign-in. */
const isDataError = (e: { code?: string } | null) => !!e?.code && /^(22|23)/.test(e.code);

let ds = '';
let channel: RealtimeChannel | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let flushing = false;
let pulling = false;
let lastServerAt = ''; // newest server_at seen ('' = do a full pull)
let hasServerAt = true; // false until the go-live SQL has been run
let lastPull = 0;

const pendingKey = (d: string) => 'pending:' + d;
const getPending = () => new Set(LS.get<string[]>(pendingKey(ds), []));
const savePending = (p: Set<string>) => {
  LS.set(pendingKey(ds), [...p]);
  setSync({ pending: p.size });
};
const setSync = (p: Partial<ReturnType<typeof useStore.getState>['sync']>) => useStore.setState((s) => ({ sync: { ...s.sync, ...p } }));

// shared settings that failed to save are retried too
const settingsKey = 'pendingSettings';
const getPendingSettings = () => LS.get<Record<string, unknown>>(settingsKey, {});

function applyRemote(rows: Row[]) {
  const st = useStore.getState();
  const pending = getPending();
  const next: Pipeline = { ...st.pipeline };
  let changed = false;
  for (const r of rows) {
    if (r.dataset !== ds) continue;
    if (r.server_at && r.server_at > lastServerAt) lastServerAt = r.server_at;
    const e = toEntry(r);
    const cur = next[r.lead_id];
    if (!cur || !pending.has(r.lead_id) || e.u > cur.u) {
      // no unsent change here (or the server's is newer): the server's version is the truth
      next[r.lead_id] = { ...e, h: mergeHistory(cur?.h, e.h) };
      changed = true;
    } else {
      // keep my unsent change, but don't lose anyone's history notes
      const h = mergeHistory(cur.h, e.h);
      if (h.length !== (cur.h?.length ?? 0)) {
        next[r.lead_id] = { ...cur, h };
        changed = true;
      }
    }
  }
  if (changed) st.replacePipeline(next);
}

/** Pull rows changed since the last pull (or everything the first time). */
async function pull(full = false) {
  if (!supabase || !ds || pulling) return;
  pulling = true;
  const dataset = ds;
  try {
    const incremental = !full && hasServerAt && !!lastServerAt;
    const rows: Row[] = [];
    for (let from = 0; ; from += 1000) {
      let q = supabase.from('lead_progress').select('*').eq('dataset', dataset);
      // a small overlap so rows written in the same instant are never skipped
      if (incremental) q = q.gte('server_at', new Date(Date.parse(lastServerAt) - 5000).toISOString());
      const { data, error } = await q.order(hasServerAt ? 'server_at' : 'lead_id').order('lead_id').range(from, from + 999);
      if (error) {
        if (/server_at/.test(error.message) && hasServerAt) {
          hasServerAt = false; // go-live SQL not run yet: fall back to full pulls
          pulling = false;
          return pull(true);
        }
        throw error;
      }
      rows.push(...(data as Row[]));
      if (data.length < 1000) break;
    }
    if (ds !== dataset) return;
    applyRemote(rows);
    lastPull = Date.now();
    if (!hasServerAt) setSync({ state: 'error', error: NEEDS_UPDATE });
  } catch (e) {
    setSync({ state: 'error', error: explain(e) });
  } finally {
    pulling = false;
  }
}

function schedule(ms = 400) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(flush, ms);
}

async function upsertRows(rows: ReturnType<typeof toRow>[]) {
  const { error } = await supabase!.from('lead_progress').upsert(rows, { onConflict: 'dataset,lead_id' });
  if (!error) return { failed: [] as string[], error: null };
  if (!isDataError(error)) throw error;
  // One bad row: send the rest one by one so they still get saved.
  const failed: string[] = [];
  let last = error;
  for (const r of rows) {
    const { error: e1 } = await supabase!.from('lead_progress').upsert(r, { onConflict: 'dataset,lead_id' });
    if (e1) {
      if (!isDataError(e1)) throw e1;
      failed.push(r.lead_id);
      last = e1;
    }
  }
  return { failed, error: last };
}

async function flush() {
  if (!supabase || flushing || !ds) return;
  // settings first (small)
  const ps = getPendingSettings();
  for (const [key, value] of Object.entries(ps)) {
    const { error } = await supabase.from('app_settings').upsert({ key, value, updated_at: new Date().toISOString() });
    if (!error) {
      const left = getPendingSettings();
      delete left[key];
      LS.set(settingsKey, left);
    }
  }
  const pending = getPending();
  if (!pending.size) {
    if (hasServerAt) setSync({ state: 'live', pending: 0, error: undefined });
    return;
  }
  flushing = true;
  setSync({ state: 'saving' });
  const st = useStore.getState();
  const ids = [...pending].filter((id) => st.pipeline[id]);
  const failed: string[] = [];
  let dataErr: unknown = null;
  try {
    for (let k = 0; k < ids.length; k += 500) {
      const rows = ids.slice(k, k + 500).map((id) => toRow(ds, id, st.pipeline[id], st.me));
      const res = await upsertRows(rows);
      failed.push(...res.failed);
      if (res.error) dataErr = res.error;
    }
    // drop what we sent, unless it changed again while saving (failed rows stay queued)
    const now = useStore.getState().pipeline;
    const left = getPending();
    for (const id of ids) if (!failed.includes(id) && now[id]?.u === st.pipeline[id]?.u) left.delete(id);
    for (const id of pending) if (!now[id]) left.delete(id);
    savePending(left);
    if (failed.length) {
      setSync({ state: 'error', error: `${failed.length} change${failed.length > 1 ? 's' : ''} couldn't be saved (${explain(dataErr)}). They are kept in this browser.` });
      schedule(60000);
    } else {
      setSync({ state: left.size ? 'saving' : 'live', error: hasServerAt ? undefined : NEEDS_UPDATE });
      if (left.size) schedule(200);
    }
    void pull(); // confirm what the server now has (also brings in anything we missed)
  } catch (e) {
    setSync({ state: 'error', error: explain(e) });
    schedule(15000); // network or sign-in problem: retry
  } finally {
    flushing = false;
  }
}

export async function startSync(dataset: string) {
  if (!supabase) return;
  stopSync();
  ds = dataset;
  lastServerAt = '';
  hasServerAt = true;
  setSync({ state: 'loading', pending: getPending().size, error: undefined });

  setPushHook((d, ids) => {
    if (d !== ds) return;
    const p = getPending();
    for (const id of ids) p.add(id);
    savePending(p);
    schedule();
  });
  setSettingsHook((key, value) => {
    LS.set(settingsKey, { ...getPendingSettings(), [key]: value });
    schedule(0);
  });

  try {
    // shared settings: scoring weights, outreach message, weekly profile goal
    const { data: settings } = await supabase.from('app_settings').select('key,value').in('key', [`scoring:${dataset}`, `template:${dataset}`, `profilegoal:${dataset}`]);
    if (ds !== dataset) return;
    const unsent = getPendingSettings();
    for (const s of settings ?? []) {
      if (s.key in unsent) continue; // my unsent change wins
      LS.set(s.key, s.value);
      if (s.key.startsWith('profilegoal:') && typeof s.value === 'number') useStore.setState({ profileGoal: s.value });
      if (s.key.startsWith('scoring:')) useStore.setState((st) => ({ scoring: { ...st.scoring!, ...(s.value as object), weights: { ...st.scoring!.weights, ...(s.value as { weights?: object }).weights } } }));
    }

    await pull(true);
    if (ds !== dataset) return;

    channel = supabase
      .channel('lead_progress:' + dataset)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lead_progress', filter: `dataset=eq.${dataset}` }, (msg) => {
        const r = msg.new as Row;
        if (r?.lead_id) applyRemote([r]);
      })
      .subscribe((status) => {
        // after a reconnect, fetch what changed while the live connection was down
        if (status === 'SUBSCRIBED' && lastPull && Date.now() - lastPull > 5000) void pull();
      });
    if (useStore.getState().sync.state !== 'error') setSync({ state: 'live' });
    pollTimer = setInterval(() => void pull(), 4 * 60 * 1000);
    flush();
  } catch (e) {
    setSync({ state: 'error', error: explain(e) });
  }
}

export function stopSync() {
  if (channel) void supabase?.removeChannel(channel);
  channel = null;
  if (timer) clearTimeout(timer);
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  setPushHook(null);
  setSettingsHook(null);
}

/** Number of changes in this browser that haven't reached the cloud yet. */
export const unsentCount = () => (ds ? getPending().size + Object.keys(getPendingSettings()).length : 0);

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    schedule(0);
    void pull();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && ds && Date.now() - lastPull > 60000) {
      void pull();
      schedule(0);
    }
  });
  // closing the tab with unsent changes: they're kept in this browser, but warn anyway
  window.addEventListener('beforeunload', (ev) => {
    if (unsentCount() > 0 && navigator.onLine) {
      ev.preventDefault();
      ev.returnValue = '';
    }
  });
}
