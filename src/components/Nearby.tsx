import { useEffect, useMemo, useState } from 'react';
import { Download, Home as HomeIcon, Phone, Plus, X } from 'lucide-react';
import { exportLeadsCsv } from '../lib/export';
import { distancesFrom, fmtKm, RADII, type Near } from '../lib/geo';
import { TIER_COLOR, TIERS } from '../lib/scoring';
import { STATUS_COLOR, STATUS_LABEL, useStore } from '../lib/store';
import ProfileBadge from './ProfileBadge';
import { fmt } from '../lib/useLeads';
import NearbyMap, { StyleToggle } from './NearbyMap';
import PlacePicker from './PlacePicker';

const SHOW = 300;

export default function Nearby({ idx }: { idx: Int32Array }) {
  const d = useStore((s) => s.dataset)!;
  const scores = useStore((s) => s.scores)!;
  const pipeline = useStore((s) => s.pipeline);
  const near = useStore((s) => s.filters.near);
  const base = useStore((s) => s.base);
  const me = useStore((s) => s.me);
  const set = useStore((s) => s.set);
  const setBase = useStore((s) => s.setBase);
  const setFilters = useStore((s) => s.setFilters);
  const bulkUpdate = useStore((s) => s.bulkUpdate);
  const [sort, setSort] = useState<'dist' | 'score'>('dist');
  const [hover, setHover] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  // start from "my area" when nothing is picked yet
  useEffect(() => {
    if (!near && base) setFilters({ near: base });
  }, [near, base, setFilters]);

  const pick = (p: { lat: number; lng: number; label: string }) => setFilters({ near: { ...p, km: near?.km ?? base?.km ?? 2 } });

  const rows = useMemo(() => {
    if (!near) return null;
    const dist = distancesFrom(d, idx, near);
    const order = Array.from(idx.keys());
    if (sort === 'dist') order.sort((a, b) => dist[a] - dist[b]);
    let hot = 0, fresh = 0;
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      if (scores.tier[i] <= 1) hot++;
      const e = pipeline[d.id[i]];
      if (!e || e.s === 'new') fresh++;
    }
    return { dist, order, hot, fresh };
  }, [near, idx, d, sort, scores, pipeline]);

  if (!near || !rows) return <PickFirst onPick={pick} />;

  const isBase = base && base.lat === near.lat && base.lng === near.lng && base.km === near.km;
  const addClosest = () => {
    const byDist = Array.from(idx.keys()).sort((a, b) => rows.dist[a] - rows.dist[b]);
    const ids: string[] = [];
    for (const k of byDist) {
      const i = idx[k];
      const e = pipeline[d.id[i]];
      if (!d.phone[i] || (e && (e.s !== 'new' || e.o))) continue;
      ids.push(d.id[i]);
      if (ids.length === 10) break;
    }
    if (!ids.length) return alert('No uncontacted leads with a phone number in this circle.');
    bulkUpdate(ids, { o: me, s: 'queued' });
  };

  return (
    <div className="nearby">
      <div className="nearby-bar">
        <PlacePicker onPick={pick} placeholder={`Near ${near.label}: search another place…`} />
        <div className="seg" role="group" aria-label="Radius">
          {RADII.map((km) => (
            <button key={km} className={near.km === km ? 'on' : ''} onClick={() => setFilters({ near: { ...near, km } })}>
              {km} km
            </button>
          ))}
        </div>
        <StyleToggle />
      </div>

      <div className="nearby-sum">
        <div>
          <b className="num">{fmt(idx.length)}</b> leads within <b>{near.km} km</b> of <b>{near.label}</b>
          <span className="muted">
            {' '}
            · {fmt(rows.hot)} hot or warm · {fmt(rows.fresh)} not contacted yet
          </span>
        </div>
        <div className="row-acts">
          {!isBase && (
            <button className="btn sm" onClick={() => setBase(near)} title="Show this area on Today and open Nearby here next time">
              <HomeIcon size={13} /> Make this my area
            </button>
          )}
          <button className="btn sm" onClick={addClosest}>
            <Plus size={13} /> Add closest 10 to my list
          </button>
          <button
            className="btn sm"
            disabled={busy || !idx.length}
            onClick={async () => {
              setBusy(true);
              await exportLeadsCsv(d, Array.from(rows.order, (k) => idx[k]), scores, pipeline, `clinket-${d.meta.id}-near-${near.label}`);
              setBusy(false);
            }}
          >
            <Download size={13} /> {busy ? 'Exporting…' : 'Export'}
          </button>
          <button className="ghost" title="Clear the location" onClick={() => setFilters({ near: null })}>
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="nearby-body">
        <div className="nearby-list">
          <div className="nl-head">
            <span>Sort:</span>
            <button className={`chip ${sort === 'dist' ? 'on' : ''}`} onClick={() => setSort('dist')}>
              Closest first
            </button>
            <button className={`chip ${sort === 'score' ? 'on' : ''}`} onClick={() => setSort('score')}>
              Best score first
            </button>
          </div>
          {rows.order.slice(0, SHOW).map((k) => {
            const i = idx[k];
            const e = pipeline[d.id[i]];
            return (
              <div key={i} className="nl-row" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => set({ selected: i })}>
                <span className="dist num">{fmtKm(rows.dist[k])}</span>
                <span className="tier-pill" style={{ background: TIER_COLOR[TIERS[scores.tier[i]]] }}>
                  {scores.score[i]}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="t">
                      <ProfileBadge id={d.id[i]} mode="icon" /> {d.name[i]}
                    </div>
                  <div className="s">
                    {d.cats[d.cat[i]].label} · {d.area[i] >= 0 ? d.areas[d.area[i]] : (d.cities[d.city[i]] ?? '')}
                    {e && e.s !== 'new' && (
                      <span className="st">
                        <i style={{ background: STATUS_COLOR[e.s] }} /> {STATUS_LABEL[e.s]}
                        {e.o ? ` · ${e.o}` : ''}
                      </span>
                    )}
                  </div>
                </div>
                {d.phone[i] ? (
                  <a className="btn sm" href={`tel:${d.phone[i].replace(/[^\d+]/g, '')}`} onClick={(ev) => ev.stopPropagation()} title={d.phone[i]}>
                    <Phone size={13} />
                  </a>
                ) : (
                  <span />
                )}
              </div>
            );
          })}
          {idx.length > SHOW && <div className="empty tiny">Showing {SHOW} of {fmt(idx.length)}. Make the circle smaller or add filters.</div>}
          {idx.length === 0 && <div className="empty">No leads in this circle. Try a bigger radius or fewer filters.</div>}
          <div className="tiny" style={{ padding: '10px 16px 16px' }}>
            Distances are straight-line, from each business's postal code or locality, so treat them as approximate. Leads with only a city-level location aren't shown here.
          </div>
        </div>
        <div className="nearby-mapbox">
          <NearbyMap near={near} idx={idx} hover={hover} onPick={(lat, lng) => setFilters({ near: { ...near, lat, lng, label: 'Pinned spot' } })} />
          <div className="map-hint">Click the map or drag the pin to move the circle.</div>
        </div>
      </div>
    </div>
  );
}

function PickFirst({ onPick }: { onPick: (p: Omit<Near, 'km'>) => void }) {
  const d = useStore((s) => s.dataset)!;
  const scoring = useStore((s) => s.scoring)!;
  const quick = [...scoring.focusAreas, ...scoring.focusCities].slice(0, 6);
  return (
    <div className="page narrow">
      <div className="card pick-first">
        <h2>Find leads near a place</h2>
        <p className="muted">Pick a neighbourhood, postal code or business, or use where you are now. You'll get the closest leads on a list and a map.</p>
        <PlacePicker onPick={onPick} autoFocus />
        {quick.length > 0 && (
          <div className="chips">
            <span className="tiny">Focus areas:</span>
            {quick.map((q) => (
              <QuickPlace key={q} name={q} onPick={onPick} d={d} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function QuickPlace({ name, onPick, d }: { name: string; onPick: (p: Omit<Near, 'km'>) => void; d: NonNullable<ReturnType<typeof useStore.getState>['dataset']> }) {
  const go = () => {
    // centroid of leads in that area/city with a precise location
    const ai = d.areas.indexOf(name);
    const ci = d.cities.indexOf(name);
    let la = 0, lo = 0, n = 0;
    for (let i = 0; i < d.n; i++) {
      if (d.geoP[i] > 2 || Number.isNaN(d.lat[i])) continue;
      if ((ai >= 0 && d.area[i] === ai) || (ai < 0 && d.city[i] === ci)) (la += d.lat[i], lo += d.lng[i], n++);
    }
    if (n) onPick({ lat: la / n, lng: lo / n, label: name });
  };
  return (
    <button className="chip" onClick={go}>
      {name}
    </button>
  );
}
