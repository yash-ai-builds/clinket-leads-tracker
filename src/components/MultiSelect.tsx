import { useMemo, useState } from 'react';
import { fmt } from '../lib/useLeads';

type Opt = { value: number; label: string; count: number; badge?: string };

export default function MultiSelect({
  options,
  selected,
  onChange,
  placeholder,
  limit = 60,
}: {
  options: Opt[];
  selected: number[];
  onChange: (v: number[]) => void;
  placeholder: string;
  limit?: number;
}) {
  const [q, setQ] = useState('');
  const sel = useMemo(() => new Set(selected), [selected]);
  const shown = useMemo(() => {
    const ql = q.toLowerCase();
    const m = ql ? options.filter((o) => o.label.toLowerCase().includes(ql)) : options;
    return m.slice(0, limit);
  }, [options, q, limit]);
  const toggle = (v: number) => onChange(sel.has(v) ? selected.filter((x) => x !== v) : [...selected, v]);
  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);
  return (
    <div className="ms">
      {selected.length > 0 && (
        <div className="sel">
          {selected.map((v) => (
            <button key={v} className="chip on" onClick={() => toggle(v)} title="Remove">
              {byValue.get(v)?.label ?? v} ×
            </button>
          ))}
        </div>
      )}
      <input placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
      <ul>
        {shown.map((o) => (
          <li key={o.value} onClick={() => toggle(o.value)}>
            <input type="checkbox" readOnly checked={sel.has(o.value)} />
            <span className="lbl">{o.label}</span>
            {o.badge && <span className="pri">{o.badge}</span>}
            <span className="c num">{fmt(o.count)}</span>
          </li>
        ))}
        {shown.length === 0 && <li className="tiny">No match</li>}
      </ul>
    </div>
  );
}
