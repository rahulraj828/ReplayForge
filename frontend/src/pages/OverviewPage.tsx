import { useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Clock,
  Globe,
  Layers,
  Play,
  Server,
  Workflow,
} from 'lucide-react';
import { extractErrorMessage, getStats, runAllScenarios } from '../api/client';
import type { DashboardStats, TabId } from '../types';
import { formatTimeShort, MethodBadge, RunStatusBadge, StatusBadge } from '../components/ui';

export function OverviewPage({
  onNavigate,
  onInspectRun,
  refreshKey,
  onStatsUpdated,
}: {
  onNavigate: (tab: TabId) => void;
  onInspectRun: (scenarioId: string, runId: string) => void;
  refreshKey: number;
  onStatsUpdated: () => void;
}) {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningSuite, setRunningSuite] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function load() {
    setLoading(true);
    try {
      setStats(await getStats());
    } catch (err) {
      setBanner({ type: 'err', text: extractErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [refreshKey]);

  async function handleRunSuite() {
    setRunningSuite(true);
    setBanner(null);
    try {
      const res = await runAllScenarios();
      setBanner({
        type: res.failed + res.error === 0 ? 'ok' : 'err',
        text: `Suite complete: ${res.passed}/${res.total} passed, ${res.failed} failed, ${res.error} error (${res.totalDurationMs} ms)`,
      });
      await load();
      onStatsUpdated();
    } catch (err) {
      setBanner({ type: 'err', text: extractErrorMessage(err) });
    } finally {
      setRunningSuite(false);
    }
  }

  const chartRuns = stats ? [...stats.recentRuns].reverse() : [];
  const maxMs = Math.max(50, ...chartRuns.map((r) => r.duration_ms || 0));
  const pct = stats?.latencyPercentiles;

  const cards = [
    { label: 'Endpoints', value: stats?.endpointsCount ?? 0, icon: Server, accent: 'text-slate-400', tab: 'endpoints' as TabId },
    { label: 'Captures', value: stats?.capturesCount ?? 0, icon: Activity, accent: 'text-slate-400', tab: 'captures' as TabId },
    { label: 'Failures', value: stats?.failuresCount ?? 0, icon: AlertOctagon, accent: 'text-rose-400', tab: 'captures' as TabId },
    { label: 'Scenarios', value: stats?.scenariosCount ?? 0, icon: Layers, accent: 'text-slate-400', tab: 'scenarios' as TabId },
    { label: 'Workflows', value: stats?.workflowsCount ?? 0, icon: Workflow, accent: 'text-slate-400', tab: 'workflows' as TabId },
    { label: 'Envs', value: stats?.environmentsCount ?? 0, icon: Globe, accent: 'text-slate-400', tab: 'environments' as TabId },
    { label: 'Pass Rate', value: `${stats?.passRate ?? 0}%`, icon: CheckCircle2, accent: 'text-emerald-400', tab: 'runs' as TabId },
    { label: 'Avg Latency', value: `${stats?.avgDurationMs ?? 0} ms`, icon: Clock, accent: 'text-indigo-400', tab: 'runs' as TabId },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">Platform Overview</h2>
          <p className="text-sm text-slate-400">
            Real-time snapshot of captured failures, regression suites, chained workflows, and tail latencies.
          </p>
        </div>
        <button
          onClick={() => void handleRunSuite()}
          disabled={runningSuite || (stats?.scenariosCount ?? 0) === 0}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white transition-colors"
        >
          <Play className="w-4 h-4" />
          {runningSuite ? 'Running Suite...' : 'Run Full Suite'}
        </button>
      </div>

      {banner && (
        <div
          className={`px-4 py-2.5 rounded-lg text-sm border ${
            banner.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          {banner.text}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <button
              key={c.label}
              onClick={() => onNavigate(c.tab)}
              className="text-left p-4 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 transition-colors"
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs text-slate-400">{c.label}</span>
                <Icon className={`w-4 h-4 ${c.accent}`} />
              </div>
              <div className="text-2xl font-bold text-white font-mono">
                {loading ? '-' : c.value}
              </div>
            </button>
          );
        })}
      </div>

      {pct && pct.count > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 p-4 rounded-xl bg-slate-900 border border-slate-800">
          {[
            { label: 'MIN', val: pct.min },
            { label: 'P50', val: pct.p50 },
            { label: 'P95', val: pct.p95 },
            { label: 'P99', val: pct.p99 },
            { label: 'MAX', val: pct.max },
          ].map((item) => (
            <div key={item.label} className="text-center sm:text-left">
              <p className="text-[10px] font-semibold tracking-wider text-slate-400">
                {item.label} LATENCY
              </p>
              <p className="text-lg font-mono font-semibold text-white">{item.val} ms</p>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-2 p-5 rounded-xl bg-slate-900 border border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-white">Recent Run Latency</h3>
            <span className="text-[11px] text-slate-400 font-mono">max {maxMs} ms</span>
          </div>

          {chartRuns.length === 0 ? (
            <div className="h-44 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
              Run a scenario to populate latency chart.
            </div>
          ) : (
            <svg viewBox="0 0 360 170" className="w-full h-44">
              {stats && stats.avgDurationMs > 0 && (
                <line
                  x1="0"
                  x2="360"
                  y1={145 - Math.min(130, (stats.avgDurationMs / maxMs) * 130)}
                  y2={145 - Math.min(130, (stats.avgDurationMs / maxMs) * 130)}
                  stroke="var(--color-slate-400)"
                  strokeOpacity="0.5"
                  strokeDasharray="4 4"
                  strokeWidth="1"
                />
              )}
              {chartRuns.map((run, idx) => {
                const slot = 360 / Math.max(chartRuns.length, 1);
                const barW = Math.max(8, Math.min(28, slot - 6));
                const h = Math.max(6, ((run.duration_ms || 0) / maxMs) * 130);
                const x = idx * slot + (slot - barW) / 2;
                const y = 145 - h;
                const fill =
                  run.status === 'PASSED'
                    ? '#10b981'
                    : run.status === 'FAILED'
                      ? '#f43f5e'
                      : '#f59e0b';
                return (
                  <g
                    key={run.id}
                    className="cursor-pointer"
                    onClick={() => onInspectRun(run.scenario_id, run.id)}
                  >
                    <rect x={x} y={y} width={barW} height={h} rx="4" fill={fill} opacity="0.9">
                      <title>
                        {`${run.scenario_name}: ${run.status} (HTTP ${run.actual_status ?? 'ERR'}, ${run.duration_ms} ms)`}
                      </title>
                    </rect>
                    <text
                      x={x + barW / 2}
                      y="162"
                      textAnchor="middle"
                      fontSize="9"
                      fill="var(--color-slate-400)"
                    >
                      {run.duration_ms}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
          <div className="flex items-center gap-4 mt-2 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Passed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" /> Failed
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" /> Error
            </span>
          </div>
        </div>

        <div className="lg:col-span-3 p-5 rounded-xl bg-slate-900 border border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-white">Latest Regression Runs</h3>
            <button
              onClick={() => onNavigate('runs')}
              className="text-xs text-indigo-400 hover:text-indigo-300"
            >
              View all history
            </button>
          </div>
          {!stats || stats.recentRuns.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
              No regression runs yet. Save a capture as a scenario and execute it.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 pr-3 font-medium">Scenario</th>
                    <th className="py-2 pr-3 font-medium">Result</th>
                    <th className="py-2 pr-3 font-medium">HTTP</th>
                    <th className="py-2 pr-3 font-medium">Latency</th>
                    <th className="py-2 font-medium">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {stats.recentRuns.slice(0, 8).map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => onInspectRun(r.scenario_id, r.id)}
                      className="hover:bg-slate-800/50 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2">
                          <MethodBadge method={r.method} />
                          <span className="text-slate-100 font-medium truncate max-w-[180px]">
                            {r.scenario_name}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <RunStatusBadge status={r.status} />
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge status={r.actual_status} />
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-slate-300">{r.duration_ms} ms</td>
                      <td className="py-2.5 font-mono text-slate-400">
                        {formatTimeShort(r.executed_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}