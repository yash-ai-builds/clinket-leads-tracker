import { useMemo, useState } from 'react';
import { ArrowRight, CalendarClock, MapPin, Phone, Plus } from 'lucide-react';
import { FLAG } from '../lib/data';
import { distKm, fmtKm, hasPreciseLocation, type Near } from '../lib/geo';
import { TIER_COLOR, TIERS } from '../lib/scoring';
import { STATUS_COLOR, STATUS_LABEL, useStore, type Status } from '../lib/store';
import ProfileBadge, { StageIcon } from './ProfileBadge';
import { profilesBy, claimActive, startNextProfile } from '../lib/setup';
import { fmt } from '../lib/useLeads';
import NearbyMap from './NearbyMap';
import PlacePicker from './PlacePicker';

const OPEN: Status[] = ['queued', 'contacted', 'interested'];
const ADD_N = 10;
const NEAR_CARD_KM = 3;

export function weekStart() {
  const d = new Date();
  const day = (d.getDay() + 6) % 7; // Monday = 0
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - day);
  return d.getTime();
}

export default function Home() {
  const d = useStore((s) => s.dataset)!;
  const scores = useStore((s) => s.scores)!;
  const scoring = useStore((s) => s.scoring)!;
  const pipeline = useStore((s) => s.pipeline);
  const me = useStore((s) => s.me);
  const goal = useStore((s) => s.weeklyGoal);
  const base = useStore((s) => s.base);
  const set = useStore((s) => s.set);
  const bulkUpdate = useStore((s) => s.bulkUpdate);
  const [editGoal, setEditGoal] = useState(false);
  const today = new Date().toISOString().slice(0, 10);

  const focusCatIdx = useMemo(() => new Set(d.cats.map((c, i) => (scoring.catPriority[c.slug] === 'focus' ? i : -1)).filter((i) => i >= 0)), [d, scoring]);
  const focusCityIdx = useMemo(() => new Set(scoring.focusCities.map((c) => d.cities.indexOf(c)).filter((i) => i >= 0)), [d, scoring]);

  // my open leads: follow-ups due first, then "to contact" by score
  const myList = useMemo(() => {
    const due: number[] = [];
    const queued: number[] = [];
    const waiting: number[] = [];
    for (const [id, e] of Object.entries(pipeline)) {
      if (e.o !== me || !OPEN.includes(e.s)) continue;
      const i = d.indexById.get(id);
      if (i == null) continue;
      if (e.f && e.f <= today) due.push(i);
      else if (e.s === 'queued') queued.push(i);
      else waiting.push(i);
    }
    due.sort((a, b) => (pipeline[d.id[a]].f! < pipeline[d.id[b]].f! ? -1 : 1));
    queued.sort((a, b) => scores.score[b] - scores.score[a]);
    return { due, queued, waiting, all: [...due, ...queued] };
  }, [pipeline, me, d, scores, today]);

  // untouched, reachable, hot/warm leads
  const fresh = (i: number) => {
    if (scores.tier[i] > 1 || !d.phone[i] || d.flags[i] & (FLAG.dup | FLAG.sharedPhone)) return false;
    const e = pipeline[d.id[i]];
    return !e || (e.s === 'new' && !e.o);
  };

  const best = useMemo(() => {
    const c: number[] = [];
    const useCity = focusCityIdx.size > 0;
    for (let i = 0; i < d.n; i++) if (fresh(i) && focusCatIdx.has(d.cat[i]) && (!useCity || focusCityIdx.has(d.city[i]))) c.push(i);
    return c.sort((a, b) => scores.score[b] - scores.score[a]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, scores, pipeline, focusCatIdx, focusCityIdx]);

  const nearBase = useMemo(() => {
    if (!base) return null;
    const all: number[] = [];
    const dist = new Map<number, number>();
    for (let i = 0; i < d.n; i++) {
      if (!hasPreciseLocation(d, i) || Math.abs(d.lat[i] - base.lat) > 0.3) continue;
      const km = distKm(base.lat, base.lng, d.lat[i], d.lng[i]);
      if (km > NEAR_CARD_KM) continue;
      all.push(i);
      dist.set(i, km);
    }
    const freshClosest = all.filter(fresh).sort((a, b) => dist.get(a)! - dist.get(b)!);
    return { all, dist, freshClosest };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, base, scores, pipeline]);

  const week = useMemo(() => {
    const ws = weekStart();
    const contacted = new Set<string>(), interested = new Set<string>(), signed = new Set<string>();
    for (const [id, e] of Object.entries(pipeline))
      for (const h of e.h ?? []) {
        if (h.t < ws || h.by !== me || !h.s) continue;
        if (h.s !== 'queued' && h.s !== 'new') contacted.add(id);
        if (h.s === 'interested') interested.add(id);
        if (h.s === 'onboarded') signed.add(id);
      }
    return { contacted: contacted.size, interested: interested.size, signed: signed.size };
  }, [pipeline, me]);

  const add = (list: number[]) => bulkUpdate(list.slice(0, ADD_N).map((i) => d.id[i]), { o: me, s: 'queued' });
  const pct = Math.min(100, Math.round((week.contacted / Math.max(1, goal)) * 100));
  const showing = myList.all.length ? myList.all.slice(0, 12) : best.slice(0, 6);
  const suggesting = myList.all.length === 0;
  const baseNear: Near | null = base ? { ...base, km: NEAR_CARD_KM } : null;

  return (
    <div className="page">
      <div className="kstrip k5">
        <ProfilesTile />
        <div className="card ktile">
          <span className="k">My list</span>
          <b className="num">{myList.all.length}</b>
          <span className={myList.due.length ? 'due' : 's'}>{myList.due.length ? `${myList.due.length} follow-up${myList.due.length > 1 ? 's' : ''} due` : 'nothing due'}</span>
        </div>
        <div className="card ktile">
          <span className="k">
            Contacted this week
            {editGoal ? null : (
              <button className="link-btn" onClick={() => setEditGoal(true)} style={{ marginLeft: 6 }}>
                goal {goal}
              </button>
            )}
          </span>
          {editGoal ? (
            <input
              className="inp"
              type="number"
              min={1}
              autoFocus
              defaultValue={goal}
              style={{ width: 90, padding: '3px 8px' }}
              onBlur={(e) => (set({ weeklyGoal: Math.max(1, +e.target.value || goal) }), setEditGoal(false))}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          ) : (
            <b className="num">
              {week.contacted}
              <small> / {goal}</small>
            </b>
          )}
          <div className="bigbar">
            <div style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="card ktile">
          <span className="k">Interested this week</span>
          <b className="num">{week.interested}</b>
          <span className="s">{myList.waiting.length} waiting on a reply</span>
        </div>
        <div className="card ktile">
          <span className="k">Signed up this week</span>
          <b className="num" style={{ color: 'var(--good-text)' }}>
            {week.signed}
          </b>
          <span className="s">✓ onboarded to Clinket</span>
        </div>
      </div>

      <div className="home-grid">
        <div className="card">
          <div className="card-h">
            <div>
              <h3>{suggesting ? 'Best leads to start with' : 'My list'}</h3>
              <p>
                {suggesting
                  ? 'Your list is empty. Top untouched leads in focus categories.'
                  : `${myList.due.length ? `${myList.due.length} due · ` : ''}${myList.queued.length} to contact`}
              </p>
            </div>
            <div className="row-acts">
              <button className={`btn sm ${suggesting ? 'primary' : ''}`} onClick={() => add(best)} disabled={!best.length}>
                <Plus size={13} /> Add {ADD_N} best
              </button>
              {nearBase && (
                <button className="btn sm" onClick={() => add(nearBase.freshClosest)} disabled={!nearBase.freshClosest.length} title={`Closest uncontacted hot/warm leads to ${base!.label}`}>
                  <MapPin size={13} /> Add {ADD_N} nearest
                </button>
              )}
            </div>
          </div>
          <div className="queue">
            {showing.map((i) => {
              const e = pipeline[d.id[i]];
              const dueNow = e?.f && e.f <= today;
              const km = base && hasPreciseLocation(d, i) ? distKm(base.lat, base.lng, d.lat[i], d.lng[i]) : NaN;
              return (
                <div className="qrow" key={i} onClick={() => set({ selected: i })}>
                  <span className="tier-pill" style={{ background: TIER_COLOR[TIERS[scores.tier[i]]] }} title="Lead score (0–100)">
                    {scores.score[i]}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="t">
                      <ProfileBadge id={d.id[i]} mode="icon" /> {d.name[i]}
                    </div>
                    <div className="s">
                      {d.cats[d.cat[i]].label} · {d.area[i] >= 0 ? d.areas[d.area[i]] + ', ' : ''}
                      {d.cities[d.city[i]] ?? ''}
                      {dueNow && (
                        <span className="due">
                          {' '}
                          · <CalendarClock size={11} style={{ verticalAlign: -1 }} /> due ({STATUS_LABEL[e!.s].toLowerCase()})
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="dist num">{Number.isNaN(km) ? '' : fmtKm(km)}</span>
                  <div className="acts">
                    {d.phone[i] && (
                      <a className="btn sm" href={`tel:${d.phone[i].replace(/[^\d+]/g, '')}`} onClick={(ev) => (ev.stopPropagation(), set({ selected: i }))}>
                        <Phone size={13} /> {d.phone[i]}
                      </a>
                    )}
                    <ArrowRight size={15} className="go-ic" />
                  </div>
                </div>
              );
            })}
            {showing.length === 0 && <div className="empty-q">No leads match your focus. Try Nearby or the map, or change focus in Settings.</div>}
            {myList.all.length > 12 && (
              <div className="empty-q">
                <button className="link-btn" onClick={() => set({ view: 'pipeline' })}>
                  All {myList.all.length} in the pipeline →
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="card near-card">
          {base && nearBase && baseNear ? (
            <>
              <div className="card-h">
                <div>
                  <h3>
                    <MapPin size={15} /> Near {base.label}
                  </h3>
                  <p>
                    {fmt(nearBase.all.length)} leads within {NEAR_CARD_KM} km · {fmt(nearBase.freshClosest.length)} hot/warm not contacted
                  </p>
                </div>
                <button className="btn sm" onClick={() => set({ view: 'nearby', filters: { ...useStore.getState().filters, near: baseNear } })}>
                  Open <ArrowRight size={13} />
                </button>
              </div>
              <div className="near-mini">
                <NearbyMap near={baseNear} idx={nearBase.all} interactive={false} />
              </div>
              <div className="queue">
                {nearBase.freshClosest.slice(0, 5).map((i) => (
                  <div className="qrow compact" key={i} onClick={() => set({ selected: i })}>
                    <span className="dist num">{fmtKm(nearBase.dist.get(i)!)}</span>
                    <div style={{ minWidth: 0 }}>
                      <div className="t">
                      <ProfileBadge id={d.id[i]} mode="icon" /> {d.name[i]}
                    </div>
                      <div className="s">{d.cats[d.cat[i]].label}</div>
                    </div>
                    <span className="tier-pill" style={{ background: TIER_COLOR[TIERS[scores.tier[i]]] }}>
                      {scores.score[i]}
                    </span>
                  </div>
                ))}
              </div>
              <div className="near-foot">
                <ChangeArea />
              </div>
            </>
          ) : (
            <div className="card-b set-area">
              <h3>
                <MapPin size={15} /> Leads near you
              </h3>
              <p className="muted">Set the area you work in to see the closest leads here, with distances.</p>
              <SetArea />
            </div>
          )}
        </div>
      </div>

      <TeamPulse />
    </div>
  );
}

function SetArea() {
  const setBase = useStore((s) => s.setBase);
  return <PlacePicker onPick={(p) => setBase({ ...p, km: NEAR_CARD_KM })} />;
}

function ChangeArea() {
  const [open, setOpen] = useState(false);
  const setBase = useStore((s) => s.setBase);
  return open ? (
    <PlacePicker onPick={(p) => (setBase({ ...p, km: NEAR_CARD_KM }), setOpen(false))} autoFocus />
  ) : (
    <button className="link-btn" onClick={() => setOpen(true)}>
      Change my area
    </button>
  );
}

/** One quiet line of team numbers; the detail lives in Pipeline. */
function TeamPulse() {
  const pipeline = useStore((s) => s.pipeline);
  const set = useStore((s) => s.set);
  const today = new Date().toISOString().slice(0, 10);
  const c = useMemo(() => {
    const by: Partial<Record<Status, number>> = {};
    let due = 0;
    for (const e of Object.values(pipeline)) {
      by[e.s] = (by[e.s] ?? 0) + 1;
      if (e.f && e.f <= today && OPEN.includes(e.s)) due++;
    }
    return { by, due };
  }, [pipeline, today]);
  const items: Status[] = ['queued', 'contacted', 'interested', 'onboarded'];
  return (
    <button className="pulse" onClick={() => set({ view: 'pipeline' })}>
      <span className="k">Whole team</span>
      {items.map((s) => (
        <span key={s}>
          <i style={{ background: STATUS_COLOR[s] }} /> {STATUS_LABEL[s]} <b className="num">{fmt(c.by[s] ?? 0)}</b>
        </span>
      ))}
      <span className={c.due ? 'due' : ''}>
        <CalendarClock size={13} /> Follow-ups due <b className="num">{c.due}</b>
      </span>
      <ArrowRight size={14} style={{ marginLeft: 'auto' }} />
    </button>
  );
}

/** Clinket profiles this week: the team's goal, mine, and the button that starts the next one. */
function ProfilesTile() {
  const pipeline = useStore((s) => s.pipeline);
  const goal = useStore((s) => s.profileGoal);
  const me = useStore((s) => s.me);
  const set = useStore((s) => s.set);
  const week = useMemo(() => profilesBy(pipeline, weekStart()), [pipeline]);
  const mine = week.by.get(me)?.made ?? 0;
  const myList = useMemo(() => Object.values(pipeline).filter((e) => claimActive(e) && e.kb === me).length, [pipeline, me]);
  const pctDone = Math.min(100, Math.round((week.total / Math.max(1, goal)) * 100));
  return (
    <div className="card ktile prof-tile">
      <span className="k">
        <StageIcon k="live" size={13} /> &nbsp;Clinket profiles this week
      </span>
      <b className="num">
        {week.total}
        <small> / {goal} team · {mine} you</small>
      </b>
      <div className="bigbar">
        <div style={{ width: `${pctDone}%` }} />
      </div>
      <div className="prof-acts">
        <button className="btn sm lime" onClick={() => startNextProfile()}>
          {myList ? `Next in my list (${myList} left)` : 'Start next profile'} <ArrowRight size={13} />
        </button>
        <button className="link-btn" onClick={() => set({ view: 'setup' })}>
          All profiles
        </button>
      </div>
    </div>
  );
}
