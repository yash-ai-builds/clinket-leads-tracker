import { useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, X } from 'lucide-react';
import { fmt } from '../lib/useLeads';

type Opt = { value: number; label: string; count: number };

/** A compact "type to pick" box. Clicking a name switches to it; its + adds it to what's already picked. */
export default function PickOne({ label, options, selected, onChange, placeholder }: { label: string; options: Opt[]; selected: number[]; onChange: (v: number[]) => void; placeholder: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const m = ql ? options.filter((o) => o.label.toLowerCase().includes(ql)) : options;
    // names that start with what was typed come first
    if (ql) m.sort((a, b) => +!a.label.toLowerCase().startsWith(ql) - +!b.label.toLowerCase().startsWith(ql));
    return m.slice(0, 50);
  }, [options, q]);
  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);
  const current = selected.length === 1 ? byValue.get(selected[0])?.label : selected.length > 1 ? `${selected.length} picked` : '';
  const pick = (v: number, add = false) => {
    onChange(add ? (selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]) : [v]);
    if (add) return; // keep the list open to add more
    setQ('');
    setOpen(false);
    input.current?.blur();
  };

  return (
    <div className={`pick1 ${selected.length ? 'on' : ''}`}>
      <span className="pick1-l">{label}</span>
      <div className="pick1-box">
        <input
          ref={input}
          value={open ? q : current}
          placeholder={current || placeholder}
          onFocus={() => (setOpen(true), setHi(0))}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => (setQ(e.target.value), setHi(0))}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') (e.preventDefault(), setHi(Math.min(hi + 1, shown.length - 1)));
            else if (e.key === 'ArrowUp') (e.preventDefault(), setHi(Math.max(hi - 1, 0)));
            else if (e.key === 'Enter' && shown[hi]) pick(shown[hi].value);
            else if (e.key === 'Escape') input.current?.blur();
          }}
        />
        {selected.length > 0 ? (
          <button className="ghost" title={`Any ${label.toLowerCase()}`} onMouseDown={(e) => e.preventDefault()} onClick={() => onChange([])}>
            <X size={14} />
          </button>
        ) : (
          <ChevronDown size={14} className="muted" />
        )}
        {open && (
          <ul>
            {shown.map((o, k) => (
              <li key={o.value} className={k === hi ? 'hi' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o.value)} onMouseEnter={() => setHi(k)}>
                <span>{o.label}</span>
                <span className="c num">{fmt(o.count)}</span>
                {selected.length > 0 && (
                  <button className="plus" title={selected.includes(o.value) ? 'Remove' : 'Add this one too'} onClick={(e) => (e.stopPropagation(), pick(o.value, true))}>
                    {selected.includes(o.value) ? <Check size={13} /> : <Plus size={13} />}
                  </button>
                )}
              </li>
            ))}
            {!shown.length && <li className="tiny">No match</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
