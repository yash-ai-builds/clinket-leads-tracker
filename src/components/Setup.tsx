import { useMemo, useState } from 'react';
import { Download, ExternalLink, Mail, Phone } from 'lucide-react';
import { ADMIN_URL, countSetup, exportProviderCsv, READY, CHECK, SETUP_COLOR, SETUP_LABEL, setupInfo, setupsBy, type SetupStage } from '../lib/setup';
import { TIER_COLOR, TIERS } from '../lib/scoring';
import { STATUS_COLOR, STATUS_LABEL, useStore } from '../lib/store';
import { fmt } from '../lib/useLeads';
import { activeFilterCount } from '../lib/filters';
import { weekStart } from './Home';

type Tab = 'ready' | 'check' | 'progress' | 'live' | 'skip' | 'missing';
const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: 'ready', label: 'Ready to set up', hint: 'A unique email or mobile number: enough to create the account now' },
  { id: 'check', label: 'Check first', hint: 'Only a landline, or an email/number shared with other businesses' },
  { id: 'progress', label: 'In progress', hint: 'Account created, profile not live yet' },
  { id: 'live', label: 'Live', hint: 'Live on Clinket' },
  { id: 'skip', label: 'Skipped', hint: 'Not a fit, closed or wrong details' },
  { id: 'missing', label: 'No contact info', hint: 'No email and no phone: nothing to sign in with' },
];
const PAGE = 200;

export default function Setup({ idx }: { idx: Int32Array }) {
  const d = useStore((s) => s.dataset)!;
  const scores = useStore((s) => s.scores)!;
  const pipeline = useStore((s) => s.pipeline);
  const filters = useStore((s) => s.filters);
  const me = useStore((s) => s.me);
  const set = useStore((s) => s.set);
  const bulkUpdate = useStore((s) => s.bulkUpdate);
  const [tab, setTab] = useState<Tab>('ready');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [show, setShow] = useState(PAGE);
  const [busy, setBusy] = useState<string | null>(null);

  const info = setupInfo(d);
  const c = useMemo(() => countSetup(d, idx, pipeline), [d, idx, pipeline]);
  const week = useMemo(() => setupsBy(pipeline, weekStart()), [pipeline]);
  const mine = week.get(me);

  const rows = useMemo(() => {
    const out: number[] = [];
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      const st = pipeline[d.id[i]]?.k;
      const r = info.readiness[i];
      const t: Tab = st === 'created' || st === 'profile' ? 'progress' : st === 'live' ? 'live' : st === 'skip' ? 'skip' : r === READY ? 'ready' : r === CHECK ? 'check' : 'missing';
      if (t === tab) out.push(i);
    }
    // queues: best score first (idx is already sorted); done lists: most recent first
    if (tab === 'progress' || tab === 'live' || tab === 'skip') out.sort((a, b) => (pipeline[d.id[b]]?.ku ?? 0) - (pipeline[d.id[a]]?.ku ?? 0));
    return out;
  }, [idx, pipeline, d, info, tab]);

  const count: Record<Tab, number> = { ready: c.ready, check: c.check, progress: c.created + c.profile, live: c.live, skip: c.skip, missing: c.missing };
  const picked = sel.size ? [...sel] : [];
  const visible = rows.slice(0, show);
  const allOn = visible.length > 0 && visible.every((i) => sel.has(i));

  const pickTab = (t: Tab) => {
    setTab(t);
    setSel(new Set());
    setShow(PAGE);
  };
  const move = (k: SetupStage | '', list: number[]) => {
    if (!list.length) return;
    let note: string | undefined;
    if (k === 'skip') {
      const why = prompt(`Why skip ${list.length === 1 ? 'this business' : `these ${list.length} businesses`}? (e.g. closed, not a fit)`);
      if (why == null) return;
      note = why.trim();
    } else if (list.length > 25 && !confirm(`Mark ${fmt(list.length)} businesses as “${k ? SETUP_LABEL[k] : 'not started'}”?`)) return;
    bulkUpdate(list.map((i) => d.id[i]), { k, ...(k === 'skip' ? { kn: note } : {}) });
    setSel(new Set());
  };
  const doExport = async (list: number[]) => {
    setBusy('Preparing…');
    try {
      await exportProviderCsv(d, list, `clinket-provider-import-${d.meta.id}-${list.length}`, (p) => setBusy(`Preparing… ${Math.round(p * 100)}%`));
    } finally {
      setBusy(null);
    }
  };
  const exportList = picked.length ? picked : rows.slice(0, 500);
  const nf = activeFilterCount(filters);

  return (
    <div className="setup">
      <div className="setup-head">
        <div>
          <h2>Clinket setup</h2>
          <p className="muted">
            Create provider accounts in the admin suite from data we already have. No need to contact the business first.
            {nf > 0 && <> Counts follow your {nf} filter{nf > 1 ? 's' : ''}.</>}
          </p>
        </div>
        <a className="btn" href={ADMIN_URL} target="_blank" rel="noreferrer">
          <ExternalLink size={14} /> Open admin suite
        </a>
      </div>

      <div className="kstrip k5">
        <Tile k="Ready to set up" v={c.ready} s="unique email or mobile" on={tab === 'ready'} onClick={() => pickTab('ready')} />
        <Tile k="Accounts created" v={c.created} s="profile not filled yet" color={SETUP_COLOR.created} on={tab === 'progress'} onClick={() => pickTab('progress')} />
        <Tile k="Profiles filled" v={c.profile} s="waiting to go live" color={SETUP_COLOR.profile} on={tab === 'progress'} onClick={() => pickTab('progress')} />
        <Tile k="Live on Clinket" v={c.live} s={`${pct(c.live, c.ready + c.created + c.profile + c.live)} of reachable`} color={SETUP_COLOR.live} on={tab === 'live'} onClick={() => pickTab('live')} />
        <div className="card ktile">
          <span className="k">This week (you)</span>
          <b className="num">{fmt(mine?.created ?? 0)}</b>
          <span className="s">
            created{mine?.live ? ` · ${mine.live} live` : ''}
            {week.size > (mine ? 1 : 0) && ` · team ${fmt([...week.values()].reduce((a, r) => a + r.created, 0))}`}
          </span>
        </div>
      </div>

      <div className="card setup-card">
        <div className="setup-tabs">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} title={t.hint} onClick={() => pickTab(t.id)}>
              {t.label} <span className="num">{fmt(count[t.id])}</span>
            </button>
          ))}
        </div>

        <div className="setup-tools">
          <label className="toggle">
            <input type="checkbox" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(visible))} />
            {sel.size ? `${fmt(sel.size)} selected` : 'Select'}
          </label>
          <div className="grow" />
          {(tab === 'ready' || tab === 'check') && (
            <>
              <button className="btn sm primary" disabled={!sel.size} onClick={() => move('created', picked)}>
                Mark account created
              </button>
              <button className="btn sm" disabled={!sel.size} onClick={() => move('skip', picked)}>
                Skip
              </button>
            </>
          )}
          {tab === 'progress' && (
            <>
              <button className="btn sm" disabled={!sel.size} onClick={() => move('profile', picked)}>
                Profile filled
              </button>
              <button className="btn sm primary" disabled={!sel.size} onClick={() => move('live', picked)}>
                Live on Clinket
              </button>
            </>
          )}
          {tab === 'skip' && (
            <button className="btn sm" disabled={!sel.size} onClick={() => move('', picked)}>
              Move back to the queue
            </button>
          )}
          {tab !== 'missing' && (
            <button
              className="btn sm"
              disabled={!!busy || !rows.length}
              title="CSV with the “Add a provider” fields, for the admin suite's Provider import"
              onClick={() => doExport(exportList)}
            >
              <Download size={13} /> {busy ?? (picked.length ? `Export ${fmt(picked.length)} for Provider import` : `Export top ${fmt(Math.min(500, rows.length))} for Provider import`)}
            </button>
          )}
        </div>

        <div className="setup-list">
          {visible.map((i) => {
            const e = pipeline[d.id[i]];
            const st = e?.k;
            return (
              <div key={i} className={`su-row ${sel.has(i) ? 'sel' : ''}`} onClick={() => set({ selected: i })}>
                <input
                  type="checkbox"
                  checked={sel.has(i)}
                  onClick={(ev) => ev.stopPropagation()}
                  onChange={() => {
                    const n = new Set(sel);
                    if (n.has(i)) n.delete(i);
                    else n.add(i);
                    setSel(n);
                  }}
                />
                <span className="tier-pill" style={{ background: TIER_COLOR[TIERS[scores.tier[i]]] }}>
                  {scores.score[i]}
                </span>
                <div className="nm">
                  <div className="t">{d.name[i]}</div>
                  <div className="s">
                    {d.cats[d.cat[i]].label} · {d.area[i] >= 0 ? `${d.areas[d.area[i]]}, ` : ''}
                    {d.cities[d.city[i]] ?? ''}
                    {e && e.s !== 'new' && (
                      <span className="st">
                        <i style={{ background: STATUS_COLOR[e.s] }} /> {STATUS_LABEL[e.s]}
                      </span>
                    )}
                  </div>
                </div>
                <span className={`ct ${d.email[i] ? (info.uniqueEmail[i] ? 'ok' : 'warn') : 'none'}`} title={d.email[i] ? (info.uniqueEmail[i] ? 'Unique email' : 'Shared with another business') : 'No email'}>
                  <Mail size={13} /> {d.email[i] || '—'}
                </span>
                <span className={`ct ${d.phone[i] ? (info.uniqueMobile[i] ? 'ok' : 'warn') : 'none'}`} title={d.phone[i] ? (info.uniqueMobile[i] ? 'Unique mobile number' : 'Landline, unknown type or shared') : 'No phone'}>
                  <Phone size={13} /> {d.phone[i] || '—'}
                </span>
                <span className="sk">
                  {st ? (
                    <span className="status-pill" title={e?.kn || undefined}>
                      <span className="dot" style={{ background: SETUP_COLOR[st] }} /> {SETUP_LABEL[st]}
                      {e?.c ? <b className="num"> · {e.c}</b> : null}
                    </span>
                  ) : (
                    <button className="btn sm" onClick={(ev) => (ev.stopPropagation(), move('created', [i]))}>
                      Created
                    </button>
                  )}
                  {st && e?.kb && <span className="tiny">{e.kb}</span>}
                </span>
              </div>
            );
          })}
          {rows.length > show && (
            <div className="empty tiny">
              Showing {fmt(show)} of {fmt(rows.length)}.{' '}
              <button className="link-btn" onClick={() => setShow(show + PAGE)}>
                Show more
              </button>
            </div>
          )}
          {!rows.length && <div className="empty">{EMPTY[tab]}</div>}
        </div>
      </div>
      {week.size > 0 && (
        <div className="pulse static">
          <span className="k">Setup this week</span>
          {[...week.entries()]
            .sort((a, b) => b[1].created + b[1].live - (a[1].created + a[1].live))
            .map(([who, r]) => (
              <span key={who}>
                {who} <b className="num">{fmt(r.created)}</b> created{r.profile ? `, ${r.profile} profiles` : ''}
                {r.live ? `, ${r.live} live` : ''}
              </span>
            ))}
        </div>
      )}
    </div>
  );
}

const EMPTY: Record<Tab, string> = {
  ready: 'No leads ready to set up with these filters.',
  check: 'Nothing to check with these filters.',
  progress: 'No accounts in progress yet. Mark a lead as “Account created” once it is in the admin suite.',
  live: 'Nobody is live yet.',
  skip: 'Nothing skipped.',
  missing: 'Every lead here has an email or phone.',
};

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '0%');

function Tile({ k, v, s, color, on, onClick }: { k: string; v: number; s: string; color?: string; on?: boolean; onClick: () => void }) {
  return (
    <button className={`card ktile click ${on ? 'on' : ''}`} onClick={onClick}>
      <span className="k">
        {color && <i className="kdot" style={{ background: color }} />}
        {k}
      </span>
      <b className="num">{fmt(v)}</b>
      <span className="s">{s}</span>
    </button>
  );
}
