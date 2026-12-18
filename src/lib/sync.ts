// Cloud sync for the pipeline (cloud mode only).
// - On start: pull every row for the market, merge (newest change wins), subscribe to live changes.
// - Local edits are queued (persisted, so nothing is lost offline) and upserted in batches.
// - The database ignores an update older than what it already has (see supabase/schema.sql).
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
};

const toEntry = (r: Row): PipelineEntry => ({
  s: r.status as Status,
  ...(r.owner ? { o: r.owner } : {}),
  ...(r.notes ? { n: r.notes } : {}),
  ...(r.follow_up ? { f: r.follow_up } : {}),
  u: Date.parse(r.updated_at),
  h: r.history ?? [],
  ...(r.setup_stage ? { k: r.setup_stage as SetupStage | 'profile' } : {}),
  ...(r.clinket_ref ? { c: r.clinket_ref } : {}),
  ...(r.setup_note ? { kn: r.setup_note } : {}),
  ...(r.setup_at ? { ku: Date.parse(r.setup_at) } : {}),
  ...(r.setup_by ? { kb: r.setup_by } : {}),
});

const toRow = (ds: string, id: string, e: PipelineEntry, me: string): Row => ({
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

/** Supabase errors, with a hint when the setup columns were never added. */
function explain(e: unknown) {
  const m = (e as Error)?.message ?? String(e);
  return /setup_|clinket_ref/.test(m) ? 'The database needs the Clinket setup columns: run supabase/migrations/001_clinket_setup.sql in the Supabase SQL editor. Your changes are kept on this computer until then.' : m;
}

let ds = '';
let channel: RealtimeChannel | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;

const pendingKey = (d: string) => 'pending:' + d;
const getPending = () => new Set(LS.get<string[]>(pendingKey(ds), []));
const savePending = (p: Set<string>) => {
  LS.set(pendingKey(ds), [...p]);
  setSync({ pending: p.size });
};
const setSync = (p: Partial<ReturnType<typeof useStore.getState>['sync']>) => useStore.setState((s) => ({ sync: { ...s.sync, ...p } }));

function applyRemote(rows: Row[]) {
  const st = useStore.getState();
  const next: Pipeline = { ...st.pipeline };
  let changed = false;
  for (const r of rows) {
    if (r.dataset !== ds) continue;
    const e = toEntry(r);
    const cur = next[r.lead_id];
    if (!cur || e.u > cur.u) {
      next[r.lead_id] = { ...e, h: mergeHistory(cur?.h, e.h) };
      changed = true;
    }
  }
  if (changed) st.replacePipeline(next);
}

function schedule(ms = 400) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(flush, ms);
}

async function flush() {
  if (!supabase || flushing || !ds) return;
  const pending = getPending();
  if (!pending.size) return setSync({ state: 'live', pending: 0, error: undefined });
  flushing = true;
  setSync({ state: 'saving' });
  const st = useStore.getState();
  const ids = [...pending].filter((id) => st.pipeline[id]);
  try {
    for (let k = 0; k < ids.length; k += 500) {
      const rows = ids.slice(k, k + 500).map((id) => toRow(ds, id, st.pipeline[id], st.me));
      const { error } = await supabase.from('lead_progress').upsert(rows, { onConflict: 'dataset,lead_id' });
      if (error) throw error;
    }
    // drop what we sent, unless it changed again while saving
    const now = useStore.getState().pipeline;
    const left = getPending();
    for (const id of ids) if (now[id]?.u === st.pipeline[id]?.u) left.delete(id);
    for (const id of pending) if (!now[id]) left.delete(id);
    savePending(left);
    setSync({ state: left.size ? 'saving' : 'live', error: undefined });
    if (left.size) schedule(200);
  } catch (e) {
    setSync({ state: 'error', error: explain(e) });
    schedule(15000); // retry
  } finally {
    flushing = false;
  }
}

export async function startSync(dataset: string) {
  if (!supabase) return;
  stopSync();
  ds = dataset;
  setSync({ state: 'loading', pending: getPending().size, error: undefined });

  setPushHook((d, ids) => {
    if (d !== ds) return;
    const p = getPending();
    for (const id of ids) p.add(id);
    savePending(p);
    schedule();
  });
  setSettingsHook((key, value) => {
    void supabase!.from('app_settings').upsert({ key, value, updated_at: new Date().toISOString() });
  });

  try {
    // shared settings: scoring weights + outreach message
    const { data: settings } = await supabase.from('app_settings').select('key,value').in('key', [`scoring:${dataset}`, `template:${dataset}`, `profilegoal:${dataset}`]);
    if (ds !== dataset) return;
    for (const s of settings ?? []) {
      LS.set(s.key, s.value);
      if (s.key.startsWith('profilegoal:') && typeof s.value === 'number') useStore.setState({ profileGoal: s.value });
      if (s.key.startsWith('scoring:')) useStore.setState((st) => ({ scoring: { ...st.scoring!, ...(s.value as object), weights: { ...st.scoring!.weights, ...(s.value as { weights?: object }).weights } } }));
    }

    const rows: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('lead_progress').select('*').eq('dataset', dataset).order('lead_id').range(from, from + 999);
      if (error) throw error;
      rows.push(...(data as Row[]));
      if (data.length < 1000) break;
    }
    if (ds !== dataset) return;
    applyRemote(rows);

    channel = supabase
      .channel('lead_progress:' + dataset)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lead_progress', filter: `dataset=eq.${dataset}` }, (msg) => {
        const r = msg.new as Row;
        if (r?.lead_id) applyRemote([r]);
      })
      .subscribe();
    setSync({ state: 'live' });
    flush();
  } catch (e) {
    setSync({ state: 'error', error: (e as Error).message ?? String(e) });
  }
}

export function stopSync() {
  if (channel) void supabase?.removeChannel(channel);
  channel = null;
  if (timer) clearTimeout(timer);
  setPushHook(null);
  setSettingsHook(null);
}

if (typeof window !== 'undefined') window.addEventListener('online', () => schedule(0));
