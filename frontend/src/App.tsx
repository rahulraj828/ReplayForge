import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Bug,
  Globe,
  History,
  LayoutDashboard,
  ListChecks,
  Radio,
  Server,
  Workflow,
} from 'lucide-react';
import { getHealth, getMockBugMode, setMockBugMode } from './api/client';
import { BrandLogo } from './components/BrandLogo';
import { ThemeToggle, type Theme } from './components/ThemeToggle';
import type { ApiEndpoint, HealthStatus, TabId } from './types';
import { OverviewPage } from './pages/OverviewPage';
import { EndpointsPage } from './pages/EndpointsPage';
import { CapturesPage } from './pages/CapturesPage';
import { ScenariosPage } from './pages/ScenariosPage';
import { RunsPage } from './pages/RunsPage';
import { WorkflowsPage } from './pages/WorkflowsPage';
import { EnvironmentsPage } from './pages/EnvironmentsPage';
import { AutomationPage } from './pages/AutomationPage';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'endpoints', label: 'Endpoints', icon: Server },
  { id: 'captures', label: 'Capture & Replay', icon: Radio },
  { id: 'scenarios', label: 'Scenarios', icon: ListChecks },
  { id: 'workflows', label: 'Workflows', icon: Workflow },
  { id: 'environments', label: 'Envs & A/B', icon: Globe },
  { id: 'runs', label: 'History & Diff', icon: History },
  { id: 'automation', label: 'Automation', icon: Bell },
];

function getInitialTheme(): Theme {
  try {
    const saved = window.localStorage.getItem('replayforge-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage errors
  }
  return 'dark';
}

export default function App() {
  const [tab, setTab] = useState<TabId>('overview');
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [bugMode, setBugMode] = useState<boolean | null>(null);
  const [togglingBug, setTogglingBug] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const [prefillEndpoint, setPrefillEndpoint] = useState<ApiEndpoint | null>(null);
  const [runFilterScenario, setRunFilterScenario] = useState<string | null>(null);
  const [runFilterId, setRunFilterId] = useState<string | null>(null);

  const bumpRefresh = useCallback(() => setRefreshKey((k) => k + 1), []);
  const clearPrefill = useCallback(() => setPrefillEndpoint(null), []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
    try {
      window.localStorage.setItem('replayforge-theme', theme);
    } catch {
      // ignore storage errors
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'light' ? '#f6f4ef' : '#0b0b0d');
    }
  }, [theme]);

  useEffect(() => {
    const check = () => {
      void getHealth()
        .then(setHealth)
        .catch(() => setHealth({ status: 'offline', dbConnected: false }));
      void getMockBugMode().then((res) => setBugMode(res ? res.bugMode : null));
    };
    check();
    const timer = window.setInterval(check, 15000);
    return () => window.clearInterval(timer);
  }, []);

  async function handleToggleBug() {
    if (bugMode === null) return;
    setTogglingBug(true);
    try {
      const next = await setMockBugMode(!bugMode);
      setBugMode(next.bugMode);
    } catch {
      setBugMode(null);
    } finally {
      setTogglingBug(false);
    }
  }

  function openCaptureForEndpoint(ep: ApiEndpoint) {
    setPrefillEndpoint(ep);
    setTab('captures');
  }

  function openRunHistory(scenarioId: string, runId?: string) {
    setRunFilterScenario(scenarioId);
    setRunFilterId(runId ?? null);
    setTab('runs');
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col md:flex-row">
      <aside className="w-full md:w-64 shrink-0 bg-slate-900/90 border-b md:border-b-0 md:border-r border-slate-800 flex flex-col md:sticky md:top-0 md:h-screen">
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center gap-3 shrink-0">
          <BrandLogo size={34} />
          <div className="min-w-0">
            <h1 className="text-base font-bold tracking-tight text-white">ReplayForge</h1>
            <p className="text-[11px] text-slate-400">API Replay &amp; Regression</p>
          </div>
          <div className="ml-auto md:hidden">
            <ThemeToggle theme={theme} onChange={setTheme} variant="icon" />
          </div>
        </div>

        <nav className="px-3 py-2.5 flex md:flex-col md:flex-1 md:overflow-y-auto gap-0.5 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  if (item.id === 'runs' && tab !== 'runs') {
                    setRunFilterScenario(null);
                    setRunFilterId(null);
                  }
                  setTab(item.id);
                }}
                className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/70 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto p-3.5 border-t border-slate-800 space-y-2 hidden md:block shrink-0">
          <ThemeToggle theme={theme} onChange={setTheme} variant="segmented" />

          <div className="flex items-center justify-between text-xs pt-1">
            <span className="text-slate-400">API &amp; PostgreSQL</span>
            <span
              className={`inline-flex items-center gap-1.5 font-medium ${
                health?.dbConnected ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  health?.dbConnected ? 'bg-emerald-400' : 'bg-rose-400'
                }`}
              />
              {health?.dbConnected ? 'Online' : 'Offline'}
            </span>
          </div>

          <button
            onClick={() => void handleToggleBug()}
            disabled={bugMode === null || togglingBug}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs border transition-colors ${
              bugMode === null
                ? 'bg-slate-950 border-slate-800 text-slate-500 cursor-not-allowed'
                : bugMode
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/25'
                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Bug className="w-3.5 h-3.5" />
              Mock Bug Mode
            </span>
            <span className="font-mono font-bold">
              {bugMode === null ? 'OFFLINE' : bugMode ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-5 md:p-7">
        <div className="max-w-7xl mx-auto">
          {tab === 'overview' && (
            <OverviewPage
              onNavigate={setTab}
              onInspectRun={openRunHistory}
              refreshKey={refreshKey}
              onStatsUpdated={bumpRefresh}
            />
          )}
          {tab === 'endpoints' && (
            <EndpointsPage onCaptureEndpoint={openCaptureForEndpoint} onMutated={bumpRefresh} />
          )}
          {tab === 'captures' && (
            <CapturesPage
              prefillEndpoint={prefillEndpoint}
              onClearPrefill={clearPrefill}
              onMutated={bumpRefresh}
            />
          )}
          {tab === 'scenarios' && (
            <ScenariosPage onOpenHistory={openRunHistory} onMutated={bumpRefresh} />
          )}
          {tab === 'workflows' && <WorkflowsPage onMutated={bumpRefresh} />}
          {tab === 'environments' && <EnvironmentsPage onMutated={bumpRefresh} />}
          {tab === 'runs' && (
            <RunsPage initialScenarioId={runFilterScenario} initialRunId={runFilterId} />
          )}
          {tab === 'automation' && <AutomationPage />}
        </div>
      </main>
    </div>
  );
}