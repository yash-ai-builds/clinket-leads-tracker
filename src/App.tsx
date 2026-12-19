import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { ChartColumn, CircleQuestionMark, Cloud, CloudOff, House, List, LocateFixed, LogOut, Map as MapIcon, Settings, SquareKanban } from 'lucide-react';
import logo from './assets/brand/clinket-logo.svg';
import { CLOUD, supabase } from './lib/supabase';
import { startSync, unsentCount } from './lib/sync';
import Nearby from './components/Nearby';
import Setup from './components/Setup';
import { loadDataset, loadManifest } from './lib/data';
import { loadDatasetState, useStore, type View } from './lib/store';
import { useFiltered, useScoresSync } from './lib/useLeads';
import Sidebar from './components/Sidebar';
import Home from './components/Home';
import Insights from './components/Insights';
import MapView from './components/MapView';
import LeadsTable from './components/LeadsTable';
import PipelineView from './components/PipelineView';
import LeadDrawer from './components/LeadDrawer';
import SettingsModal from './components/SettingsModal';
import Guide from './components/Guide';
import Toast from './components/Toast';
import ClinketMark from './components/ClinketMark';
import { claimActive } from './lib/setup';

const MarkIcon = ({ size }: { size?: number }) => <ClinketMark size={size} color="currentColor" />;

const VIEWS: { id: View; label: string; icon: ComponentType<{ size?: number }>; title: string }[] = [
  { id: 'setup', label: 'Profiles', icon: MarkIcon, title: 'Put businesses on Clinket, and see who has a profile' },
  { id: 'home', label: 'Today', icon: House, title: 'What to do today' },
  { id: 'nearby', label: 'Nearby', icon: LocateFixed, title: 'Closest leads to a place, with distances' },
  { id: 'map', label: 'Map', icon: MapIcon, title: 'All leads on a map' },
  { id: 'leads', label: 'All leads', icon: List, title: 'Search and export the full list' },
  { id: 'pipeline', label: 'Pipeline', icon: SquareKanban, title: 'Track who you contacted' },
  { id: 'insights', label: 'Insights', icon: ChartColumn, title: 'Charts for planning' },
];

export default function App() {
  const { manifest, datasetId, dataset, loading, error, view, team, me, settingsOpen, scores, guideOpen, pipeline, sidebarOpen } = useStore();
  const set = useStore((s) => s.set);
  const setMe = useStore((s) => s.setMe);

  useEffect(() => {
    loadManifest()
      .then((m) => set({ manifest: m }))
      .catch((e) => set({ error: String(e.message || e) }));
  }, [set]);

  useEffect(() => {
    const meta = manifest.find((m) => m.id === datasetId) ?? manifest[0];
    if (!meta) return;
    let cancelled = false;
    set({ loading: 0, dataset: null, scores: null, selected: null });
    loadDataset(meta.id, (p) => !cancelled && set({ loading: p }))
      .then((d) => {
        if (cancelled) return;
        const st = loadDatasetState(meta.id, meta.country);
        useStore.getState().resetFilters();
        set({ dataset: d, loading: null, ...st });
        if (CLOUD) void startSync(meta.id);
      })
      .catch((e) => set({ error: String(e.message || e), loading: null }));
    return () => {
      cancelled = true;
    };
  }, [manifest, datasetId, set]);

  useScoresSync();
  const filtered = useFiltered();
  useEffect(() => set({ filtered }), [filtered, set]);
  const myClaims = useMemo(() => Object.values(pipeline).filter((e) => claimActive(e) && e.kb === me).length, [pipeline, me]);

  const today = new Date().toISOString().slice(0, 10);
  const myDue = useMemo(
    () => Object.values(pipeline).filter((e) => e.o === me && e.f && e.f <= today && !['onboarded', 'not_interested', 'bad_data'].includes(e.s)).length,
    [pipeline, me, today],
  );

  const ready = dataset && scores && filtered;
  const showSidebar = view !== 'home';

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <img src={logo} alt="Clinket" />
          <span className="brand-tag">Lead Control Center</span>
        </div>
        <div className="divider-v" />
        <div className="market" role="tablist" aria-label="Market">
          {manifest.map((m) => (
            <button key={m.id} className={m.id === datasetId ? 'on' : ''} onClick={() => set({ datasetId: m.id })} title={`${m.records.toLocaleString()} leads`}>
              {m.country === 'CA' ? 'Ontario' : 'India'}
            </button>
          ))}
        </div>
        <nav className="nav" aria-label="Sections">
          {VIEWS.map((v) => (
            <button key={v.id} className={v.id === view ? 'on' : ''} onClick={() => set({ view: v.id })} title={v.title}>
              <v.icon size={16} /> {v.label}
              {v.id === 'pipeline' && myDue > 0 && <span className="badge">{myDue}</span>}
              {v.id === 'setup' && myClaims > 0 && <span className="badge amber" title="Profiles you started and haven't finished">{myClaims}</span>}
            </button>
          ))}
        </nav>
        <div className="spacer" />
        {CLOUD && <SyncBadge />}
        <button className="icon-btn" title="How it works" onClick={() => set({ guideOpen: true })}>
          <CircleQuestionMark size={16} />
        </button>
        {CLOUD ? (
          <div className="who" title={useStore.getState().member?.email}>
            <span className="avatar">{me.slice(0, 2).toUpperCase()}</span>
            <span className="who-name">{me}</span>
            <button className="ghost" title="Sign out" onClick={signOut}>
              <LogOut size={15} />
            </button>
          </div>
        ) : (
          <label className="who" title="Who is using this computer">
            <span className="avatar">{me.slice(0, 2).toUpperCase()}</span>
            <select value={me} onChange={(e) => setMe(e.target.value)}>
              {team.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        )}
        <button className="icon-btn" title="Settings: scoring, team, outreach message" onClick={() => set({ settingsOpen: true })}>
          <Settings size={16} />
        </button>
      </header>

      {error ? (
        <div className="loading">
          <div>
            <h3>Something went wrong</h3>
            <p>{error}</p>
          </div>
        </div>
      ) : !ready ? (
        <div className="loading">
          <div>
            <p>Loading {manifest.find((m) => m.id === datasetId)?.label ?? 'leads'}…</p>
            <div className="progress">
              <div style={{ width: `${Math.round((loading ?? 1) * 100)}%` }} />
            </div>
          </div>
        </div>
      ) : (
        <div className="body">
          {showSidebar && (sidebarOpen ? <ResizableSidebar filtered={filtered} /> : <CollapsedSidebar />)}
          <main className="main">
            {view === 'home' && <Home />}
            {view === 'nearby' && <Nearby idx={filtered} />}
            {view === 'map' && <MapView idx={filtered} />}
            {view === 'leads' && <LeadsTable idx={filtered} />}
            {view === 'pipeline' && <PipelineView idx={filtered} />}
            {view === 'setup' && <Setup idx={filtered} />}
            {view === 'insights' && <Insights idx={filtered} />}
          </main>
        </div>
      )}
      {ready && <LeadDrawer />}
      {settingsOpen && dataset && <SettingsModal />}
      {guideOpen && <Guide />}
      <Toast />
    </div>
  );
}

function ResizableSidebar({ filtered }: { filtered: Int32Array }) {
  const w = useStore((s) => s.sidebarW);
  const set = useStore((s) => s.set);
  const [width, setWidth] = useState(w);
  const [drag, setDrag] = useState(false);
  const start = useRef<{ x: number; w: number } | null>(null);
  const widthRef = useRef(width);
  widthRef.current = width;

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      if (!start.current) return;
      setWidth(Math.max(240, Math.min(520, start.current.w + e.clientX - start.current.x)));
    };
    const up = () => {
      setDrag(false);
      set({ sidebarW: widthRef.current });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [drag, set]);

  return (
    <>
      <div style={{ width, flex: 'none', display: 'flex', minHeight: 0 }}>
        <Sidebar filtered={filtered} />
      </div>
      <div
        className={`resizer ${drag ? 'drag' : ''}`}
        title="Drag to resize · double-click to reset"
        onPointerDown={(e) => {
          start.current = { x: e.clientX, w: width };
          setDrag(true);
        }}
        onDoubleClick={() => (setWidth(280), set({ sidebarW: 280 }))}
      />
    </>
  );
}

/** Sign out. Unsent changes stay in this browser (and are sent next time); otherwise the local copy of progress is cleared. */
function signOut() {
  const n = unsentCount();
  if (n && !confirm(`${n} change${n > 1 ? 's haven’t' : ' hasn’t'} reached the cloud yet. ${n > 1 ? 'They stay' : 'It stays'} in this browser and ${n > 1 ? 'are' : 'is'} sent the next time you sign in here.\n\nSign out anyway?`)) return;
  if (!n) for (const k of Object.keys(localStorage)) if (k.startsWith('lcc:cpipeline:')) localStorage.removeItem(k);
  useStore.getState().set({ view: 'setup' }); // whoever signs in next starts on Profiles
  void supabase!.auth.signOut();
}

function SyncBadge() {
  const sync = useStore((s) => s.sync);
  const notify = useStore((s) => s.notify);
  const bad = sync.state === 'error';
  const label =
    sync.state === 'live'
      ? 'Saved'
      : sync.state === 'saving'
        ? `Saving${sync.pending > 1 ? ` ${sync.pending}` : ''}…`
        : sync.state === 'loading'
          ? 'Connecting…'
          : bad
            ? sync.pending
              ? `${sync.pending} not saved yet`
              : 'Needs attention'
            : 'Offline';
  return (
    <button
      className={`sync ${bad ? 'bad' : sync.state === 'live' ? 'ok' : ''}`}
      title={bad ? sync.error : 'Every change is saved to the team database and shows up for everyone live'}
      onClick={() => notify(bad ? (sync.error ?? 'Not saved yet. Retrying automatically.') : sync.state === 'live' ? 'All changes are saved to the team database.' : 'Saving…')}
    >
      {bad ? <CloudOff size={14} /> : <Cloud size={14} />} {label}
    </button>
  );
}

function CollapsedSidebar() {
  const set = useStore((s) => s.set);
  return (
    <div className="side-collapsed">
      <button onClick={() => set({ sidebarOpen: true })} title="Show filters">
        Filters
      </button>
    </div>
  );
}
