import { useEffect, useState, type FormEvent } from 'react';
import { History, Play, Plus, Trash2, Workflow } from 'lucide-react';
import {
  createWorkflow,
  deleteWorkflow,
  extractErrorMessage,
  getEnvironments,
  getWorkflowRuns,
  getWorkflows,
  runWorkflow,
} from '../api/client';
import type {
  AssertionRule,
  EnvironmentItem,
  HttpMethod,
  WorkflowItem,
  WorkflowRun,
  WorkflowStep,
} from '../types';
import {
  AssertionList,
  formatTimeShort,
  JsonViewer,
  MethodBadge,
  Modal,
  RunStatusBadge,
  StatusBadge,
} from '../components/ui';

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

interface StepDraft {
  name: string;
  method: HttpMethod;
  url: string;
  headersJson: string;
  bodyJson: string;
  extractJson: string;
  assertionsJson: string;
}

const DEMO_STEPS: StepDraft[] = [
  {
    name: 'Login for JWT',
    method: 'POST',
    url: 'http://localhost:5001/api/auth/login',
    headersJson: '{}',
    bodyJson: JSON.stringify({ email: 'demo@replayforge.local' }, null, 2),
    extractJson: JSON.stringify({ token: 'token' }, null, 2),
    assertionsJson: JSON.stringify([{ type: 'status', expected: 200 }], null, 2),
  },
  {
    name: 'Create Order',
    method: 'POST',
    url: 'http://localhost:5001/api/orders',
    headersJson: JSON.stringify({ Authorization: 'Bearer {{token}}' }, null, 2),
    bodyJson: JSON.stringify({ item: 'Laptop', quantity: 1, amount: 2500 }, null, 2),
    extractJson: JSON.stringify({ orderId: 'orderId' }, null, 2),
    assertionsJson: JSON.stringify([{ type: 'status', expected: 201 }], null, 2),
  },
  {
    name: 'Verify Order Created',
    method: 'GET',
    url: 'http://localhost:5001/api/orders/{{orderId}}',
    headersJson: JSON.stringify({ Authorization: 'Bearer {{token}}' }, null, 2),
    bodyJson: '',
    extractJson: '{}',
    assertionsJson: JSON.stringify(
      [
        { type: 'status', expected: 200 },
        { type: 'field_equals', path: 'verifiedAuth', expected: true },
      ],
      null,
      2
    ),
  },
];

export function WorkflowsPage({ onMutated }: { onMutated: () => void }) {
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [envs, setEnvs] = useState<EnvironmentItem[]>([]);
  const [selectedEnvId, setSelectedEnvId] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<{ wfName: string; run: WorkflowRun } | null>(null);
  const [historyModal, setHistoryModal] = useState<{ wfName: string; runs: WorkflowRun[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('Auth -> Order -> Verify');
  const [description, setDescription] = useState('Chained stateful workflow using extracted variables');
  const [steps, setSteps] = useState<StepDraft[]>(DEMO_STEPS);
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      const [wfData, envData] = await Promise.all([getWorkflows(), getEnvironments()]);
      setWorkflows(wfData);
      setEnvs(envData);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function updateStep(index: number, patch: Partial<StepDraft>) {
    setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }

  function addStep() {
    setSteps((prev) => [
      ...prev,
      {
        name: `Step ${prev.length + 1}`,
        method: 'GET',
        url: 'http://localhost:5001/health',
        headersJson: '{}',
        bodyJson: '',
        extractJson: '{}',
        assertionsJson: JSON.stringify([{ type: 'status', expected: 200 }], null, 2),
      },
    ]);
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const parsedSteps: WorkflowStep[] = [];
    try {
      for (const s of steps) {
        const headers = JSON.parse(s.headersJson || '{}') as Record<string, string>;
        const extract = JSON.parse(s.extractJson || '{}') as Record<string, string>;
        const assertions = JSON.parse(s.assertionsJson || '[]') as AssertionRule[];
        const body =
          !['GET', 'HEAD'].includes(s.method) && s.bodyJson.trim()
            ? (JSON.parse(s.bodyJson) as unknown)
            : null;
        parsedSteps.push({
          name: s.name.trim(),
          method: s.method,
          url: s.url.trim(),
          headers,
          body,
          extract,
          assertions,
        });
      }
    } catch {
      setError('Invalid JSON inside one of the workflow steps.');
      return;
    }

    setSaving(true);
    try {
      await createWorkflow({ name, description: description || undefined, steps: parsedSteps });
      setModalOpen(false);
      await load();
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleRun(wf: WorkflowItem) {
    setRunningId(wf.id);
    setError(null);
    try {
      const run = await runWorkflow(wf.id, {
        environmentId: selectedEnvId || undefined,
      });
      setLastRun({ wfName: wf.name, run });
      await load();
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setRunningId(null);
    }
  }

  async function handleHistory(wf: WorkflowItem) {
    try {
      const runs = await getWorkflowRuns(wf.id);
      setHistoryModal({ wfName: wf.name, runs });
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  async function handleDelete(id: string) {
    try {
      await deleteWorkflow(id);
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
          <h2 className="text-xl font-semibold text-white">Multi-Step Workflows</h2>
          <p className="text-sm text-slate-400">
            Chain stateful requests by extracting response JSON values into {'{{variable}}'} placeholders.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedEnvId}
            onChange={(e) => setSelectedEnvId(e.target.value)}
            className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-slate-200"
          >
            <option value="">Default step URLs</option>
            {envs.map((env) => (
              <option key={env.id} value={env.id}>
                Env: {env.name}
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              setName('Auth -> Order -> Verify');
              setSteps(DEMO_STEPS);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            <Plus className="w-3.5 h-3.5" /> New Workflow
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      {workflows.length === 0 ? (
        <div className="p-12 text-center text-sm text-slate-500 bg-slate-900 rounded-xl border border-dashed border-slate-800">
          <Workflow className="w-8 h-8 mx-auto mb-2 text-slate-600" />
          No workflows configured yet. Click New Workflow to try the pre-built Login -&gt; Order -&gt; Verify chain.
        </div>
      ) : (
        <div className="space-y-3">
          {workflows.map((wf) => (
            <div
              key={wf.id}
              className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-white text-sm">{wf.name}</span>
                  <RunStatusBadge status={wf.last_run_status} />
                  <span className="text-[11px] font-mono text-slate-400">
                    {(wf.steps ?? []).length} step(s)
                  </span>
                </div>
                {wf.description && <p className="text-xs text-slate-400">{wf.description}</p>}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(wf.steps ?? []).map((st, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-[10px] font-mono text-slate-300"
                    >
                      {idx + 1}. {st.method} {st.name}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => void handleRun(wf)}
                  disabled={runningId === wf.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
                >
                  <Play className="w-3.5 h-3.5" />
                  {runningId === wf.id ? 'Running...' : 'Run'}
                </button>
                <button
                  onClick={() => void handleHistory(wf)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-200"
                >
                  <History className="w-3.5 h-3.5" /> Runs
                </button>
                <button
                  onClick={() => void handleDelete(wf.id)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                  aria-label="Delete workflow"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {lastRun && (
        <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-semibold text-white">
              Latest Execution: {lastRun.wfName}
            </h3>
            <RunStatusBadge status={lastRun.run.status} />
            <span className="ml-auto font-mono text-xs text-slate-400">
              {lastRun.run.duration_ms} ms
            </span>
          </div>

          <div className="space-y-3">
            {lastRun.run.step_results.map((sr) => (
              <div
                key={sr.stepIndex}
                className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5"
              >
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono text-slate-400">Step {sr.stepIndex + 1}</span>
                  {sr.method && <MethodBadge method={sr.method} />}
                  <span className="font-semibold text-white">{sr.name}</span>
                  <RunStatusBadge status={sr.status} />
                  {sr.httpStatus !== undefined && <StatusBadge status={sr.httpStatus} />}
                  <span className="ml-auto font-mono text-slate-400">{sr.durationMs ?? 0} ms</span>
                </div>
                {sr.url && <p className="text-[11px] font-mono text-slate-400">{sr.url}</p>}
                {sr.error && <p className="text-xs text-rose-300">{sr.error}</p>}
                {sr.extracted && Object.keys(sr.extracted).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(sr.extracted).map(([k, v]) => (
                      <span
                        key={k}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                          v === 'EXTRACTED'
                            ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                            : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                        }`}
                      >
                        {k}: {v}
                      </span>
                    ))}
                  </div>
                )}
                {sr.assertions && sr.assertions.length > 0 && (
                  <AssertionList results={sr.assertions} />
                )}
                <JsonViewer data={sr.responseBody} emptyLabel="No body" maxHeight="max-h-36" />
              </div>
            ))}
          </div>
        </div>
      )}

      {modalOpen && (
        <Modal title="Create Multi-Step Workflow" onClose={() => setModalOpen(false)}>
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Workflow name"
                className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
              />
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Description"
                className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
              />
            </div>

            <div className="space-y-3">
              {steps.map((st, idx) => (
                <div key={idx} className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-indigo-300">Step {idx + 1}</span>
                    {steps.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-xs text-rose-400 hover:text-rose-300"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                    <input
                      value={st.name}
                      onChange={(e) => updateStep(idx, { name: e.target.value })}
                      placeholder="Step name"
                      className="md:col-span-4 rounded-md bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white"
                    />
                    <select
                      value={st.method}
                      onChange={(e) => updateStep(idx, { method: e.target.value as HttpMethod })}
                      className="md:col-span-2 rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs font-mono text-white"
                    >
                      {METHODS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <input
                      value={st.url}
                      onChange={(e) => updateStep(idx, { url: e.target.value })}
                      placeholder="http://localhost:5001/api/..."
                      className="md:col-span-6 rounded-md bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-white"
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Headers JSON</label>
                      <textarea
                        rows={2}
                        value={st.headersJson}
                        onChange={(e) => updateStep(idx, { headersJson: e.target.value })}
                        className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] font-mono text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">
                        Extract JSON (varName: responsePath)
                      </label>
                      <textarea
                        rows={2}
                        value={st.extractJson}
                        onChange={(e) => updateStep(idx, { extractJson: e.target.value })}
                        className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] font-mono text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Body JSON</label>
                      <textarea
                        rows={2}
                        disabled={['GET', 'HEAD'].includes(st.method)}
                        value={st.bodyJson}
                        onChange={(e) => updateStep(idx, { bodyJson: e.target.value })}
                        className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] font-mono text-slate-100 disabled:opacity-40"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-1">Assertions JSON</label>
                      <textarea
                        rows={2}
                        value={st.assertionsJson}
                        onChange={(e) => updateStep(idx, { assertionsJson: e.target.value })}
                        className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[11px] font-mono text-slate-100"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={addStep}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                <Plus className="w-3.5 h-3.5" /> Add Step
              </button>
              <div className="flex gap-2">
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
                  {saving ? 'Saving...' : 'Save Workflow'}
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}

      {historyModal && (
        <Modal title={`Workflow Runs: ${historyModal.wfName}`} onClose={() => setHistoryModal(null)}>
          <div className="space-y-2.5">
            {historyModal.runs.length === 0 ? (
              <p className="text-xs text-slate-500">No executions yet.</p>
            ) : (
              historyModal.runs.map((r) => (
                <div
                  key={r.id}
                  className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center gap-3 text-xs"
                >
                  <RunStatusBadge status={r.status} />
                  <span className="font-mono text-slate-300">{r.duration_ms} ms</span>
                  <span className="text-slate-400">
                    {r.step_results.length} step(s) | extracted: {r.extracted_keys.join(', ') || '-'}
                  </span>
                  <span className="ml-auto font-mono text-slate-500">
                    {formatTimeShort(r.executed_at)}
                  </span>
                </div>
              ))
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}