import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronLeft, ChevronRight, Download, Globe, Mail, Phone, X } from 'lucide-react';
import { FLAG } from '../lib/data';
import { activeClaims, ago, CHECK, claimActive, countStages, exportProfilesCsv, profilesBy, READY, setStage, setupInfo, stageOf, startNextProfile } from '../lib/setup';
import { LS, useStore } from '../lib/store';
import { fmt } from '../lib/useLeads';
import { activeFilterCount } from '../lib/filters';
import { weekStart } from './Home';
import ProfileBadge, { StageIcon } from './ProfileBadge';
import BizLogo from './BizLogo';
import PickOne from './PickOne';

type Tab = 'ready' | 'check' | 'adding' | 'created' | 'live' | 'skip' | 'missing';
const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: 'ready', label: 'To add', hint: 'Not on Clinket yet, with an email or mobile number no other business uses' },
  { id: 'check', label: 'Check first', hint: 'Not on Clinket yet: only a landline, or contact details shared with other businesses' },
  { id: 'adding', label: 'Being added', hint: 'Someone started these and hasn’t finished' },
  { id: 'created', label: 'Unfinished', hint: 'Account made, profile still needs work' },
  { id: 'live', label: 'On Clinket', hint: 'Done' },
  { id: 'skip', label: 'Not adding', hint: 'Closed, not a fit or wrong details' },
  { id: 'missing', label: 'No contact info', hint: 'No email and no phone' },
];
const PAGE = 25;
const siteUrl = (w: string) => (/^https?:/i.test(w) ? w : 'https://' + w);
const siteLabel = (w: string) => w.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

export default function Setup({ idx }: { idx: Int32Array }) {
  const d = useStore((s) => s.dataset)!;
  const pipeline = useStore((s) => s.pipeline);
  const filters = useStore((s) => s.filters);
  const me = useStore((s) => s.me);
  const set = useStore((s) => s.set);
  const goal = useStore((s) => s.profileGoal);
  const setGoal = useStore((s) => s.setProfileGoal);
  const [tab, setTab] = useState<Tab>('ready');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [page, setPage] = useState(0);
  // businesses marked on this page stay in view (with their new mark) until you change page
  const [kept, setKept] = useState<Set<number>>(new Set());
  const setFilters = useStore((s) => s.setFilters);
  const listTop = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editGoal, setEditGoal] = useState(false);
  const [howSeen, setHowSeen] = useState(LS.get('profilesHowSeen', false));

  const info = setupInfo(d);
  const c = useMemo(() => countStages(d, idx, pipeline), [d, idx, pipeline]);
  const week = useMemo(() => profilesBy(pipeline, weekStart()), [pipeline]);
  const claims = useMemo(() => activeClaims(d, pipeline), [d, pipeline]);
  const mine = week.by.get(me)?.made ?? 0;
  const myOpen = claims.filter((x) => x.who === me);

  const rows = useMemo(() => {
    const out: number[] = [];
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      const s = stageOf(pipeline[d.id[i]]);
      const r = info.readiness[i];
      const t: Tab = s !== 'none' ? s : r === READY ? 'ready' : r === CHECK ? 'check' : 'missing';
      if (t === tab || kept.has(i)) out.push(i);
    }
    // queues: best score first (idx is sorted); everything else: most recent first
    if (tab === 'adding' || tab === 'created' || tab === 'live' || tab === 'skip') out.sort((a, b) => (pipeline[d.id[b]]?.ku ?? 0) - (pipeline[d.id[a]]?.ku ?? 0));
    return out;
  }, [idx, pipeline, d, info, tab, kept]);

  // a new list (other filters or tab) starts at page 1 (saving a change must not reset it)
  useEffect(() => {
    setPage(0);
    setKept(new Set());
    setSel(new Set());
  }, [d, filters, tab]);

  // city and category pickers: counts follow the other pick
  const pickOpts = useMemo(() => {
    const cat = new Array(d.cats.length).fill(0);
    const city = new Array(d.cities.length).fill(0);
    const cs = filters.cats.length ? new Set(filters.cats) : null;
    const ys = filters.cities.length ? new Set(filters.cities) : null;
    for (let i = 0; i < d.n; i++) {
      if (!cs || cs.has(d.cat[i])) if (d.city[i] >= 0) city[d.city[i]]++;
      if (!ys || ys.has(d.city[i])) cat[d.cat[i]]++;
    }
    return {
      city: d.cities.map((label, value) => ({ value, label, count: city[value] })).filter((o) => o.count > 0).sort((a, b) => b.count - a.count),
      cat: d.cats.map((c, value) => ({ value, label: c.label, count: cat[value] })).filter((o) => o.count > 0).sort((a, b) => b.count - a.count),
    };
  }, [d, filters.cats, filters.cities]);

  const count: Record<Tab, number> = { ready: c.ready, check: c.check, adding: c.adding, created: c.created, live: c.live, skip: c.skip, missing: c.missing };
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const pg = Math.min(page, pages - 1);
  const visible = rows.slice(pg * PAGE, pg * PAGE + PAGE);
  const goPage = (n: number) => {
    setPage(n);
    setKept(new Set());
    setSel(new Set());
    listTop.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const markAdded = (i: number) => {
    setKept((k) => new Set(k).add(i));
    setStage(d.id[i], 'live', { toast: `${d.name[i]} marked as added to Clinket.` });
  };

  const allOn = visible.length > 0 && visible.every((i) => sel.has(i));
  const picked = [...sel];
  const nf = activeFilterCount(filters);
  const pct = Math.min(100, Math.round((week.total / Math.max(1, goal)) * 100));

  const pickTab = (t: Tab) => {
    setTab(t);
  };
  const open = (i: number) => {
    const e = pipeline[d.id[i]];
    if (stageOf(e) === 'none' || (stageOf(e) === 'adding' && !claimActive(e))) setStage(d.id[i], 'adding');
    set({ selected: i });
  };
  const bulk = (k: 'live' | 'skip' | '', label: string) => {
    if (!picked.length) return;
    let kn: string | undefined;
    if (k === 'skip') {
      const why = prompt(`Why aren’t we adding ${picked.length === 1 ? 'this business' : `these ${picked.length} businesses`}?`, 'Not a fit for Clinket');
      if (why == null) return;
      kn = why.trim();
    } else if (k === 'live' && !confirm(`Mark ${fmt(picked.length)} as On Clinket?\n\nOnly do this if their profiles already exist in Clinket.`)) return;
    const ids = picked.map((i) => d.id[i]);
    const st = useStore.getState();
    const before = ids.map((id) => ({ id, k: st.pipeline[id]?.k, c: st.pipeline[id]?.c ?? '', kn: st.pipeline[id]?.kn ?? '' }));
    setKept((kp) => new Set([...kp, ...picked]));
    st.bulkUpdate(ids, { k, kn: kn ?? '' });
    st.notify(`${fmt(ids.length)} marked “${label}”.`, () => {
      for (const b of before) useStore.getState().updateLead(b.id, { k: (b.k === 'profile' ? 'created' : b.k) ?? '', c: b.c, kn: b.kn });
    });
    setSel(new Set());
  };
  const doExport = async (list: number[]) => {
    setBusy('Preparing…');
    try {
      await exportProfilesCsv(d, list, `clinket-profiles-${d.meta.id}-${tab}-${list.length}`, (p) => setBusy(`Preparing… ${Math.round(p * 100)}%`));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="setup">
      <div className="setup-head">
        <div>
          <h2>Clinket profiles</h2>
          <p className="muted">
            Put businesses on Clinket using the details we already have. No calls needed.
            {nf > 0 && <> Lists follow your {nf} filter{nf > 1 ? 's' : ''}.</>}
          </p>
        </div>
        <div className="row-acts">
          {myOpen.length > 0 && (
            <button className="btn" onClick={() => set({ selected: myOpen[0].i })} title="A profile you started and haven't finished">
              Continue {d.name[myOpen[0].i].slice(0, 28)}
            </button>
          )}
          <button className="btn lime big" onClick={() => startNextProfile()} disabled={!c.ready}>
            Start next profile <ArrowRight size={16} />
          </button>
        </div>
      </div>

      {!howSeen && (
        <div className="how card">
          <div className="how-s">
            <b>1</b>
            <span>
              <strong>Start next profile</strong> picks the best business nobody is working on and marks it as yours.
            </span>
          </div>
          <div className="how-s">
            <b>2</b>
            <span>
              <strong>Copy the details</strong> into Clinket’s admin tool and create the profile.
            </span>
          </div>
          <div className="how-s">
            <b>3</b>
            <span>
              Paste the Clinket ID and press <strong>Done, it’s on Clinket</strong>. The business then shows the <StageIcon k="live" size={12} /> mark everywhere in this tool.
            </span>
          </div>
          <button className="ghost" title="Hide" onClick={() => (LS.set('profilesHowSeen', true), setHowSeen(true))}>
            <X size={15} />
          </button>
        </div>
      )}

      <div className="goal-strip">
        <div className="card gs-main">
          <div className="gs-k">
            Team this week
            {!editGoal && (
              <button className="link-btn" onClick={() => setEditGoal(true)}>
                goal {goal}
              </button>
            )}
          </div>
          {editGoal ? (
            <input
              className="inp"
              type="number"
              min={1}
              autoFocus
              defaultValue={goal}
              style={{ width: 100 }}
              onBlur={(e) => (setGoal(Math.max(1, +e.target.value || goal)), setEditGoal(false))}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          ) : (
            <div className="gs-v">
              <b className="num">{fmt(week.total)}</b> <span>/ {fmt(goal)} profiles</span>
            </div>
          )}
          <div className="bigbar">
            <div style={{ width: `${pct}%` }} />
          </div>
          <div className="gs-people">
            {[...week.by.entries()]
              .sort((a, b) => b[1].made - a[1].made)
              .map(([who, r]) => (
                <span key={who}>
                  {who === me ? 'You' : who} <b className="num">{r.made}</b>
                </span>
              ))}
            {!week.by.size && <span className="tiny">Nobody has added one yet this week.</span>}
          </div>
        </div>
        <div className="card gs-tile">
          <div className="gs-k">You this week</div>
          <b className="num">{fmt(mine)}</b>
          <span className="tiny">profiles made</span>
        </div>
        <div className="card gs-tile">
          <div className="gs-k">
            <StageIcon k="live" size={13} /> On Clinket
          </div>
          <b className="num">{fmt(c.live)}</b>
          <span className="tiny">{fmt(c.created)} unfinished</span>
        </div>
        <div className="card gs-tile gs-claims">
          <div className="gs-k">
            <StageIcon k="adding" size={13} /> Being added now
          </div>
          {claims.length ? (
            claims.slice(0, 3).map((x) => (
              <button key={x.i} className="gs-claim" onClick={() => set({ selected: x.i })}>
                <b>{x.who === me ? 'You' : x.who}</b> {d.name[x.i]} <span className="tiny">{ago(x.t)}</span>
              </button>
            ))
          ) : (
            <span className="tiny">Nobody right now.</span>
          )}
          {claims.length > 3 && <span className="tiny">+{claims.length - 3} more</span>}
        </div>
      </div>

      <div className="card setup-card">
        <div className="workbar">
          <b>Work on</b>
          <PickOne label="City" options={pickOpts.city} selected={filters.cities} onChange={(cities) => setFilters({ cities })} placeholder="Any city: type to pick" />
          <PickOne label="Category" options={pickOpts.cat} selected={filters.cats} onChange={(cats) => setFilters({ cats })} placeholder="Any category: type to pick" />
          <div className="chips">
            <button className={`chip ${filters.has.website ? 'on' : ''}`} onClick={() => setFilters({ has: { ...filters.has, website: !filters.has.website || undefined, noWebsite: undefined } })}>
              <Globe size={12} /> Has website
            </button>
            <button className={`chip ${filters.has.logo ? 'on' : ''}`} onClick={() => setFilters({ has: { ...filters.has, logo: !filters.has.logo || undefined, noLogo: undefined } })} title={`${fmt(d.logo.size)} businesses have a logo so far`}>
              Has logo
            </button>
          </div>
        </div>

        <div className="setup-tabs">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} title={t.hint} onClick={() => pickTab(t.id)}>
              {t.id !== 'ready' && t.id !== 'check' && t.id !== 'missing' && <StageIcon k={t.id} size={13} />}
              {t.label} <span className="num">{fmt(count[t.id])}</span>
            </button>
          ))}
        </div>
        <div className="tab-hint">{TABS.find((t) => t.id === tab)!.hint}.</div>

        <div className="setup-tools" ref={listTop}>
          <label className="toggle">
            <input type="checkbox" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(visible))} />
            {sel.size ? `${fmt(sel.size)} selected` : 'Select page'}
          </label>
          {sel.size > 0 && (
            <>
              {tab !== 'live' && (
                <button className="btn sm" onClick={() => bulk('live', 'Added to Clinket')}>
                  <Check size={13} /> Mark as added
                </button>
              )}
              {tab !== 'skip' && (
                <button className="btn sm" onClick={() => bulk('skip', 'Not adding')}>
                  Not adding
                </button>
              )}
              {tab !== 'ready' && tab !== 'check' && tab !== 'missing' && (
                <button className="btn sm" onClick={() => bulk('', 'Not on Clinket')}>
                  Reset to Not on Clinket
                </button>
              )}
              <button className="link-btn" onClick={() => setSel(new Set())}>
                Clear
              </button>
            </>
          )}
          <div className="grow" />
          {rows.length > 0 && (
            <span className="muted num" style={{ fontSize: 12.5 }}>
              {fmt(pg * PAGE + 1)}–{fmt(pg * PAGE + visible.length)} of {fmt(rows.length)}
            </span>
          )}
          <button className="btn sm" disabled={!!busy || !rows.length} onClick={() => doExport(sel.size ? picked : visible)} title="Business, email, phone, name, website, logo and Clinket ID">
            <Download size={13} /> {busy ?? (sel.size ? `Export ${fmt(sel.size)}` : 'Export this page')}
          </button>
        </div>

        <div className="setup-list">
          {visible.map((i) => {
            const e = pipeline[d.id[i]];
            const s = stageOf(e);
            const stale = s === 'adding' && !claimActive(e);
            const busyOther = s === 'adding' && !stale && e?.kb !== me;
            const canMark = s === 'none' || stale || s === 'created' || (s === 'adding' && !busyOther);
            const second = s === 'none' || stale ? 'Start' : s === 'adding' && !busyOther ? 'Continue' : s === 'live' || s === 'skip' ? 'Open' : null;
            const web = d.website[i];
            return (
              <div key={i} className={`su-row ${sel.has(i) ? 'sel' : ''} ${kept.has(i) ? 'done' : ''}`} onClick={() => set({ selected: i })}>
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
                <BizLogo i={i} size={40} />
                <div className="nm">
                  <div className="t">
                    <ProfileBadge id={d.id[i]} mode="icon" /> {d.name[i]}
                  </div>
                  <div className="s">
                    {d.cats[d.cat[i]].label} · {d.area[i] >= 0 ? `${d.areas[d.area[i]]}, ` : ''}
                    {d.cities[d.city[i]] ?? ''}
                  </div>
                  <div className="w">
                    {web ? (
                      <a href={siteUrl(web)} target="_blank" rel="noopener noreferrer" onClick={(ev) => ev.stopPropagation()} title="Open their website in a new tab">
                        <Globe size={12} /> {siteLabel(web).slice(0, 48)}
                      </a>
                    ) : (
                      <span className="tiny">No website</span>
                    )}
                    {d.flags[i] & FLAG.logo ? (
                      <a href={d.logo.get(i)} target="_blank" rel="noopener noreferrer" onClick={(ev) => ev.stopPropagation()} title="Open the logo image (right-click → Save image)">
                        Logo
                      </a>
                    ) : null}
                  </div>
                </div>
                <span className={`ct ${d.email[i] ? (info.uniqueEmail[i] ? 'ok' : 'warn') : 'none'}`} title={d.email[i] ? (info.uniqueEmail[i] ? 'Email no other business uses' : 'Email shared with another business') : 'No email'}>
                  <Mail size={13} /> {d.email[i] || '—'}
                </span>
                <span className={`ct ${d.phone[i] ? (info.uniqueMobile[i] ? 'ok' : 'warn') : 'none'}`} title={d.phone[i] ? (info.uniqueMobile[i] ? 'Mobile number no other business uses' : 'Landline, unknown type or shared') : 'No phone'}>
                  <Phone size={13} /> {d.phone[i] || '—'}
                </span>
                <span className="sk">
                  {s !== 'none' && !stale && <ProfileBadge id={d.id[i]} />}
                  {second && (
                    <button className="btn sm" onClick={(ev) => (ev.stopPropagation(), open(i))} title={second === 'Start' ? 'Mark it as yours and open the step-by-step card' : undefined}>
                      {second}
                    </button>
                  )}
                  {canMark && (
                    <button className="btn sm good" onClick={(ev) => (ev.stopPropagation(), markAdded(i))} title="You’ve made their profile in Clinket’s business app">
                      <Check size={13} /> Mark as added
                    </button>
                  )}
                </span>
              </div>
            );
          })}
          {pages > 1 && (
            <div className="pager">
              <button className="btn sm" disabled={pg === 0} onClick={() => goPage(pg - 1)}>
                <ChevronLeft size={14} /> Previous
              </button>
              <span className="num">
                Page {fmt(pg + 1)} of {fmt(pages)}
              </span>
              <button className="btn sm" disabled={pg >= pages - 1} onClick={() => goPage(pg + 1)}>
                Next 25 <ChevronRight size={14} />
              </button>
            </div>
          )}
          {!rows.length && <div className="empty">{EMPTY[tab]}</div>}
        </div>
      </div>
    </div>
  );
}

const EMPTY: Record<Tab, string> = {
  ready: 'Nothing left to add with these filters.',
  check: 'Nothing to check with these filters.',
  adding: 'Nobody is in the middle of one.',
  created: 'No unfinished profiles.',
  live: 'No businesses on Clinket yet. Press “Start next profile” to add the first one.',
  skip: 'Nothing here.',
  missing: 'Every business here has an email or phone.',
};
