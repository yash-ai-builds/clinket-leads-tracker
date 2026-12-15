import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Plus, Upload, X } from 'lucide-react';
import { download } from '../lib/export';
import { defaultScoring, TIER_COLOR, TIER_LABEL, TIERS, WEIGHT_GROUPS, WEIGHT_LABEL, type CatPriority, type ScoringConfig } from '../lib/scoring';
import { DEFAULT_TEMPLATE, getTemplate, saveTemplate, useStore, type Pipeline } from '../lib/store';
import { fmt } from '../lib/useLeads';
import MultiSelect from './MultiSelect';
import { CLOUD, supabase, type Member } from '../lib/supabase';

type Tab = 'scoring' | 'team' | 'outreach' | 'data';

export default function SettingsModal() {
  const d = useStore((s) => s.dataset)!;
  const scores = useStore((s) => s.scores)!;
  const scoring = useStore((s) => s.scoring)!;
  const setScoring = useStore((s) => s.setScoring);
  const set = useStore((s) => s.set);
  const [tab, setTab] = useState<Tab>('scoring');
  const close = () => set({ settingsOpen: false });

  return (
    <div className="modal-back" onClick={close}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Settings">
        <div className="modal-h">
          <h2>Settings · {d.meta.label}</h2>
          <button className="btn sm" onClick={close}>
            <X size={14} /> Close
          </button>
        </div>
        <div className="tabs">
          {(
            [
              ['scoring', 'Lead scoring'],
              ['team', 'Team'],
              ['outreach', 'Outreach'],
              ['data', 'Save & share'],
            ] as [Tab, string][]
          ).map(([t, l]) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              {l}
            </button>
          ))}
        </div>
        <div className="modal-b">
          {tab === 'scoring' && <ScoringTab scoring={scoring} setScoring={setScoring} tiers={scores.tier} />}
          {tab === 'team' && <TeamTab />}
          {tab === 'outreach' && <OutreachTab />}
          {tab === 'data' && <DataTab />}
        </div>
      </div>
    </div>
  );
}

function ScoringTab({ scoring, setScoring, tiers }: { scoring: ScoringConfig; setScoring: (s: ScoringConfig) => void; tiers: Uint8Array }) {
  const d = useStore((s) => s.dataset)!;
  const [areas, setAreas] = useState(scoring.focusAreas.join(', '));
  const tierCounts = useMemo(() => {
    const t = [0, 0, 0, 0];
    for (let i = 0; i < tiers.length; i++) t[tiers[i]]++;
    return t;
  }, [tiers]);
  const cityCounts = useMemo(() => {
    const c = new Array(d.cities.length).fill(0);
    for (let i = 0; i < d.n; i++) if (d.city[i] >= 0) c[d.city[i]]++;
    return c;
  }, [d]);
  const up = (p: Partial<ScoringConfig>) => setScoring({ ...scoring, ...p });
  const w = scoring.weights;

  return (
    <>
      <div>
        <p className="muted" style={{ marginTop: 0 }}>
          Every lead gets a score from 0 to 100. Each item below adds points; the sliders set how much each one matters. Changes apply instantly
          everywhere and are saved in this browser.
        </p>
        <div className="legend" style={{ fontSize: 13 }}>
          {TIERS.map((t, i) => (
            <span key={t}>
              <i style={{ background: TIER_COLOR[t] }} />
              {t} · {TIER_LABEL[t]}: <b className="num">{fmt(tierCounts[i])}</b>
            </span>
          ))}
          <button className="link-btn" onClick={() => (setScoring(defaultScoring(d.meta.country)), setAreas(defaultScoring(d.meta.country).focusAreas.join(', ')))}>
            Reset to recommended
          </button>
        </div>
      </div>

      {WEIGHT_GROUPS.map((g) => (
        <section key={g.title}>
          <h3 style={{ margin: '0 0 2px', fontSize: 15 }}>{g.title}</h3>
          <p className="tiny" style={{ margin: '0 0 8px' }}>
            {g.hint}
          </p>
          <div className="wgroup">
            {g.keys.map((k) => (
              <div className="wrow" key={k}>
                <span>{WEIGHT_LABEL[k]}</span>
                <input type="range" min={0} max={30} value={w[k]} onChange={(e) => up({ weights: { ...w, [k]: +e.target.value } })} />
                <span className="num">{w[k]}</span>
              </div>
            ))}
          </div>
        </section>
      ))}

      <section>
        <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Penalties</h3>
        <div className="wgroup">
          <div className="wrow">
            <span>Possible duplicate</span>
            <input type="range" min={0} max={40} value={scoring.penalties.duplicate} onChange={(e) => up({ penalties: { ...scoring.penalties, duplicate: +e.target.value } })} />
            <span className="num">−{scoring.penalties.duplicate}</span>
          </div>
          <div className="wrow">
            <span>Phone shared by several businesses</span>
            <input type="range" min={0} max={40} value={scoring.penalties.sharedPhone} onChange={(e) => up({ penalties: { ...scoring.penalties, sharedPhone: +e.target.value } })} />
            <span className="num">−{scoring.penalties.sharedPhone}</span>
          </div>
        </div>
      </section>

      <section>
        <h3 style={{ margin: '0 0 2px', fontSize: 15 }}>Category priority</h3>
        <p className="tiny" style={{ margin: '0 0 8px' }}>
          Focus = full “focus category” points · Normal = 40% · Low = none.
        </p>
        <div className="cat-pri">
          {d.cats.map((c) => {
            const p: CatPriority = scoring.catPriority[c.slug] ?? 'normal';
            return (
              <div className="r" key={c.slug}>
                <span>{c.label}</span>
                <span className="mini-seg">
                  {(['focus', 'normal', 'low'] as CatPriority[]).map((x) => (
                    <button key={x} className={p === x ? 'on' : ''} onClick={() => up({ catPriority: { ...scoring.catPriority, [c.slug]: x } })}>
                      {x[0].toUpperCase() + x.slice(1)}
                    </button>
                  ))}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="grid2">
        <div>
          <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Focus cities</h3>
          <MultiSelect
            options={d.cities.map((c, i) => ({ value: i, label: c, count: cityCounts[i] }))}
            selected={scoring.focusCities.map((c) => d.cities.indexOf(c)).filter((i) => i >= 0)}
            onChange={(v) => up({ focusCities: v.map((i) => d.cities[i]) })}
            placeholder="Add a city…"
          />
        </div>
        <div>
          <h3 style={{ margin: '0 0 2px', fontSize: 15 }}>Focus localities</h3>
          <p className="tiny" style={{ margin: '0 0 8px' }}>
            Comma-separated neighbourhoods (e.g. a pilot micro-market). Leads there get full location points; the rest of a focus city gets 70%.
          </p>
          <input
            className="inp"
            value={areas}
            onChange={(e) => setAreas(e.target.value)}
            onBlur={() => up({ focusAreas: areas.split(',').map((s) => s.trim()).filter(Boolean) })}
            placeholder="e.g. Bopal, South Bopal, Shela"
          />
        </div>
      </section>

      <section>
        <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Tier cut-offs (minimum score)</h3>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          {(['A', 'B', 'C'] as const).map((t) => (
            <label key={t} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="dot" style={{ width: 10, height: 10, borderRadius: 3, background: TIER_COLOR[t] }} />
              {t} · {TIER_LABEL[t]} ≥
              <input
                className="inp"
                type="number"
                min={0}
                max={100}
                style={{ width: 70 }}
                value={scoring.tiers[t]}
                onChange={(e) => up({ tiers: { ...scoring.tiers, [t]: +e.target.value } })}
              />
            </label>
          ))}
        </div>
      </section>
    </>
  );
}

function TeamTab() {
  return CLOUD ? <CloudTeamTab /> : <LocalTeamTab />;
}

function CloudTeamTab() {
  const member = useStore((s) => s.member);
  const [rows, setRows] = useState<Member[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    void supabase!
      .from('team_members')
      .select('email,name,role')
      .order('name')
      .then(({ data, error }) => {
        if (error) return setMsg(error.message);
        setRows(data as Member[]);
        useStore.setState({ team: (data as Member[]).map((m) => m.name) });
      });
  }, []);
  return (
    <section>
      <p className="muted" style={{ marginTop: 0 }}>
        People who can sign in. The name is what shows as the lead owner.
      </p>
      <table className="team-table">
        <tbody>
          {rows.map((m) => (
            <tr key={m.email}>
              <td>
                <b>{m.name}</b>
              </td>
              <td className="muted">{m.email}</td>
              <td>{m.role === 'admin' ? 'Admin' : 'Member'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {member?.role === 'admin' && (
        <div className="note" style={{ marginTop: 14 }}>
          <b>Add, reset or remove people</b> in Supabase → SQL Editor:
          <pre className="sql">{`select add_teammate('name@email.com', 'Name', 'their-password');
select add_teammate('name@email.com', 'Name', 'new-password');  -- reset
select remove_teammate('name@email.com');`}</pre>
          Share the password with them privately.
        </div>
      )}
      {msg && (
        <div className="note" style={{ marginTop: 12 }}>
          {msg}
        </div>
      )}
    </section>
  );
}

function LocalTeamTab() {
  const team = useStore((s) => s.team);
  const me = useStore((s) => s.me);
  const setTeam = useStore((s) => s.setTeam);
  const setMe = useStore((s) => s.setMe);
  const [name, setName] = useState('');
  const add = () => {
    const n = name.trim();
    if (n && !team.includes(n)) setTeam([...team, n]);
    setName('');
  };
  return (
    <section>
      <p className="muted" style={{ marginTop: 0 }}>
        Add the people who do outreach. You can then assign leads to them, filter by owner, and each person picks their own name in “I am”.
      </p>
      <div className="chips" style={{ marginBottom: 12 }}>
        {team.map((t) => (
          <span key={t} className={`chip ${t === me ? 'on' : ''}`}>
            {t}
            {team.length > 1 && (
              <button
                className="link-btn"
                style={{ color: 'inherit' }}
                title="Remove"
                onClick={() => {
                  const next = team.filter((x) => x !== t);
                  setTeam(next);
                  if (me === t) setMe(next[0]);
                }}
              >
                ×
              </button>
            )}
          </span>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, maxWidth: 420 }}>
        <input className="inp" placeholder="Team member name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button className="btn primary" onClick={add}>
          <Plus size={14} /> Add
        </button>
      </div>
    </section>
  );
}

function OutreachTab() {
  const d = useStore((s) => s.dataset)!;
  const [t, setT] = useState(getTemplate(d.meta.id, d.meta.country));
  return (
    <section>
      <p className="muted" style={{ marginTop: 0 }}>
        The intro message used for copy, WhatsApp and email buttons on each lead. Placeholders: <code>{'{name}'}</code> <code>{'{category}'}</code>{' '}
        <code>{'{city}'}</code> <code>{'{area}'}</code> <code>{'{me}'}</code>.
      </p>
      <textarea className="inp" style={{ minHeight: 140 }} value={t} onChange={(e) => (setT(e.target.value), saveTemplate(d.meta.id, e.target.value))} />
      <button className="link-btn" onClick={() => (setT(DEFAULT_TEMPLATE[d.meta.country]), saveTemplate(d.meta.id, DEFAULT_TEMPLATE[d.meta.country]))}>
        Reset to default
      </button>
      <div className="note" style={{ marginTop: 14 }}>
        Contact businesses one at a time, by name, about their own business. Honour any “no” straight away by marking the lead <b>Not interested</b>.{' '}
        {d.meta.country === 'CA'
          ? 'Commercial emails to Canadian businesses fall under CASL: an address published on the business’s own site counts as implied consent only if the message relates to their business role. Always identify Clinket and include an unsubscribe option.'
          : 'In India, avoid bulk/automated WhatsApp messages and respect DND preferences; get opt-in before adding anyone to broadcast lists.'}
      </div>
    </section>
  );
}

function DataTab() {
  const d = useStore((s) => s.dataset)!;
  const pipeline = useStore((s) => s.pipeline);
  const importPipeline = useStore((s) => s.importPipeline);
  const team = useStore((s) => s.team);
  const setTeam = useStore((s) => s.setTeam);
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const n = Object.keys(pipeline).length;
  return (
    <section>
      <p className="muted" style={{ marginTop: 0 }}>
        {CLOUD ? (
          <>
            Pipeline updates are saved to the team database and show up for everyone live. Export a backup file any time; importing a file merges it in (the newer change
            wins).
          </>
        ) : (
          <>
            Pipeline updates (status, owner, notes, follow-ups) are saved in <b>this browser</b>. To share progress with the team, export a file and have teammates import
            it; when the same lead was changed in both places, the newer change wins.
          </>
        )}
      </p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button
          className="btn primary"
          onClick={() =>
            download(
              `clinket-${d.meta.id}-pipeline-${new Date().toISOString().slice(0, 10)}.json`,
              JSON.stringify({ dataset: d.meta.id, exportedAt: new Date().toISOString(), team, pipeline }, null, 1),
              'application/json',
            )
          }
        >
          <Download size={14} /> Export pipeline ({fmt(n)} leads)
        </button>
        <button className="btn" onClick={() => file.current?.click()}>
          <Upload size={14} /> Import pipeline file
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const j = JSON.parse(await f.text()) as { dataset?: string; team?: string[]; pipeline?: Pipeline };
              if (j.dataset && j.dataset !== d.meta.id) throw new Error(`That file is for “${j.dataset}”. Switch market first.`);
              const changed = importPipeline(j.pipeline ?? {});
              if (j.team) setTeam([...new Set([...team, ...j.team])]);
              setMsg(`Imported: ${fmt(changed)} leads updated.`);
            } catch (err) {
              setMsg(`Import failed: ${(err as Error).message}`);
            }
            e.target.value = '';
          }}
        />
      </div>
      {msg && (
        <div className="note" style={{ marginTop: 12 }}>
          {msg}
        </div>
      )}
    </section>
  );
}
