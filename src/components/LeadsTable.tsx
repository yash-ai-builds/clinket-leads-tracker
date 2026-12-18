import { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, Download, Share2, Globe, Mail, MessageCircle, Star } from 'lucide-react';
import { FLAG } from '../lib/data';
import { exportLeadsCsv } from '../lib/export';
import { TIER_COLOR, TIERS } from '../lib/scoring';
import { STATUS_COLOR, STATUS_LABEL, STATUSES, statusOf, useStore, type Status } from '../lib/store';
import { fmt } from '../lib/useLeads';
import ProfileBadge from './ProfileBadge';
import BizLogo from './BizLogo';
import { stageOf } from '../lib/setup';

type SortKey = 'score' | 'name' | 'cat' | 'city' | 'rating' | 'status' | 'owner' | 'clinket';

export default function LeadsTable({ idx }: { idx: Int32Array }) {
  const d = useStore((s) => s.dataset)!;
  const scores = useStore((s) => s.scores)!;
  const pipeline = useStore((s) => s.pipeline);
  const team = useStore((s) => s.team);
  const me = useStore((s) => s.me);
  const selectedLead = useStore((s) => s.selected);
  const set = useStore((s) => s.set);
  const bulkUpdate = useStore((s) => s.bulkUpdate);
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'score', dir: -1 });
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);

  const rows = useMemo(() => {
    if (sort.k === 'score' && sort.dir === -1) return idx;
    const a = Array.from(idx);
    const k = sort.k;
    const val = (i: number): string | number => {
      switch (k) {
        case 'score': return scores.score[i];
        case 'name': return d.nameLower[i];
        case 'cat': return d.cats[d.cat[i]].label;
        case 'city': return d.cities[d.city[i]] ?? '';
        case 'rating': return Number.isNaN(d.rating[i]) ? -1 : d.rating[i];
        case 'status': return STATUSES.findIndex((s) => s.id === statusOf(pipeline, d.id[i]));
        case 'owner': return pipeline[d.id[i]]?.o ?? '';
        case 'clinket': return ['live', 'created', 'adding', 'skip', 'none'].indexOf(stageOf(pipeline[d.id[i]]));
      }
    };
    a.sort((x, y) => {
      const vx = val(x), vy = val(y);
      const c = vx < vy ? -1 : vx > vy ? 1 : scores.score[y] - scores.score[x];
      return c * sort.dir;
    });
    return Int32Array.from(a);
  }, [idx, sort, d, scores, pipeline]);

  const parent = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => parent.current, estimateSize: () => 46, overscan: 12 });

  const head = (k: SortKey | null, label: string) => (
    <div
      className={k ? '' : 'nosort'}
      onClick={() => k && setSort((s) => (s.k === k ? { k, dir: (s.dir * -1) as 1 | -1 } : { k, dir: k === 'score' || k === 'rating' ? -1 : 1 }))}
    >
      {label}
      {k && sort.k === k && (sort.dir === -1 ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
    </div>
  );

  const selIds = () => [...sel].map((i) => d.id[i]);
  const allSelected = sel.size > 0 && sel.size === rows.length;
  const doExport = async (list: ArrayLike<number>, name: string) => {
    setBusy('Preparing export…');
    try {
      await exportLeadsCsv(d, list, scores, pipeline, name, (p) => setBusy(`Preparing export… ${Math.round(p * 100)}%`));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="table-wrap">
      <div className="table-tools">
        <h2>All leads</h2>
        <span className="muted num">{fmt(rows.length)} match your filters · best first</span>
        <div className="grow" />
        <button className="btn" disabled={!!busy || !rows.length} onClick={() => doExport(rows, `clinket-${d.meta.id}-leads-${rows.length}`)}>
          <Download size={14} /> {busy ?? `Export ${fmt(rows.length)} to CSV`}
        </button>
      </div>
      {sel.size > 0 && (
        <div className="bulk">
          <b>{fmt(sel.size)} selected</b>
          <button className="btn sm" onClick={() => bulkUpdate(selIds(), { s: 'queued', o: me })}>
            Add to my list
          </button>
          <select
            value=""
            onChange={(e) => {
              if (!e.target.value) return;
              bulkUpdate(selIds(), { s: e.target.value as Status });
            }}
          >
            <option value="">Set status…</option>
            {STATUSES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <select
            value=""
            onChange={(e) => {
              if (!e.target.value) return;
              bulkUpdate(selIds(), { o: e.target.value === '__none' ? '' : e.target.value });
            }}
          >
            <option value="">Assign to…</option>
            {team.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
            <option value="__none">Unassign</option>
          </select>
          <button className="btn sm" disabled={!!busy} onClick={() => doExport([...sel], `clinket-${d.meta.id}-selected-${sel.size}`)}>
            <Download size={13} /> Export selected
          </button>
          <button className="btn sm" onClick={() => setSel(new Set())}>
            Clear selection
          </button>
        </div>
      )}
      <div ref={parent} style={{ flex: 1, overflow: 'auto' }}>
        <div className="thead">
          <div className="nosort">
            <input
              type="checkbox"
              checked={allSelected}
              title="Select all leads in this list"
              onChange={() => setSel(allSelected ? new Set() : new Set(rows))}
            />
          </div>
          {head('score', 'Score')}
          {head('name', 'Business')}
          {head(null, 'Phone')}
          {head(null, 'Also has')}
          {head('status', 'Status')}
          {head('owner', 'Owner')}
          {head('clinket', 'Clinket profile')}
        </div>
        <div style={{ height: v.getTotalSize(), position: 'relative' }}>
          {v.getVirtualItems().map((vi) => {
            const i = rows[vi.index];
            const p = pipeline[d.id[i]];
            const st = p?.s ?? 'new';
            const fl = d.flags[i];
            return (
              <div
                key={vi.key}
                className={`trow ${selectedLead === i ? 'sel' : ''}`}
                style={{ position: 'absolute', top: 0, left: 0, right: 0, height: vi.size, transform: `translateY(${vi.start}px)` }}
                onClick={() => set({ selected: i })}
              >
                <div onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={sel.has(i)}
                    onChange={() =>
                      setSel((s) => {
                        const n = new Set(s);
                        if (n.has(i)) n.delete(i);
                        else n.add(i);
                        return n;
                      })
                    }
                  />
                </div>
                <div>
                  <span className="tier-pill" style={{ background: TIER_COLOR[TIERS[scores.tier[i]]] }} title={`Tier ${TIERS[scores.tier[i]]}`}>
                    {scores.score[i]}
                  </span>
                </div>
                <div className="biz">
                  <BizLogo i={i} size={30} />
                  <div style={{ minWidth: 0 }}>
                  <div className="nm">{d.name[i]}</div>
                  <div className="sub">
                    {fl & (FLAG.dup | FLAG.sharedPhone) ? '⚠ check duplicate · ' : ''}
                    {d.cats[d.cat[i]].label} · {d.area[i] >= 0 ? d.areas[d.area[i]] + ', ' : ''}
                    {d.cities[d.city[i]] ?? ''}
                  </div>
                  </div>
                </div>
                <div className="num">
                  {d.phone[i] || <span className="tiny">no phone</span>}
                  {fl & FLAG.mobile ? <MessageCircle size={12} style={{ marginLeft: 5, color: '#067a1a', verticalAlign: -1 }} aria-label="Mobile" /> : null}
                </div>
                <div>
                  <span className="ico">
                    <Mail size={16} className={d.email[i] ? 'y' : ''} aria-label={d.email[i] ? 'Has email' : 'No email'} />
                    <Globe size={16} className={d.website[i] ? 'y' : ''} aria-label={d.website[i] ? 'Has website' : 'No website'} />
                    <Share2 size={16} className={fl & (FLAG.facebook | FLAG.instagram) ? 'y' : ''} aria-label="Social media" />
                    {!Number.isNaN(d.rating[i]) && <Star size={16} className="y" aria-label={`Rated ${d.rating[i]}`} />}
                  </span>
                </div>
                <div>
                  <span className="status-pill">
                    <span className="dot" style={{ background: STATUS_COLOR[st] }} />
                    {STATUS_LABEL[st]}
                  </span>
                </div>
                <div className="muted">{p?.o || <span className="tiny">—</span>}</div>
                <div>
                  <ProfileBadge id={d.id[i]} quietNone />
                </div>
              </div>
            );
          })}
        </div>
        {rows.length === 0 && <div className="empty">No leads match these filters.</div>}
      </div>
    </div>
  );
}
