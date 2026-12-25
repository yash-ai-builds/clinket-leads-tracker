import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Eye, Send, ChevronDown, ChevronLeft, ChevronRight, Download, Globe, Mail, Phone, X } from 'lucide-react';
import { FLAG } from '../lib/data';
import {
  activeClaims, ago, CHECK, claimActive, countStages, exportProfilesCsv, MISSING, MOVE_LABEL, moveTo, profilesBy, READINESS, READY, reachingOut, reviewDone, reviewOf, setupInfo, takeForOutreach, takeReview, exportOutreachCsv, stageOf, startNextProfile,
  type MoveTarget,
} from '../lib/setup';
import { exportProviderImport } from '../lib/providerExport';
import { LS, STATUS_LABEL, useStore } from '../lib/store';
import { dateIn } from '../lib/outcomes';
import { fmt } from '../lib/useLeads';
import { activeFilterCount } from '../lib/filters';
import { weekStart } from './Home';
import ProfileBadge, { StageIcon } from './ProfileBadge';
import BizLogo from './BizLogo';
import PickOne from './PickOne';
import FilterTags from './FilterTags';
import Menu from './Menu';

type Tab = 'mine' | 'todo' | 'adding' | 'created' | 'live' | 'skip' | 'missing';
const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: 'mine', label: 'My list', hint: 'Businesses you took. Held for you for 3 days, and teammates see they’re taken. Filters don’t hide anything here' },
  { id: 'todo', label: 'To add', hint: 'Not on Clinket and free to take. Businesses with their own email or mobile come first, then the ones with only a landline or shared contact details' },
  { id: 'adding', label: 'Being added', hint: 'Taken by someone (you included) and not finished yet' },
  { id: 'created', label: 'Unfinished', hint: 'Account made, profile still needs work' },
  { id: 'live', label: 'On Clinket', hint: 'Done' },
  { id: 'skip', label: 'Not adding', hint: 'Closed, not a fit or wrong details' },
  { id: 'missing', label: 'No contact info', hint: 'No email and no phone' },
];
const TARGETS: MoveTarget[] = ['mine', 'todo', 'created', 'live', 'review', 'skip'];
const TARGET_ICON = { mine: 'adding', todo: 'none', created: 'created', live: 'live', review: 'live', skip: 'skip' } as const;
type ReviewView = 'all' | 'review' | 'myreview' | 'out' | 'myout';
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
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [page, setPage] = useState(0);
  // businesses marked on this page stay in view (with their new mark) until you change page
  const [kept, setKept] = useState<Set<number>>(new Set());
  const setFilters = useStore((s) => s.setFilters);
  const listTop = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editGoal, setEditGoal] = useState(false);
  const [howSeen, setHowSeen] = useState(LS.get('profilesHowSeen2', false));

  const info = setupInfo(d);
  const c = useMemo(() => countStages(d, idx, pipeline), [d, idx, pipeline]);
  const week = useMemo(() => profilesBy(pipeline, weekStart()), [pipeline]);
  const claims = useMemo(() => activeClaims(d, pipeline), [d, pipeline]);
  const mine = week.by.get(me)?.made ?? 0;
  const myOpen = claims.filter((x) => x.who === me);
  const [tab, setTab] = useState<Tab>(myOpen.length ? 'mine' : 'todo');
  const [rv, setRv] = useState<ReviewView>('all'); // On Clinket: everything, or only the ones that need a review
  const scores = useStore((s) => s.scores)!;

  const rows = useMemo(() => {
    // My list: everything I hold, whatever the filters say
    if (tab === 'mine') {
      const mineSet = new Set(claims.filter((x) => x.who === me).map((x) => x.i));
      for (const i of kept) mineSet.add(i);
      return [...mineSet].sort((a, b) => scores.score[b] - scores.score[a] || a - b);
    }
    const out: number[] = [];
    const later: number[] = []; // To add: landline or shared contact details go after the rest
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      const e = pipeline[d.id[i]];
      const s = stageOf(e);
      const r = info.readiness[i];
      const t: Tab = s !== 'none' && (s !== 'adding' || claimActive(e)) ? s : r === MISSING ? 'missing' : 'todo';
      if (tab === 'live' && rv !== 'all' && t === 'live' && !kept.has(i)) {
        if (rv === 'out' || rv === 'myout') {
          if (!reachingOut(e) || (rv === 'myout' && e?.o !== me)) continue;
        } else {
          const r = reviewOf(e);
          if (!r || (rv === 'myreview' && r.who !== me)) continue;
        }
      }
      if (t === tab || kept.has(i)) (tab === 'todo' && r !== READY ? later : out).push(i);
    }
    if (tab === 'todo') return out.concat(later);
    // queues: best score first (idx is sorted); everything else: most recent first
    if (tab === 'adding' || tab === 'created' || tab === 'live' || tab === 'skip') out.sort((a, b) => (pipeline[d.id[b]]?.ku ?? 0) - (pipeline[d.id[a]]?.ku ?? 0));
    return out;
  }, [idx, pipeline, d, info, tab, kept, claims, me, scores, rv]);

  // a new list (other filters or tab) starts at page 1 (saving a change must not reset it)
  const lastFilters = useRef(filters);
  useEffect(() => {
    // My list ignores filters, so picking one there means "show me what I can add"
    if (lastFilters.current !== filters && tab === 'mine' && activeFilterCount(filters)) setTab('todo');
    lastFilters.current = filters;
    setPage(0);
    setKept(new Set());
    setSel(new Set());
  }, [d, filters, tab, rv]);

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

  const count: Record<Tab, number> = { mine: myOpen.length, todo: c.ready + c.check, adding: c.adding, created: c.created, live: c.live, skip: c.skip, missing: c.missing };
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const pg = Math.min(page, pages - 1);
  const visible = rows.slice(pg * PAGE, pg * PAGE + PAGE);
  const goPage = (n: number) => {
    setPage(n);
    setKept(new Set());
    setSel(new Set());
    listTop.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  // businesses on this page nobody holds: the ones "Take" would give me
  const free = (list: number[]) =>
    list.filter((i) => {
      const e = pipeline[d.id[i]];
      const s = stageOf(e);
      return s === 'none' || (s === 'adding' && !claimActive(e));
    });
  const move = (list: number[], to: MoveTarget) => {
    const moved = moveTo(d, list, to);
    if (!moved.length) return false;
    setKept((k) => new Set([...k, ...moved])); // stay in view, with their new mark
    return true;
  };
  const moveSelected = (to: MoveTarget) => {
    if (move(picked, to)) setSel(new Set());
  };
  const take = (list: number[]) => {
    if (move(free(list), 'mine')) setTab('mine');
  };
  // the whole team's total, whatever the filters say
  const onClinket = useMemo(() => {
    let live = 0;
    let created = 0;
    for (const e of Object.values(pipeline)) {
      const s = stageOf(e);
      if (s === 'live') live++;
      else if (s === 'created') created++;
    }
    return { live, created };
  }, [pipeline]);

  // On Clinket, needs review: in these filters, and mine across the whole team list
  const reviews = useMemo(() => {
    let all = 0;
    let mineR = 0;
    let out = 0;
    let myOut = 0;
    for (let k = 0; k < idx.length; k++) {
      const e = pipeline[d.id[idx[k]]];
      if (stageOf(e) !== 'live') continue;
      if (reviewOf(e)) all++;
      if (reachingOut(e)) {
        out++;
        if (e?.o === me) myOut++;
      }
    }
    let team = 0;
    for (const e of Object.values(pipeline)) {
      const r = reviewOf(e);
      if (!r) continue;
      team++;
      if (r.who === me) mineR++;
    }
    return { all, mine: mineR, team, out, myOut };
  }, [idx, pipeline, d, me]);
  const allOn = visible.length > 0 && visible.every((i) => sel.has(i));
  const picked = [...sel];
  const nf = activeFilterCount(filters);
  const pct = Math.min(100, Math.round((week.total / Math.max(1, goal)) * 100));

  const pickTab = (t: Tab, view: ReviewView = 'all') => {
    setTab(t);
    setRv(view);
  };
  const doExport = async (list: number[]) => {
    setBusy('Preparing…');
    try {
      await exportProfilesCsv(d, list, `clinket-profiles-${d.meta.id}-${tab}-${list.length}`, (p) => setBusy(`Preparing… ${Math.round(p * 100)}%`));
    } finally {
      setBusy(null);
    }
  };
  // a file for Clinket's provider import: the selection, or the whole of My list
  const forImport = sel.size ? picked : tab === 'mine' || (tab === 'live' && rv === 'myout') ? rows : visible;
  const doOutreachFile = async () => {
    setBusy('Preparing…');
    try {
      await exportOutreachCsv(d, forImport, `clinket-outreach-${d.meta.id}-${forImport.length}`, (p) => setBusy(`Preparing… ${Math.round(p * 100)}%`));
    } finally {
      setBusy(null);
    }
  };
  const doImportFile = async () => {
    setBusy('Preparing…');
    try {
      const r = await exportProviderImport(d, forImport, `clinket-import-${d.meta.id}-${tab}-${forImport.length}`, (p) => setBusy(`Preparing… ${Math.round(p * 100)}%`));
      if (r.left) alert(`${fmt(r.count)} businesses are in the file. ${fmt(r.left)} were left out: they have no email or phone, so Clinket can’t import them.`);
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
          {myOpen.length > 0 && tab !== 'mine' && (
            <button className="btn" onClick={() => pickTab('mine')} title="Businesses you took and haven’t finished">
              My list · {fmt(myOpen.length)}
            </button>
          )}
          {reviews.mine > 0 && !(tab === 'live' && rv === 'myreview') && (
            <button className="btn" onClick={() => pickTab('live', 'myreview')} title="Businesses on Clinket you’re checking after the import">
              <Eye size={14} /> My reviews · {fmt(reviews.mine)}
            </button>
          )}
          {reviews.myOut > 0 && !(tab === 'live' && rv === 'myout') && (
            <button className="btn" onClick={() => pickTab('live', 'myout')} title="Businesses on Clinket you’re messaging on Instagram or Facebook">
              <Send size={14} /> My outreach · {fmt(reviews.myOut)}
            </button>
          )}
          <button className="btn lime big" onClick={() => startNextProfile()} disabled={!c.ready && !c.check && !myOpen.length} title={myOpen.length ? 'Opens the next business in your list' : 'Takes the best business nobody is working on'}>
            {myOpen.length ? 'Next in my list' : 'Start next profile'} <ArrowRight size={16} />
          </button>
        </div>
      </div>

      {!howSeen && (
        <div className="how card">
          <div className="how-s">
            <b>1</b>
            <span>
              Pick a city and a category, then <strong>Take these 25</strong>. They go into <strong>My list</strong> and teammates see they’re taken.
            </span>
          </div>
          <div className="how-s">
            <b>2</b>
            <span>
              Open one, <strong>copy the details</strong> into Clinket’s business app and create the profile.
            </span>
          </div>
          <div className="how-s">
            <b>3</b>
            <span>
              Press <strong>Mark as added</strong>. The business then shows the <StageIcon k="live" size={12} /> mark everywhere in this tool. Changed your mind? <strong>Move to</strong> puts it in any other list.
            </span>
          </div>
          <button className="ghost" title="Hide" onClick={() => (LS.set('profilesHowSeen2', true), setHowSeen(true))}>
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
          <b className="num">{fmt(onClinket.live)}</b>
          <span className="tiny">
            {fmt(onClinket.created)} unfinished
            {reviews.team > 0 && (
              <>
                {' · '}
                <button className="link-btn" onClick={() => pickTab('live', 'review')}>
                  {fmt(reviews.team)} need review
                </button>
              </>
            )}
          </span>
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
          <FilterTags />
        </div>

        <div className="setup-tabs">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} title={t.hint} onClick={() => pickTab(t.id)}>
              {t.id === 'mine' ? <StageIcon k="adding" size={13} /> : t.id !== 'todo' && t.id !== 'missing' && <StageIcon k={t.id} size={13} />}
              {t.label} <span className="num">{fmt(count[t.id])}</span>
            </button>
          ))}
        </div>
        <div className="tab-hint">{TABS.find((t) => t.id === tab)!.hint}.</div>
        {tab === 'live' && (
          <div className="rv-chips">
            {(
              [
                ['all', 'All', count.live],
                ['review', 'Needs review', reviews.all],
                ['myreview', 'My reviews', reviews.mine],
                ['out', 'Reaching out', reviews.out],
                ['myout', 'My outreach', reviews.myOut],
              ] as const
            ).map(([v, label, n]) => (
              <button key={v} className={`${rv === v ? 'on' : ''} ${v === 'out' || v === 'myout' ? 'rv-out' : ''}`} onClick={() => setRv(v)}>
                {v === 'review' || v === 'myreview' ? <Eye size={12} /> : v !== 'all' && <Send size={12} />} {label} <span className="num">{fmt(n)}</span>
              </button>
            ))}
            <span className="tiny">
              {rv === 'review' || rv === 'myreview'
                ? 'Held for review in Clinket’s import. Take one, check it in Clinket, then press Review done.'
                : rv === 'out' || rv === 'myout'
                  ? 'Being messaged on Instagram or Facebook. Press Messaged once you’ve sent the first message.'
                  : 'Select businesses, then Take for outreach to message them yourself.'}
            </span>
          </div>
        )}

        <div className="setup-tools" ref={listTop}>
          <label className="toggle">
            <input type="checkbox" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(visible))} />
            {sel.size ? `${fmt(sel.size)} selected` : 'Select page'}
          </label>
          {sel.size > 0 && (
            <>
              {tab !== 'live' && (
                <button className="btn sm good" onClick={() => moveSelected('live')}>
                  <Check size={13} /> Mark as added
                </button>
              )}
              {tab === 'live' && rv === 'all' && (
                <button className="btn sm" onClick={() => moveSelected('review')} title="Clinket’s import held them for review">
                  <Eye size={13} /> Needs review
                </button>
              )}
              {tab === 'live' && rv !== 'myout' && (
                <button className="btn sm lime" onClick={() => takeForOutreach(d, picked) && setSel(new Set())} title="Puts your name on them with status To contact, so nobody else messages them too">
                  <Send size={13} /> Take for outreach
                </button>
              )}
              {tab === 'live' && (rv === 'review' || rv === 'myreview') && (
                <button className="btn sm good" onClick={() => moveSelected('live')} title="Checked and fixed in Clinket">
                  <Check size={13} /> Review done
                </button>
              )}
              {tab === 'todo' && (
                <button className="btn sm lime" onClick={() => take(picked)}>
                  Take into my list
                </button>
              )}
              {tab === 'mine' && (
                <button className="btn sm" onClick={() => moveSelected('todo')}>
                  Back to To add
                </button>
              )}
              <MoveMenu onMove={moveSelected} />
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
          {tab === 'todo' && !sel.size && free(visible).length > 0 && (
            <button className="btn sm lime" onClick={() => take(visible)} title="Put this page in your list so nobody else adds them. Held for you for 3 days.">
              Take these {fmt(free(visible).length)}
            </button>
          )}
          <button className="btn sm" disabled={!!busy || !rows.length} onClick={() => doExport(sel.size ? picked : visible)} title="Business, email, phone, name, website, logo and Clinket ID">
            <Download size={13} /> {busy ?? (sel.size ? `Export ${fmt(sel.size)}` : 'Export this page')}
          </button>
          {tab === 'live' && (
            <button
              className="btn sm"
              disabled={!!busy || !forImport.length}
              onClick={doOutreachFile}
              title="A CSV for Claude Duet: website, Instagram, Facebook, services, hours and description, to research each business and write a first message"
            >
              <Download size={13} /> {sel.size ? `Outreach list (${fmt(sel.size)})` : rv === 'myout' ? 'My outreach as list for Duet' : 'This page as outreach list'}
            </button>
          )}
          <button
            className="btn sm"
            disabled={!!busy || !forImport.length}
            onClick={doImportFile}
            title="A .json file to upload in Clinket's Provider import: business, contacts, address, category, services, logo and work photos"
          >
            <Download size={13} /> {sel.size ? `Clinket import file (${fmt(sel.size)})` : tab === 'mine' ? 'My list as Clinket import file' : 'This page as Clinket import file'}
          </button>
        </div>

        <div className="setup-list">
          {visible.map((i) => {
            const e = pipeline[d.id[i]];
            const s = stageOf(e);
            const stale = s === 'adding' && !claimActive(e);
            const busyOther = s === 'adding' && !stale && e?.kb !== me;
            const rev = reviewOf(e);
            const list = s === 'none' || stale ? 'todo' : s === 'adding' ? (busyOther ? null : 'mine') : rev ? 'review' : s;
            const web = d.website[i];
            return (
              <div key={i} className={`su-row ${sel.has(i) ? 'sel' : ''} ${kept.has(i) && s === 'live' ? 'done' : ''}`} onClick={() => set({ selected: i })}>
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
                    {info.readiness[i] === CHECK && (
                      <span className="lowc" title={`${READINESS[CHECK].hint}. Make sure it’s theirs before you use it.`}>
                        {READINESS[CHECK].label}
                      </span>
                    )}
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
                    {d.flags[i] & FLAG.photos ? <span className="tiny" style={{ whiteSpace: 'nowrap' }}>Work photos</span> : null}
                    {tab === 'live' && d.flags[i] & FLAG.instagram ? <span className="tiny">Instagram</span> : null}
                    {tab === 'live' && d.flags[i] & FLAG.facebook ? <span className="tiny">Facebook</span> : null}
                  </div>
                </div>
                <span className="cts">
                <span className={`ct ${d.email[i] ? (info.uniqueEmail[i] ? 'ok' : 'warn') : 'none'}`} title={d.email[i] ? (info.uniqueEmail[i] ? 'Email no other business uses' : 'Email shared with another business') : 'No email'}>
                  <Mail size={13} /> {d.email[i] || '—'}
                </span>
                <span className={`ct ${d.phone[i] ? (info.uniqueMobile[i] ? 'ok' : 'warn') : 'none'}`} title={d.phone[i] ? (info.uniqueMobile[i] ? 'Mobile number no other business uses' : 'Landline, unknown type or shared') : 'No phone'}>
                  <Phone size={13} /> {d.phone[i] || '—'}
                </span>
                </span>
                <span className="sk">
                  {/* the tab already says where it is: only show the badge when that isn't obvious */}
                  {list !== tab && list !== 'todo' && list !== 'review' && <ProfileBadge id={d.id[i]} />}
                  {rev && (
                    <span className="rv-badge" title={`Needs review: ${rev.why || 'no reason given'}${rev.who ? `. ${rev.who === me ? 'You are' : rev.who + ' is'} checking it` : '. Nobody has taken it yet'}`}>
                      <Eye size={12} /> {rev.who ? (rev.who === me ? 'You’re reviewing' : `${rev.who} reviewing`) : 'Needs review'}
                      {rev.why && <span className="rv-why">{rev.why}</span>}
                    </span>
                  )}
                  {s === 'live' && reachingOut(e) && (
                    <span className="rv-badge rv-outb" title={`Outreach: ${STATUS_LABEL[e!.s]}, by ${e!.o === me ? 'you' : e!.o}`}>
                      <Send size={12} /> {e!.o === me ? 'You’re reaching out' : `${e!.o} reaching out`}
                      <span className="rv-why">{STATUS_LABEL[e!.s]}</span>
                    </span>
                  )}
                  {s === 'live' && reachingOut(e) && e!.o === me && e!.s === 'queued' && (
                    <button
                      className="btn sm"
                      onClick={(ev) => (ev.stopPropagation(), useStore.getState().updateLead(d.id[i], { s: 'contacted', f: dateIn(3) }, 'Messaged on social media'))}
                      title="You’ve sent the first message. Sets status Contacted and a follow-up in 3 days"
                    >
                      <Check size={13} /> Messaged
                    </button>
                  )}
                  {rev && rev.who !== me && (
                    <button className="btn sm" onClick={(ev) => (ev.stopPropagation(), takeReview(d.id[i]))} title="Put this review under your name so the team knows you’re on it">
                      Take review
                    </button>
                  )}
                  {rev && rev.who === me && (
                    <button className="btn sm good" onClick={(ev) => (ev.stopPropagation(), reviewDone(d.id[i], d.name[i]))} title="Checked and fixed in Clinket: back to plain On Clinket">
                      <Check size={13} /> Review done
                    </button>
                  )}
                  {list === 'todo' && (
                    <button className="btn sm" onClick={(ev) => (ev.stopPropagation(), move([i], 'mine'))} title="Put it in your list so nobody else adds it">
                      Take
                    </button>
                  )}
                  {list === 'mine' && tab === 'mine' && (
                    <button className="btn sm" onClick={(ev) => (ev.stopPropagation(), move([i], 'todo'))} title="Take it out of your list so anyone can add it">
                      Back to To add
                    </button>
                  )}
                  <MoveMenu current={list} onMove={(to) => move([i], to)} />
                  {(list === 'todo' || list === 'mine' || list === 'created') && (
                    <button className="btn sm good" onClick={(ev) => (ev.stopPropagation(), move([i], 'live'))} title="You’ve made their profile in Clinket’s business app">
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
          {!rows.length && <div className="empty">{tab === 'live' && rv !== 'all' ? (rv === 'myreview' ? 'You’re not reviewing any. Take one from Needs review.' : 'Nothing needs a review.') : EMPTY[tab]}</div>}
        </div>
      </div>
    </div>
  );
}

/** Move a business (or a selection) to any other list. */
function MoveMenu({ current, onMove }: { current?: string | null; onMove: (to: MoveTarget) => void }) {
  return (
    <Menu
      title="Move it to another list"
      label={
        <>
          Move to <ChevronDown size={13} />
        </>
      }
    >
      {(close) =>
        TARGETS.filter((t) => t !== current).map((t) => (
          <button key={t} role="menuitem" onClick={() => (close(), onMove(t))}>
            <StageIcon k={TARGET_ICON[t]} size={13} /> {MOVE_LABEL[t]}
          </button>
        ))
      }
    </Menu>
  );
}

const EMPTY: Record<Tab, string> = {
  todo: 'Nothing left to add with these filters. Remove a filter tag above or pick another city.',
  adding: 'Nobody is in the middle of one.',
  created: 'No unfinished profiles.',
  mine: 'Your list is empty. Pick a city and a category, then press “Take these 25” in To add.',
  live: 'No businesses on Clinket yet. Press “Start next profile” to add the first one.',
  skip: 'Nothing here.',
  missing: 'Every business here has an email or phone.',
};
