import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { History, ListChecks, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import {
  createScenario,
  deleteScenario,
  extractErrorMessage,
  getScenarios,
  runAllScenarios,
  runScenario,
  updateScenario,
} from '../api/client';
import type { AssertionRule, HttpMethod, SuiteRunResponse, TestScenario } from '../types';
import { AssertionBuilder } from '../components/AssertionBuilder';
import { MethodBadge, Modal, RunStatusBadge, StatusBadge } from '../components/ui';

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

export function ScenariosPage({
  onOpenHistory,
  onMutated,
}: {
  onOpenHistory: (scenarioId: string, runId?: string) => void;
  onMutated: () => void;
}) {
  const [scenarios, setScenarios] = useState<TestScenario[]>([]);
  const [loading, setLoading] = useState(true);
  const [targetBaseUrl, setTargetBaseUrl] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [suiteResult, setSuiteResult] = useState<SuiteRunResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [method, setMethod] = useState<HttpMethod>('GET');
  const [url, setUrl] = useState('http://localhost:5001/api/schema-drift');
  const [headersText, setHeadersText] = useState('{}');
  const [bodyText, setBodyText] = useState('');
  const [rules, setRules] = useState<AssertionRule[]>([{ type: 'status', expected: 200 }]);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    try {
      setScenarios(await getScenarios());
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

  async function handleRunOne(sc: TestScenario) {
    setRunningId(sc.id);
    setError(null);
    try {
      await runScenario(sc.id, {
        targetBaseUrl: targetBaseUrl.trim() || undefined,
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
            Configure assertions and re-run entire API regression suites after code changes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={targetBaseUrl}
            onChange={(e) => setTargetBaseUrl(e.target.value)}
            placeholder="Target Base URL (optional)"
            className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs font-mono text-white w-52"
          />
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
            <Plus className="w-3.5 h-3.5" /> New Scenario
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
          <span className="ml-auto font-mono text-slate-400">
            {suiteResult.totalDurationMs} ms
          </span>
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-400 bg-slate-900 rounded-xl border border-slate-800">
          Loading scenarios...
        </div>
      ) : scenarios.length === 0 ? (
        <div className="p-12 text-center text-sm text-slate-500 bg-slate-900 rounded-xl border border-dashed border-slate-800">
          <ListChecks className="w-8 h-8 mx-auto mb-2 text-slate-600" />
          No scenarios saved yet. Create one or promote a failed capture.
        </div>
      ) : (
        <div className="space-y-3">
          {scenarios.map((sc) => {
            const diffCount = sc.last_run_diff_summary?.totalChanges ?? 0;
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
                    {diffCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        {diffCount} diff
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono text-slate-400 truncate">{sc.url}</p>
                  <p className="text-[11px] text-slate-500">
                    {(sc.assertions ?? []).length} assertion(s) | Runs: {sc.run_count ?? 0}
                    {sc.last_run_duration_ms !== undefined && sc.last_run_duration_ms !== null
                      ? ` | Last latency: ${sc.last_run_duration_ms} ms`
                      : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => void handleRunOne(sc)}
                    disabled={runningId === sc.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {runningId === sc.id ? 'Running...' : 'Run'}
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
    </div>
  );
}
