import { useMemo, useState } from 'react';
import { CalendarClock } from 'lucide-react';
import { TIER_COLOR, TIERS } from '../lib/scoring';
import { STATUS_COLOR, useStore, type Status } from '../lib/store';
import ProfileBadge from './ProfileBadge';
import { fmt, pct } from '../lib/useLeads';
import { niceDate } from '../lib/outcomes';

// Five simple columns; "Closed" holds both "not interested" and "bad data".
const COLS: { id: string; label: string; hint: string; statuses: Status[]; drop: Status; icon?: string }[] = [
  { id: 'queued', label: 'To contact', hint: 'On someone’s list', statuses: ['queued'], drop: 'queued' },
  { id: 'contacted', label: 'Contacted', hint: 'Reached out, waiting', statuses: ['contacted'], drop: 'contacted' },
  { id: 'interested', label: 'Interested', hint: 'Help them sign up', statuses: ['interested'], drop: 'interested' },
  { id: 'onboarded', label: 'Signed up', hint: 'On Clinket 🎉', statuses: ['onboarded'], drop: 'onboarded', icon: '✓' },
  { id: 'closed', label: 'Closed', hint: 'Not interested / bad data', statuses: ['not_interested', 'bad_data'], drop: 'not_interested', icon: '✕' },
];
const COLUMNS: Status[] = ['queued', 'contacted', 'interested', 'onboarded', 'not_interested', 'bad_data'];
const PER_COL = 150;

export default function PipelineView({ idx }: { idx: Int32Array }) {
  const d = useStore((s) => s.dataset)!;
  const scores = useStore((s) => s.scores)!;
  const pipeline = useStore((s) => s.pipeline);
  const me = useStore((s) => s.me);
  const set = useStore((s) => s.set);
  const updateLead = useStore((s) => s.updateLead);
  const [mine, setMine] = useState(false);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const cols = useMemo(() => {
    const m = new Map<Status, number[]>(COLUMNS.map((c) => [c, []]));
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      const e = pipeline[d.id[i]];
      if (!e || e.s === 'new') continue;
      if (mine && e.o !== me) continue;
      m.get(e.s)?.push(i);
    }
    // follow-ups due first, then by date, then score
    for (const list of m.values())
      list.sort((a, b) => {
        const fa = pipeline[d.id[a]]?.f || '9999', fb = pipeline[d.id[b]]?.f || '9999';
        return fa < fb ? -1 : fa > fb ? 1 : scores.score[b] - scores.score[a];
      });
    return m;
  }, [idx, pipeline, d, scores, mine, me]);

  const count = (s: Status) => cols.get(s)!.length;
  const touched = COLUMNS.reduce((a, s) => a + count(s), 0) - count('queued');
  const positive = count('interested') + count('onboarded');
  const dueList = useMemo(
    () =>
      [...cols.entries()]
        .filter(([s]) => !['onboarded', 'not_interested', 'bad_data'].includes(s))
        .flatMap(([, l]) => l)
        .filter((i) => {
          const f = pipeline[d.id[i]]?.f;
          return f && f <= today;
        }),
    [cols, pipeline, d, today],
  );

  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <div className="page-h">
        <div>
          <h1>Pipeline</h1>
          <p>Everyone's leads, from first contact to signed up. Drag a card to move it, or click it to log what happened.</p>
        </div>
        <label className="toggle">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only leads assigned to me ({me})
        </label>
      </div>

      <div className="kpis" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <Stat k="Contacted so far" v={fmt(touched)} s={`${fmt(count('queued'))} more waiting to be contacted`} />
        <Stat k="Said yes" v={fmt(positive)} s={touched ? `${pct(positive, touched)} of everyone contacted` : 'Interested or signed up'} />
        <Stat k="Follow-ups due" v={fmt(dueList.length)} s="Today or overdue" />
      </div>

      {dueList.length > 0 && (
        <div className="card">
          <div className="card-h">
            <h3>
              <CalendarClock size={15} /> Follow-ups due
            </h3>
          </div>
          <div className="card-b chips">
            {dueList.slice(0, 40).map((i) => (
              <button key={i} className="chip" onClick={() => set({ selected: i })}>
                <span className="dot" style={{ background: STATUS_COLOR[pipeline[d.id[i]].s] }} />
                {d.name[i]} <span className="due">{niceDate(pipeline[d.id[i]].f)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {touched + count('queued') === 0 ? (
        <div className="card empty">
          <h3>No leads in the pipeline yet</h3>
          <p>
            Open the <b>Map</b> to assign the best leads in an area to a team member, or select rows in <b>Leads</b> and set their status to “To contact”.
          </p>
        </div>
      ) : (
        <div className="board">
          {COLS.map((c) => {
            const list = c.statuses.flatMap((x) => cols.get(x)!);
            return (
              <div
                key={c.id}
                className={`col ${dragOver === c.id ? 'drop' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(c.id);
                }}
                onDragLeave={() => setDragOver(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(null);
                  const id = e.dataTransfer.getData('text/plain');
                  if (id && !c.statuses.includes(pipeline[id]?.s)) updateLead(id, { s: c.drop });
                }}
              >
                <div className="col-h">
                  <span className="dot" style={{ width: 9, height: 9, borderRadius: '50%', background: STATUS_COLOR[c.drop] }} />
                  {c.icon && <span aria-hidden>{c.icon}</span>}
                  {c.label}
                  <span className="n num">{fmt(list.length)}</span>
                </div>
                <div className="col-hint">{c.hint}</div>
                <div className="col-list">
                  {list.slice(0, PER_COL).map((i) => {
                    const e = pipeline[d.id[i]];
                    return (
                      <div
                        key={i}
                        className="pcard"
                        draggable
                        onDragStart={(ev) => ev.dataTransfer.setData('text/plain', d.id[i])}
                        onClick={() => set({ selected: i })}
                      >
                        <div className="t">
                          <span className="tier-pill" style={{ background: TIER_COLOR[TIERS[scores.tier[i]]], minWidth: 30, height: 20, fontSize: 11 }}>
                            {scores.score[i]}
                          </span>
                          <ProfileBadge id={d.id[i]} mode="icon" />
                          <span>{d.name[i]}</span>
                        </div>
                        <div className="m">
                          <span>
                            {d.cats[d.cat[i]].label} · {d.cities[d.city[i]] ?? ''}
                          </span>
                        </div>
                        <div className="m">
                          <span>{e.o || 'Unassigned'}</span>
                          {e.f && <span className={e.f <= today ? 'due' : ''}>⏰ {niceDate(e.f)}</span>}
                        </div>
                        {e.n && <div className="tiny" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.n}</div>}
                      </div>
                    );
                  })}
                  {list.length > PER_COL && <div className="tiny" style={{ padding: 6 }}>+{fmt(list.length - PER_COL)} more — use filters or the Leads view</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Stat({ k, v, s }: { k: string; v: string; s?: string }) {
  return (
    <div className="card kpi">
      <div className="k">{k}</div>
      <div className="v num">{v}</div>
      {s && <div className="s">{s}</div>}
    </div>
  );
}
