import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  History,
  ListChecks,
  Pencil,
  Pin,
  Play,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  createScenario,
  deleteScenario,
  extractErrorMessage,
  getEnvironments,
  getScenarios,
  importOpenApi,
  runAllScenarios,
  runScenario,
  runScenarioBatch,
  unpinScenarioBaseline,
  updateScenario,
} from '../api/client';
import type {
  AssertionRule,
  BatchRunResponse,
  EnvironmentItem,
  HttpMethod,
  SuiteRunResponse,
  TestScenario,
} from '../types';
import { AssertionBuilder } from '../components/AssertionBuilder';
import { MethodBadge, Modal, RunStatusBadge, StatusBadge } from '../components/ui';

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

const SAMPLE_OPENAPI = JSON.stringify(
  {
    openapi: '3.0.3',
    info: { title: 'Sample Orders API', version: '1.0.0' },
    servers: [{ url: 'http://localhost:5001' }],
    paths: {
      '/api/schema-drift': {
        get: {
          summary: 'OpenAPI Schema Drift',
          responses: {
            '200': {
              description: 'OK',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['id', 'totalPrice', 'currency'],
                    properties: {
                      id: { type: 'number' },
                      totalPrice: { type: 'number' },
                      currency: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
  null,
  2
);

export function ScenariosPage({
  onOpenHistory,
  onMutated,
}: {
  onOpenHistory: (scenarioId: string, runId?: string) => void;
  onMutated: () => void;
}) {
  const [scenarios, setScenarios] = useState<TestScenario[]>([]);
  const [envs, setEnvs] = useState<EnvironmentItem[]>([]);
  const [selectedEnvId, setSelectedEnvId] = useState('');
  const [loading, setLoading] = useState(true);
  const [targetBaseUrl, setTargetBaseUrl] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [suiteResult, setSuiteResult] = useState<SuiteRunResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [method, setMethod] = useState<HttpMethod>('GET');
  const [url, setUrl] = useState('http://localhost:5001/api/schema-drift');
  const [headersText, setHeadersText] = useState('{}');
  const [bodyText, setBodyText] = useState('');
  const [ignoredPathsText, setIgnoredPathsText] = useState('orderId, correlationId');
  const [rules, setRules] = useState<AssertionRule[]>([{ type: 'status', expected: 200 }]);
  const [saving, setSaving] = useState(false);

  const [openApiModal, setOpenApiModal] = useState(false);
  const [openApiText, setOpenApiText] = useState(SAMPLE_OPENAPI);
  const [openApiBaseUrl, setOpenApiBaseUrl] = useState('');
  const [importingSpec, setImportingSpec] = useState(false);

  const [flakyTarget, setFlakyTarget] = useState<TestScenario | null>(null);
  const [flakyCount, setFlakyCount] = useState(5);
  const [flakyLoading, setFlakyLoading] = useState(false);
  const [flakyResult, setFlakyResult] = useState<BatchRunResponse | null>(null);

  async function load() {
    setLoading(true);
    try {
      const [scData, envData] = await Promise.all([getScenarios(), getEnvironments()]);
      setScenarios(scData);
      setEnvs(envData);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function openNew() {
    setEditingId(null);
    setName('');
    setDescription('');
    setMethod('GET');
    setUrl('http://localhost:5001/api/schema-drift');
    setHeadersText('{}');
    setBodyText('');
    setIgnoredPathsText('orderId, correlationId');
    setRules([
      { type: 'status', expected: 200 },
      { type: 'has_field', path: 'totalPrice' },
    ]);
    setError(null);
    setModalOpen(true);
  }

  function openEdit(sc: TestScenario) {
    setEditingId(sc.id);
    setName(sc.name);
    setDescription(sc.description ?? '');
    setMethod(sc.method);
    setUrl(sc.url);
    setHeadersText(JSON.stringify(sc.request_headers ?? {}, null, 2));
    setBodyText(sc.request_body ? JSON.stringify(sc.request_body, null, 2) : '');
    setIgnoredPathsText((sc.ignored_paths ?? []).join(', '));
    setRules(sc.assertions ?? []);
    setError(null);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    let headers: Record<string, string> = {};
    try {
      const parsed = JSON.parse(headersText || '{}') as Record<string, unknown>;
      headers = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v)]));
    } catch {
      setError('Invalid JSON in scenario headers.');
      return;
    }

    let body: unknown = null;
    if (!['GET', 'HEAD'].includes(method) && bodyText.trim()) {
      try {
        body = JSON.parse(bodyText);
      } catch {
        setError('Invalid JSON in scenario body.');
        return;
      }
    }

    const ignoredPaths = ignoredPathsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      if (editingId) {
        await updateScenario(editingId, {
          name,
          description: description || undefined,
          method,
          url,
          headers,
          body,
          assertions: rules,
          ignoredPaths,
        });
      } else {
        await createScenario({
          name,
          description: description || undefined,
          method,
          url,
          headers,
          body,
          assertions: rules,
          ignoredPaths,
        });
      }
      setModalOpen(false);
      await load();
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleImportOpenApi(e: FormEvent) {
    e.preventDefault();
    setImportingSpec(true);
    setError(null);
    try {
      const spec = JSON.parse(openApiText) as unknown;
      await importOpenApi({ spec, baseUrlOverride: openApiBaseUrl.trim() || undefined });
      setOpenApiModal(false);
      await load();
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setImportingSpec(false);
    }
  }

  async function handleRunOne(sc: TestScenario) {
    setRunningId(sc.id);
    setError(null);
    try {
      await runScenario(sc.id, {
        targetBaseUrl: targetBaseUrl.trim() || undefined,
        environmentId: selectedEnvId || undefined,
      });
      await load();
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setRunningId(null);
    }
  }

  async function handleRunAll() {
    setRunningAll(true);
    setError(null);
    try {
      const res = await runAllScenarios({
        targetBaseUrl: targetBaseUrl.trim() || undefined,
        environmentId: selectedEnvId || undefined,
      });
      setSuiteResult(res);
      await load();
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setRunningAll(false);
    }
  }

  async function handleUnpin(id: string) {
    try {
      await unpinScenarioBaseline(id);
      await load();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  async function handleRunFlaky() {
    if (!flakyTarget) return;
    setFlakyLoading(true);
    setError(null);
    try {
      const res = await runScenarioBatch(flakyTarget.id, {
        count: flakyCount,
        targetBaseUrl: targetBaseUrl.trim() || undefined,
        environmentId: selectedEnvId || undefined,
      });
      setFlakyResult(res);
      await load();
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setFlakyLoading(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await deleteScenario(id);
      await load();
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">Regression Test Scenarios</h2>
          <p className="text-sm text-slate-400">
            Assertions, Golden Baselines, volatile ignore lists, OpenAPI imports, and flaky stress checks.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedEnvId}
            onChange={(e) => setSelectedEnvId(e.target.value)}
            className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-200"
          >
            <option value="">Default target URLs</option>
            {envs.map((env) => (
              <option key={env.id} value={env.id}>
                Env: {env.name}
              </option>
            ))}
          </select>
          <input
            value={targetBaseUrl}
            onChange={(e) => setTargetBaseUrl(e.target.value)}
            placeholder="Base URL override"
            className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-mono text-white w-44"
          />
          <button
            onClick={() => setOpenApiModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700"
          >
            <Upload className="w-3.5 h-3.5 text-indigo-400" /> OpenAPI
          </button>
          <button
            onClick={() => void handleRunAll()}
            disabled={runningAll || scenarios.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
          >
            <Play className="w-3.5 h-3.5" />
            {runningAll ? 'Running...' : 'Run All'}
          </button>
          <button
            onClick={openNew}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            <Plus className="w-3.5 h-3.5" /> New
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {suiteResult && (
        <div className="p-4 rounded-xl bg-slate-900 border border-slate-700 flex flex-wrap items-center gap-4 text-xs">
          <span className="font-semibold text-white">Last Suite Run</span>
          <span className="font-mono text-slate-300">Total: {suiteResult.total}</span>
          <span className="font-mono text-emerald-300">Passed: {suiteResult.passed}</span>
          <span className="font-mono text-rose-300">Failed: {suiteResult.failed}</span>
          <span className="font-mono text-amber-300">Error: {suiteResult.error}</span>
          <span className="ml-auto font-mono text-slate-400">{suiteResult.totalDurationMs} ms</span>
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-400 bg-slate-900 rounded-xl border border-slate-800">
          Loading scenarios...
        </div>
      ) : scenarios.length === 0 ? (
        <div className="p-12 text-center text-sm text-slate-500 bg-slate-900 rounded-xl border border-dashed border-slate-800">
          <ListChecks className="w-8 h-8 mx-auto mb-2 text-slate-600" />
          No scenarios saved yet. Create one, import an OpenAPI spec, or promote a failed capture.
        </div>
      ) : (
        <div className="space-y-3">
          {scenarios.map((sc) => {
            const diffCount = sc.last_run_diff_summary?.totalChanges ?? 0;
            const hasGolden = Boolean(sc.baseline_run_id);
            return (
              <div
                key={sc.id}
                className="p-4 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 transition-colors flex flex-wrap items-center justify-between gap-4"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <MethodBadge method={sc.method} />
                    <span className="font-semibold text-white text-sm">{sc.name}</span>
                    <RunStatusBadge status={sc.last_run_status} />
                    {sc.last_run_actual_status !== undefined && sc.last_run_actual_status !== null && (
                      <StatusBadge status={sc.last_run_actual_status} />
                    )}
                    {hasGolden && (
                      <button
                        onClick={() => void handleUnpin(sc.id)}
                        title="Click to unpin Golden Baseline"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-500/25"
                      >
                        <Pin className="w-3 h-3" /> Golden (Unpin)
                      </button>
                    )}
                    {diffCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        {diffCount} diff
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono text-slate-400 truncate">{sc.url}</p>
                  <p className="text-[11px] text-slate-500">
                    {(sc.assertions ?? []).length} assertion(s) | Runs: {sc.run_count ?? 0}
                    {sc.ignored_paths && sc.ignored_paths.length > 0
                      ? ` | Ignored: ${sc.ignored_paths.join(', ')}`
                      : ''}
                    {sc.last_run_duration_ms !== undefined && sc.last_run_duration_ms !== null
                      ? ` | Last: ${sc.last_run_duration_ms} ms`
                      : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => void handleRunOne(sc)}
                    disabled={runningId === sc.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {runningId === sc.id ? 'Running...' : 'Run'}
                  </button>
                  <button
                    onClick={() => {
                      setFlakyTarget(sc);
                      setFlakyResult(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30"
                  >
                    <Activity className="w-3.5 h-3.5" /> Flaky
                  </button>
                  <button
                    onClick={() => onOpenHistory(sc.id, sc.last_run_id ?? undefined)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    <History className="w-3.5 h-3.5" /> Diff
                  </button>
                  <button
                    onClick={() => openEdit(sc)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                    aria-label="Edit scenario"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => void handleDelete(sc.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                    aria-label="Delete scenario"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <Modal
          title={editingId ? 'Edit Test Scenario' : 'Create Test Scenario'}
          onClose={() => setModalOpen(false)}
        >
          <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Scenario Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Description</label>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2">
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as HttpMethod)}
                className="rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs font-mono text-white"
              >
                {METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="col-span-3 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Ignored JSON Paths (comma-separated, supports *)
              </label>
              <input
                value={ignoredPathsText}
                onChange={(e) => setIgnoredPathsText(e.target.value)}
                placeholder="orderId, correlationId, items.*.id"
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Headers (JSON)</label>
                <textarea
                  rows={3}
                  value={headersText}
                  onChange={(e) => setHeadersText(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Body (JSON)</label>
                <textarea
                  rows={3}
                  disabled={['GET', 'HEAD'].includes(method)}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100 disabled:opacity-40"
                />
              </div>
            </div>

            <AssertionBuilder rules={rules} onChange={setRules} />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                {saving ? 'Saving...' : editingId ? 'Update Scenario' : 'Create Scenario'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {openApiModal && (
        <Modal title="Import OpenAPI 3.0 Spec (JSON)" onClose={() => setOpenApiModal(false)}>
          <form onSubmit={(e) => void handleImportOpenApi(e)} className="space-y-4">
            <input
              value={openApiBaseUrl}
              onChange={(e) => setOpenApiBaseUrl(e.target.value)}
              placeholder="Base URL override (optional, e.g. http://localhost:5001)"
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white"
            />
            <textarea
              rows={12}
              required
              value={openApiText}
              onChange={(e) => setOpenApiText(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpenApiModal(false)}
                className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={importingSpec}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                {importingSpec ? 'Importing...' : 'Import Endpoints & Scenarios'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {flakyTarget && (
        <Modal title={`Flaky Bug Detector: ${flakyTarget.name}`} onClose={() => setFlakyTarget(null)}>
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs text-slate-300">Executions:</label>
              <select
                value={flakyCount}
                onChange={(e) => setFlakyCount(Number(e.target.value))}
                className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs font-mono text-white"
              >
                <option value={5}>5x runs</option>
                <option value={10}>10x runs</option>
                <option value={20}>20x runs</option>
              </select>
              <button
                onClick={() => void handleRunFlaky()}
                disabled={flakyLoading}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white"
              >
                <Play className="w-3.5 h-3.5" />
                {flakyLoading ? 'Running batch...' : `Run ${flakyCount}x`}
              </button>
            </div>

            {flakyResult && (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center gap-4">
                  <div>
                    <p className="text-[11px] text-slate-400">Reliability</p>
                    <p className="text-2xl font-bold font-mono text-white">
                      {flakyResult.reliabilityPct}%
                    </p>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                      flakyResult.classification === 'STABLE_PASS'
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : flakyResult.classification === 'FLAKY'
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                    }`}
                  >
                    {flakyResult.classification}
                  </span>
                  <div className="ml-auto flex gap-4 font-mono text-xs text-slate-300">
                    <span>min {flakyResult.latency.min} ms</span>
                    <span>p50 {flakyResult.latency.p50} ms</span>
                    <span>p95 {flakyResult.latency.p95} ms</span>
                    <span>p99 {flakyResult.latency.p99} ms</span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {flakyResult.runs.map((r, i) => (
                    <div
                      key={r.id}
                      className={`px-3 py-2 rounded-lg border text-xs font-mono ${
                        r.status === 'PASSED'
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                          : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                      }`}
                    >
                      #{i + 1} · {r.actual_status ?? 'ERR'} · {r.duration_ms}ms
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}