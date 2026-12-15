import { useEffect, useMemo, useState } from 'react';
import { applyFilters } from './filters';
import { computeScores } from './scoring';
import { useStore } from './store';

/** Recomputes scores when the scoring config changes. */
export function useScoresSync() {
  const dataset = useStore((s) => s.dataset);
  const scoring = useStore((s) => s.scoring);
  const set = useStore((s) => s.set);
  useEffect(() => {
    if (!dataset || !scoring) return;
    const t = setTimeout(() => set({ scores: computeScores(dataset, scoring) }), 60);
    return () => clearTimeout(t);
  }, [dataset, scoring, set]);
}

/** Filtered lead indices, best score first. Deferred slightly so typing stays smooth. */
export function useFiltered(): Int32Array | null {
  const dataset = useStore((s) => s.dataset);
  const scores = useStore((s) => s.scores);
  const filters = useStore((s) => s.filters);
  const pipeline = useStore((s) => s.pipeline);
  const scoring = useStore((s) => s.scoring);
  const me = useStore((s) => s.me);
  const [debounced, setDebounced] = useState(filters);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(filters), filters.q !== debounced.q ? 180 : 0);
    return () => clearTimeout(t);
  }, [filters, debounced.q]);
  return useMemo(() => {
    if (!dataset || !scores || !scoring) return null;
    return applyFilters(dataset, scores, debounced, pipeline, scoring, me);
  }, [dataset, scores, debounced, pipeline, scoring, me]);
}

export const fmt = (n: number) => n.toLocaleString('en-US');
export const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '—');
