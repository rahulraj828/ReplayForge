import { useEffect, useState } from 'react';
import { ArrowRight, History, Pin, RefreshCw, Sparkles } from 'lucide-react';
import {
  explainRun,
  extractErrorMessage,
  getRuns,
  getScenarios,
  pinScenarioBaseline,
} from '../api/client';
import type { ExplanationResult, TestRun, TestScenario } from '../types';
import {
  AssertionList,
  DiffViewer,
  ExplainModal,
  formatTimeShort,
  JsonViewer,
  MethodBadge,
  RunStatusBadge,
  StatusBadge,
} from '../components/ui';

export function RunsPage({
  initialScenarioId,
  initialRunId,
}: {
  initialScenarioId: string | null;
  initialRunId: string | null;
}) {
  const [scenarios, setScenarios] = useState<TestScenario[]>([]);
  const [runs, setRuns] = useState<TestRun[]>([]);
  const [scenarioFilter, setScenarioFilter] = useState(initialScenarioId ?? '');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(initialRunId);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [explainOpen, setExplainOpen] = useState(false);
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [explainResult, setExplainResult] = useState<ExplanationResult | null>(null);

  useEffect(() => {
    setScenarioFilter(initialScenarioId ?? '');
    if (initialRunId) setSelectedId(initialRunId);
  }, [initialScenarioId, initialRunId]);

  async function load() {
    setError(null);
    try {
      const data = await getRuns({
        scenarioId: scenarioFilter || undefined,
        status: statusFilter || undefined,
        limit: 100,
      });
      setRuns(data);
      if (data.length > 0 && !data.some((r) => r.id === selectedId)) {
        setSelectedId(data[0].id);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  useEffect(() => {
    void getScenarios().then(setScenarios).catch(() => {});
  }, []);

  useEffect(() => {
    void load();
  }, [scenarioFilter, statusFilter]);

  const selected = runs.find((r) => r.id === selectedId) ?? null;

  async function handlePinBaseline() {
    if (!selected) return;
    setError(null);
    setNotice(null);
    try {
      await pinScenarioBaseline(selected.scenario_id, selected.id);
      setNotice('Pinned this run as Golden Baseline. Future runs will diff against it.');
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  async function handleExplain() {
    if (!selected) return;
    setExplainOpen(true);
    setExplainLoading(true);
    setExplainError(null);
    setExplainResult(null);
    try {
      setExplainResult(await explainRun(selected.id));
    } catch (err) {
      setExplainError(extractErrorMessage(err));
    } finally {
      setExplainLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">Execution History &amp; JSON Diff</h2>
          <p className="text-sm text-slate-400">
            Inspect assertions, Golden Baseline diffs, ignored volatile paths, and root-cause analyses.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={scenarioFilter}
            onChange={(e) => setScenarioFilter(e.target.value)}
            className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="">All scenarios</option>
            {scenarios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="">All results</option>
            <option value="PASSED">PASSED</option>
            <option value="FAILED">FAILED</option>
            <option value="ERROR">ERROR</option>
          </select>
          <button
            onClick={() => void load()}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
            aria-label="Refresh run history"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 rounded-xl bg-slate-900 border border-slate-800 max-h-[680px] overflow-y-auto divide-y divide-slate-800/70">
          {runs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              <History className="w-6 h-6 mx-auto mb-2 text-slate-600" />
              No runs match the current filters.
            </div>
          ) : (
            runs.map((r) => (
              <button
                key={r.id}
                onClick={() => {
                  setSelectedId(r.id);
                  setNotice(null);
                }}
                className={`w-full text-left p-3 transition-colors ${
                  selectedId === r.id
                    ? 'bg-indigo-500/15 border-l-2 border-indigo-400'
                    : 'hover:bg-slate-800/50 border-l-2 border-transparent'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <RunStatusBadge status={r.status} />
                  <span className="text-[11px] font-mono text-slate-400">{r.duration_ms} ms</span>
                </div>
                <p className="text-xs font-semibold text-slate-100 truncate">
                  {r.scenario_name ?? r.scenario_id}
                </p>
                <div className="flex items-center gap-2 mt-1">
                  <StatusBadge status={r.actual_status} />
                  {(r.diff_summary?.totalChanges ?? 0) > 0 && (
                    <span className="text-[10px] font-mono text-amber-300">
                      {r.diff_summary?.totalChanges} diff
                    </span>
                  )}
                  <span className="ml-auto text-[10px] font-mono text-slate-500">
                    {formatTimeShort(r.executed_at)}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-8 rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-5">
          {!selected ? (
            <div className="py-20 text-center text-sm text-slate-500">
              Select a test run on the left to inspect assertions and JSON diff.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {selected.scenario_method && <MethodBadge method={selected.scenario_method} />}
                    <h3 className="text-base font-semibold text-white">
                      {selected.scenario_name ?? 'Test Run'}
                    </h3>
                    <RunStatusBadge status={selected.status} />
                  </div>
                  <p className="text-xs font-mono text-slate-400">{selected.scenario_url}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1.5">
                    <button
                      onClick={() => void handlePinBaseline()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white"
                    >
                      <Pin className="w-3.5 h-3.5" /> Pin as Golden Baseline
                    </button>
                    <button
                      onClick={() => void handleExplain()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/30"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> Explain Failure
                    </button>
                  </div>
                </div>
                <div className="text-right font-mono text-xs text-slate-300 space-y-0.5">
                  <div className="inline-flex items-center gap-1.5">
                    {selected.diff_summary?.statusChanged && (
                      <>
                        <StatusBadge status={selected.diff_summary.baselineStatus ?? null} />
                        <ArrowRight className="w-3 h-3 text-slate-500" />
                      </>
                    )}
                    <StatusBadge status={selected.actual_status} />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {selected.duration_ms} ms | {new Date(selected.executed_at).toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                  Assertion Evaluation
                </h4>
                <AssertionList results={selected.assertion_results} />
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                  Structured JSON Diff
                </h4>
                <DiffViewer diff={selected.diff_summary} />
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                  Actual Response Body
                </h4>
                <JsonViewer data={selected.actual_body} emptyLabel="No response body" />
              </div>
            </>
          )}
        </div>
      </div>

      {explainOpen && (
        <ExplainModal
          result={explainResult}
          loading={explainLoading}
          error={explainError}
          onClose={() => setExplainOpen(false)}
        />
      )}
    </div>
  );
}