import { useMemo } from 'react';
import { Download, Phone, Target, Users } from 'lucide-react';
import { FLAG, GEO_PRECISION } from '../lib/data';
import { TIER_COLOR, TIER_LABEL, TIERS } from '../lib/scoring';
import { STATUS_COLOR, STATUSES, useStore, type Filters } from '../lib/store';
import { fmt, pct } from '../lib/useLeads';
import { useTooltip } from './Tooltip';

// Sequential one-hue ramp (blue 100 → 700) for the heatmap
const SEQ = ['#e6eef8', '#c4d7ef', '#94b8e2', '#5f92cf', '#3a7fc9', '#174f93', '#032858'];

export default function Insights({ idx }: { idx: Int32Array }) {
  const d = useStore((s) => s.dataset)!;
  const scores = useStore((s) => s.scores)!;
  const scoring = useStore((s) => s.scoring)!;
  const pipeline = useStore((s) => s.pipeline);
  const filters = useStore((s) => s.filters);
  const set = useStore((s) => s.set);
  const tt = useTooltip();

  const a = useMemo(() => {
    const nCat = d.cats.length;
    const tier = [0, 0, 0, 0];
    const catTier = Array.from({ length: nCat }, () => [0, 0, 0, 0]);
    const cityTier = new Map<number, number[]>();
    const hist = new Array(20).fill(0);
    let phone = 0, mobile = 0, email = 0, web = 0, social = 0, hours = 0, rated = 0, precise = 0, flagged = 0;
    const status: Record<string, number> = {};
    const cell = new Map<string, { hot: number; untouched: number; total: number }>();
    const focusCat = new Set(d.cats.map((c, i) => (scoring.catPriority[c.slug] === 'focus' ? i : -1)));
    let emailReady = 0, openPage = 0, cleanup = 0;
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k];
      const t = scores.tier[i];
      tier[t]++;
      catTier[d.cat[i]][t]++;
      if (d.city[i] >= 0) {
        let ct = cityTier.get(d.city[i]);
        if (!ct) cityTier.set(d.city[i], (ct = [0, 0, 0, 0]));
        ct[t]++;
      }
      hist[Math.min(19, Math.floor(scores.score[i] / 5))]++;
      const fl = d.flags[i];
      if (d.phone[i]) phone++;
      if (fl & FLAG.mobile) mobile++;
      if (d.email[i]) email++;
      if (d.website[i]) web++;
      if (fl & (FLAG.facebook | FLAG.instagram)) social++;
      if (fl & FLAG.hours) hours++;
      if (!Number.isNaN(d.rating[i])) rated++;
      if (d.geoP[i] <= 2) precise++;
      const isFlagged = (fl & (FLAG.dup | FLAG.sharedPhone)) !== 0;
      if (isFlagged) flagged++;
      const st = pipeline[d.id[i]]?.s ?? 'new';
      status[st] = (status[st] || 0) + 1;
      const isNew = st === 'new';
      if (isNew && !isFlagged && focusCat.has(d.cat[i])) {
        if (d.email[i]) emailReady++;
        if (d.phone[i] && !d.website[i]) openPage++;
      }
      if (isFlagged) cleanup++;
      if (d.city[i] >= 0) {
        const key = `${d.city[i]}|${d.cat[i]}`;
        let c = cell.get(key);
        if (!c) cell.set(key, (c = { hot: 0, untouched: 0, total: 0 }));
        c.total++;
        if (t <= 1) {
          c.hot++;
          if (isNew && d.phone[i]) c.untouched++;
        }
      }
    }
    const cats = catTier.map((t, i) => ({ i, t, total: t[0] + t[1] + t[2] + t[3] })).filter((x) => x.total > 0).sort((x, y) => y.total - x.total);
    const cities = [...cityTier].map(([i, t]) => ({ i, t, total: t[0] + t[1] + t[2] + t[3], hot: t[0] + t[1] })).sort((x, y) => y.hot - x.hot || y.total - x.total);
    // heatmap axes: top cities & categories by Hot+Warm
    const topCities = cities.slice(0, 12).map((c) => c.i);
    const catHot = cats.map((c) => ({ i: c.i, hot: c.t[0] + c.t[1] })).sort((x, y) => y.hot - x.hot);
    const topCats = catHot.slice(0, 12).map((c) => c.i);
    // Best pocket = most untouched Hot/Warm leads with a phone; prefer focus categories.
    type Pocket = { city: number; cat: number; untouched: number; hot: number };
    let bestFocus: Pocket | null = null;
    let bestAny: Pocket | null = null;
    for (const [key, c] of cell) {
      const [ci, ca] = key.split('|').map(Number);
      const p = { city: ci, cat: ca, untouched: c.untouched, hot: c.hot };
      if (!bestAny || p.untouched > bestAny.untouched) bestAny = p;
      if (focusCat.has(ca) && (!bestFocus || p.untouched > bestFocus.untouched)) bestFocus = p;
    }
    const best = bestFocus && bestFocus.untouched > 0 ? bestFocus : bestAny;
    return { tier, cats, cities, hist, phone, mobile, email, web, social, hours, rated, precise, flagged, status, cell, topCities, topCats, best, emailReady, openPage, cleanup };
  }, [d, idx, scores, pipeline, scoring]);

  const today = new Date().toISOString().slice(0, 10);
  const due = useMemo(() => Object.values(pipeline).filter((e) => e.f && e.f <= today && !['onboarded', 'not_interested', 'bad_data'].includes(e.s)).length, [pipeline, today]);

  const n = idx.length;
  const inPipe = n - (a.status.new || 0);
  const drill = (p: Partial<Filters>, view: 'leads' | 'map' = 'leads') => set({ filters: { ...filters, ...p }, view, activeList: null });

  const maxCat = Math.max(1, ...a.cats.map((c) => c.total));
  const maxCity = Math.max(1, ...a.cities.slice(0, 15).map((c) => c.total));
  const maxHist = Math.max(1, ...a.hist);
  let maxCell = 1;
  for (const ci of a.topCities) for (const ca of a.topCats) maxCell = Math.max(maxCell, a.cell.get(`${ci}|${ca}`)?.hot ?? 0);
  const country = d.meta.country;

  return (
    <div className="page">
      <div className="page-h">
        <div>
          <h1>Insights · {d.meta.label}</h1>
          <p>Where the good leads are and how the team is doing. Use the filters on the left to zoom in. Click any bar or cell to open that list.</p>
        </div>
      </div>

      <div className="kpis">
        <Kpi icon={<Users size={14} />} k="Leads matching filters" v={fmt(n)} s={`of ${fmt(d.n)} in ${d.meta.label}`} />
        <Kpi icon={<Target size={14} />} k="Hot + Warm leads" v={fmt(a.tier[0] + a.tier[1])} s={`${pct(a.tier[0] + a.tier[1], n)} of these leads`} />
        <Kpi icon={<Phone size={14} />} k="Have a phone number" v={pct(a.phone, n)} s={country === 'IN' ? `${fmt(a.mobile)} are mobiles` : `${pct(a.email, n)} also have email`} />
        <Kpi icon={<Users size={14} />} k="In the pipeline" v={fmt(inPipe)} s={`${fmt(a.status.onboarded || 0)} signed up${due ? ` · ${due} follow-ups due` : ''}`} />
      </div>

      <div className="card">
        <div className="card-h">
          <div>
            <h3>Where the best leads are: city × category</h3>
            <p>Number of Hot + Warm leads. Darker = more. Click a cell to open that list.</p>
          </div>
          <div className="legend">
            <span>fewer</span>
            {SEQ.map((c) => (
              <i key={c} style={{ background: c }} />
            ))}
            <span>more</span>
          </div>
        </div>
        <div className="card-b heat">
          <table>
            <thead>
              <tr>
                <th />
                {a.topCats.map((ca) => (
                  <th key={ca}>{d.cats[ca].label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {a.topCities.map((ci) => (
                <tr key={ci}>
                  <th>{d.cities[ci]}</th>
                  {a.topCats.map((ca) => {
                    const c = a.cell.get(`${ci}|${ca}`);
                    const v = c?.hot ?? 0;
                    const step = v === 0 ? -1 : Math.min(SEQ.length - 1, Math.floor((Math.sqrt(v) / Math.sqrt(maxCell)) * SEQ.length));
                    return (
                      <td
                        key={ca}
                        style={{ background: step < 0 ? '#f4f6fa' : SEQ[step], color: step >= 4 ? '#fff' : '#101010' }}
                        onMouseMove={(e) =>
                          tt.show(
                            e,
                            <>
                              <b>
                                {d.cats[ca].label} · {d.cities[ci]}
                              </b>
                              {fmt(v)} Hot/Warm of {fmt(c?.total ?? 0)} leads
                              <br />
                              {fmt(c?.untouched ?? 0)} untouched with a phone
                            </>,
                          )
                        }
                        onMouseLeave={tt.hide}
                        onClick={() => drill({ cities: [ci], cats: [ca], tiers: [0, 1] })}
                      >
                        {v || ''}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <div className="card-h">
            <div>
              <h3>Leads by category</h3>
              <p>Split by lead tier. Click a row to filter.</p>
            </div>
            <TierLegend />
          </div>
          <div className="card-b bars">
            {a.cats.map((c) => (
              <StackRow
                key={c.i}
                name={d.cats[c.i].label + (scoring.catPriority[d.cats[c.i].slug] === 'focus' ? ' ★' : '')}
                tiers={c.t}
                total={c.total}
                max={maxCat}
                onClick={() => drill({ cats: [c.i] })}
                tt={tt}
              />
            ))}
          </div>
        </div>
        <div className="card">
          <div className="card-h">
            <div>
              <h3>Top cities by Hot + Warm leads</h3>
              <p>Bar length = all leads; darker segments = better leads.</p>
            </div>
            <TierLegend />
          </div>
          <div className="card-b bars">
            {a.cities.slice(0, 15).map((c) => (
              <StackRow
                key={c.i}
                name={d.cities[c.i] + (scoring.focusCities.includes(d.cities[c.i]) ? ' ★' : '')}
                tiers={c.t}
                total={c.total}
                max={maxCity}
                onClick={() => drill({ cities: [c.i] })}
                tt={tt}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="grid3">
        <div className="card">
          <div className="card-h">
            <div>
              <h3>Score distribution</h3>
              <p>Leads per 5-point score band, coloured by tier.</p>
            </div>
          </div>
          <div className="card-b">
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 150, borderBottom: '1px solid #e3e7ee' }}>
              {a.hist.map((v, b) => {
                const lo = b * 5;
                const t = lo >= scoring.tiers.A ? 'A' : lo >= scoring.tiers.B ? 'B' : lo >= scoring.tiers.C ? 'C' : 'D';
                return (
                  <div
                    key={b}
                    style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', cursor: 'pointer' }}
                    onMouseMove={(e) =>
                      tt.show(
                        e,
                        <>
                          <b>
                            Score {lo}–{lo + 4}
                          </b>
                          {fmt(v)} leads · tier {t}
                        </>,
                      )
                    }
                    onMouseLeave={tt.hide}
                  >
                    <div style={{ width: '100%', height: `${(v / maxHist) * 100}%`, minHeight: v ? 2 : 0, background: TIER_COLOR[t], borderRadius: '4px 4px 0 0' }} />
                  </div>
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }} className="tiny num">
              <span>0</span>
              <span>25</span>
              <span>50</span>
              <span>75</span>
              <span>100</span>
            </div>
          </div>
        </div>
        <div className="card">
          <div className="card-h">
            <div>
              <h3>What we know about these leads</h3>
              <p>Share of leads with each piece of data.</p>
            </div>
          </div>
          <div className="card-b">
            {[
              ['Phone number', a.phone],
              ...(country === 'IN' ? [['Mobile (WhatsApp-able)', a.mobile] as [string, number]] : []),
              ['Email', a.email],
              ['Website', a.web],
              ['Facebook / Instagram', a.social],
              ['Opening hours', a.hours],
              ['Public rating', a.rated],
              ['Street-level location', a.precise],
            ].map(([label, v]) => (
              <div className="cov-row" key={label as string}>
                <span>{label}</span>
                <div className="cov-track">
                  <div className="cov-fill" style={{ width: `${((v as number) / Math.max(1, n)) * 100}%` }} />
                </div>
                <span className="num muted" style={{ textAlign: 'right' }}>
                  {pct(v as number, n)}
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <div className="card-h">
            <div>
              <h3>Pipeline</h3>
              <p>Where the leads in view stand.</p>
            </div>
          </div>
          <div className="card-b">
            {STATUSES.map((s) => (
              <div className="cov-row" key={s.id} style={{ cursor: 'pointer' }} onClick={() => drill({ statuses: [s.id] })}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="dot" style={{ width: 8, height: 8, borderRadius: '50%', background: STATUS_COLOR[s.id] }} />
                  {s.label}
                </span>
                <div className="cov-track">
                  <div className="cov-fill" style={{ width: `${((a.status[s.id] || 0) / Math.max(1, n)) * 100}%`, background: STATUS_COLOR[s.id] }} />
                </div>
                <span className="num muted" style={{ textAlign: 'right' }}>
                  {fmt(a.status[s.id] || 0)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-h">
          <div>
            <h3>About this data</h3>
            <p>Where the records come from and how precisely they are placed on the map.</p>
          </div>
          <button className="btn sm" onClick={() => set({ view: 'leads' })}>
            <Download size={14} /> Export from the Leads view
          </button>
        </div>
        <div className="card-b grid2">
          <dl className="kv">
            {Object.entries(d.meta.stats.bySource).map(([k, v]) => (
              <FragmentRow key={k} k={k} v={`${fmt(v)} records`} />
            ))}
            {d.meta.stats.merged > 0 && <FragmentRow k="Merged duplicates" v={`${fmt(d.meta.stats.merged)} records matched across sources (same phone, website or name in the same city)`} />}
            <FragmentRow k="Unique leads" v={fmt(d.n)} />
            <FragmentRow k="Built" v={new Date(d.meta.generatedAt).toLocaleString()} />
          </dl>
          <dl className="kv">
            {d.meta.geoPrecision.map((v, i) => (v ? <FragmentRow key={i} k={GEO_PRECISION[i]} v={`${fmt(v)} (${pct(v, d.n)})`} /> : null))}
            <FragmentRow k="Geocoding" v="GeoNames postal-code & city data (CC BY 4.0). Approximate points are spread slightly so they don't stack." />
          </dl>
        </div>
      </div>
      {tt.node}
    </div>
  );
}

function FragmentRow({ k, v }: { k: string; v: string }) {
  return (
    <>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </>
  );
}

function Kpi({ icon, k, v, s }: { icon: React.ReactNode; k: string; v: string; s: string }) {
  return (
    <div className="card kpi">
      <div className="k">
        {icon}
        {k}
      </div>
      <div className="v num">{v}</div>
      <div className="s">{s}</div>
    </div>
  );
}

export function TierLegend() {
  return (
    <div className="legend">
      {TIERS.map((t) => (
        <span key={t}>
          <i style={{ background: TIER_COLOR[t] }} />
          {TIER_LABEL[t]}
        </span>
      ))}
    </div>
  );
}

function StackRow({
  name,
  tiers,
  total,
  max,
  onClick,
  tt,
}: {
  name: string;
  tiers: number[];
  total: number;
  max: number;
  onClick: () => void;
  tt: ReturnType<typeof useTooltip>;
}) {
  return (
    <div
      className="bar-row"
      onClick={onClick}
      onMouseMove={(e) =>
        tt.show(
          e,
          <>
            <b>{name}</b>
            {TIERS.map((t, i) => (
              <div key={t}>
                {TIER_LABEL[t]}: {fmt(tiers[i])}
              </div>
            ))}
            <div>Total: {fmt(total)}</div>
          </>,
        )
      }
      onMouseLeave={tt.hide}
    >
      <span className="name">{name}</span>
      <div className="track" style={{ width: `${(total / max) * 100}%` }}>
        {tiers.map((v, i) =>
          v ? <div key={i} className="seg-fill" style={{ flex: v, background: TIER_COLOR[TIERS[i]] }} /> : null,
        )}
      </div>
      <span className="val">{fmt(total)}</span>
    </div>
  );
}
