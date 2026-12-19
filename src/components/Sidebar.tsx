import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Globe, Hand, ListChecks, Mail, MessageCircle, PanelLeftClose, PhoneCall, Search, Star } from 'lucide-react';
import { FLAG } from '../lib/data';
import { activeFilterCount, SMART_LISTS } from '../lib/filters';
import { TIER_COLOR, TIER_HINT, TIER_LABEL, TIERS } from '../lib/scoring';
import { emptyFilters, STATUS_COLOR, STATUSES, useStore, type Filters } from '../lib/store';
import { fmt } from '../lib/useLeads';
import type { Stage } from '../lib/setup';
import { StageIcon } from './ProfileBadge';
import MultiSelect from './MultiSelect';

const ICONS: Record<string, typeof Mail> = { call: PhoneCall, email: Mail, web: Globe, wa: MessageCircle, star: Star, hand: Hand, check: ListChecks };

export default function Sidebar({ filtered }: { filtered: Int32Array }) {
  const d = useStore((s) => s.dataset)!;
  const scores = useStore((s) => s.scores)!;
  const scoring = useStore((s) => s.scoring)!;
  const f = useStore((s) => s.filters);
  const team = useStore((s) => s.team);
  const activeList = useStore((s) => s.activeList);
  const setFilters = useStore((s) => s.setFilters);
  const resetFilters = useStore((s) => s.resetFilters);
  const set = useStore((s) => s.set);

  const advancedCount =
    +(f.tiers.length > 0) + +(f.regions.length > 0) + +(f.statuses.length > 0) + +(f.owner !== '') + Object.values(f.has).filter(Boolean).length + +f.hideFlagged;
  const [more, setMore] = useState(false);

  const counts = useMemo(() => {
    const cat = new Array(d.cats.length).fill(0);
    const city = new Array(d.cities.length).fill(0);
    const region = new Array(d.regions.length).fill(0);
    for (let i = 0; i < d.n; i++) {
      cat[d.cat[i]]++;
      if (d.city[i] >= 0) city[d.city[i]]++;
      region[d.region[i]]++;
    }
    return { cat, city, region };
  }, [d]);
  const tierCounts = useMemo(() => {
    const t = [0, 0, 0, 0];
    for (let i = 0; i < d.n; i++) t[scores.tier[i]]++;
    return t;
  }, [d, scores]);

  const catOpts = useMemo(
    () => d.cats.map((c, i) => ({ value: i, label: c.label, count: counts.cat[i], badge: scoring.catPriority[c.slug] === 'focus' ? 'FOCUS' : undefined })),
    [d, counts, scoring],
  );
  const cityOpts = useMemo(
    () => d.cities.map((c, i) => ({ value: i, label: c, count: counts.city[i], badge: scoring.focusCities.includes(c) ? 'FOCUS' : undefined })),
    [d, counts, scoring],
  );
  const regionOpts = useMemo(() => d.regions.map((c, i) => ({ value: i, label: c, count: counts.region[i] })), [d, counts]);

  const toggleIn = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const has = (k: keyof Filters['has'], v: boolean) => setFilters({ has: { ...f.has, [k]: v || undefined } });
  const nActive = activeFilterCount(f);
  const logoCount = d.logo.size;
  const hasMobile = useMemo(() => d.flags.some((x) => (x & FLAG.mobile) !== 0), [d]);

  return (
    <aside className="sidebar" style={{ width: '100%' }}>
      <div className="side-top">
        <h3>Filters</h3>
        <button className="ghost" title="Hide filters" onClick={() => set({ sidebarOpen: false })}>
          <PanelLeftClose size={17} />
        </button>
      </div>

      <div className="result">
        <span>
          <b className="num">{fmt(filtered.length)}</b> <span className="muted">leads</span>
        </span>
        {nActive > 0 ? (
          <button className="link-btn" onClick={resetFilters}>
            Clear all
          </button>
        ) : (
          <span className="tiny">showing everything</span>
        )}
      </div>

      <div className="search">
        <Search size={15} />
        <input placeholder="Search by name, area or phone" value={f.q} onChange={(e) => setFilters({ q: e.target.value })} />
      </div>

      <section>
        <div className="side-h">Quick lists</div>
        <div className="quick">
          {SMART_LISTS.filter((l) => !l.country || l.country === d.meta.country).map((l) => {
            const Icon = ICONS[l.icon] ?? ListChecks;
            const on = activeList === l.id;
            return (
              <button
                key={l.id}
                className={on ? 'on' : ''}
                title={l.why}
                onClick={() => {
                  if (on) return resetFilters();
                  set({ filters: { ...emptyFilters(), ...l.filters, has: { ...l.filters.has } }, activeList: l.id });
                }}
              >
                <span className="qi">
                  <Icon size={15} />
                </span>
                <span>
                  {l.title}
                  <small>{l.sub}</small>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <div className="side-h">
          <span>Category</span>
          <label className="toggle" style={{ fontWeight: 500 }}>
            <input type="checkbox" checked={f.focusOnly} onChange={(e) => setFilters({ focusOnly: e.target.checked })} />
            Focus only
          </label>
        </div>
        <MultiSelect options={catOpts} selected={f.cats} onChange={(cats) => setFilters({ cats })} placeholder="Type to find a category…" />
      </section>

      <section>
        <div className="side-h">City</div>
        <MultiSelect options={cityOpts} selected={f.cities} onChange={(cities) => setFilters({ cities })} placeholder={`Type to find a city…`} />
      </section>

      <section>
        <div className="side-h">Clinket profile</div>
        <div className="chips">
          {SETUP_CHIPS.map((c) => (
            <button key={c.id} className={`chip ${f.setups.includes(c.id) ? 'on' : ''}`} title={c.hint} onClick={() => setFilters({ setups: toggleIn(f.setups, c.id) })}>
              {c.icon && <StageIcon k={c.icon} size={12} />}
              {c.label}
            </button>
          ))}
        </div>
      </section>

      <button className="more-toggle" onClick={() => setMore(!more)}>
        <span>More filters{advancedCount ? ` · ${advancedCount} on` : ''}</span>
        {more ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {more && (
        <>
          <section>
            <div className="side-h">Lead quality</div>
            <div className="quick">
              {TIERS.map((t, i) => (
                <button key={t} className={f.tiers.includes(i) ? 'on' : ''} onClick={() => setFilters({ tiers: toggleIn(f.tiers, i) })}>
                  <span className="qi" style={{ background: TIER_COLOR[t], color: '#fff', fontWeight: 700 }}>
                    {t}
                  </span>
                  <span>
                    {TIER_LABEL[t]} <span className="tiny num">· {fmt(tierCounts[i])}</span>
                    <small>{TIER_HINT[t]}</small>
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section>
            <div className="side-h">Must have</div>
            <div className="chips">
              <Chip on={!!f.has.phone} onClick={() => has('phone', !f.has.phone)} label="Phone" />
              {hasMobile && <Chip on={!!f.has.mobile} onClick={() => has('mobile', !f.has.mobile)} label="Mobile" />}
              <Chip on={!!f.has.email} onClick={() => has('email', !f.has.email)} label="Email" />
              <Chip on={!!f.has.website} onClick={() => setFilters({ has: { ...f.has, website: !f.has.website || undefined, noWebsite: undefined } })} label="Website" />
              <Chip on={!!f.has.noWebsite} onClick={() => setFilters({ has: { ...f.has, noWebsite: !f.has.noWebsite || undefined, website: undefined } })} label="No website" />
              <Chip on={!!f.has.logo} onClick={() => setFilters({ has: { ...f.has, logo: !f.has.logo || undefined, noLogo: undefined } })} label={`Logo · ${fmt(logoCount)}`} />
              <Chip on={!!f.has.noLogo} onClick={() => setFilters({ has: { ...f.has, noLogo: !f.has.noLogo || undefined, logo: undefined } })} label="No logo" />
              <Chip on={!!f.has.social} onClick={() => has('social', !f.has.social)} label="Social media" />
              <Chip on={!!f.has.rated} onClick={() => has('rated', !f.has.rated)} label="4.5★+" />
            </div>
            <label className="toggle" style={{ marginTop: 10 }}>
              <input type="checkbox" checked={f.hideFlagged} onChange={(e) => setFilters({ hideFlagged: e.target.checked, has: { ...f.has, flagged: undefined } })} />
              Hide possible duplicates
            </label>
          </section>

          <section>
            <div className="side-h">Status</div>
            <div className="chips">
              {STATUSES.map((s) => (
                <button key={s.id} className={`chip ${f.statuses.includes(s.id) ? 'on' : ''}`} onClick={() => setFilters({ statuses: toggleIn(f.statuses, s.id) })}>
                  <span className="dot" style={{ background: STATUS_COLOR[s.id] }} />
                  {s.short}
                </button>
              ))}
            </div>
          </section>

          <section>
            <div className="side-h">Assigned to</div>
            <select className="inp" value={f.owner} onChange={(e) => setFilters({ owner: e.target.value })}>
              <option value="">Anyone</option>
              <option value="__me">Me</option>
              <option value="__none">Nobody yet</option>
              {team.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </section>

          <section>
            <div className="side-h">{d.meta.country === 'IN' ? 'State' : 'Region'}</div>
            <MultiSelect options={regionOpts} selected={f.regions} onChange={(regions) => setFilters({ regions })} placeholder="Type to filter…" />
          </section>
        </>
      )}

      {f.near && (
        <div className="note">
          Only leads within {f.near.km} km of <b>{f.near.label}</b>.{' '}
          <button className="link-btn" onClick={() => setFilters({ near: null })}>
            Remove
          </button>
        </div>
      )}
      {f.bbox && (
        <div className="note">
          Only showing leads in the map area you picked.{' '}
          <button className="link-btn" onClick={() => setFilters({ bbox: null })}>
            Remove
          </button>
        </div>
      )}
    </aside>
  );
}

function Chip({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button className={`chip ${on ? 'on' : ''}`} onClick={onClick}>
      {label}
    </button>
  );
}

const SETUP_CHIPS: { id: Filters['setups'][number]; label: string; hint: string; icon?: Stage }[] = [
  { id: 'live', label: 'On Clinket', hint: 'Has a Clinket profile', icon: 'live' },
  { id: 'ready', label: 'Ready to add', hint: 'Not on Clinket yet, with an email or mobile no other business uses', icon: 'none' },
  { id: 'check', label: 'Landline or shared', hint: 'Not on Clinket yet: landline or shared contact details only' },
  { id: 'adding', label: 'Being added', hint: 'Someone is making the profile now', icon: 'adding' },
  { id: 'created', label: 'Unfinished', hint: 'Account made, profile needs work', icon: 'created' },
  { id: 'skip', label: 'Not adding', hint: 'Closed, not a fit or wrong details', icon: 'skip' },
];
