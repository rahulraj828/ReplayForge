import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeftRight, Globe, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  compareEnvironments,
  createEnvironment,
  deleteEnvironment,
  extractErrorMessage,
  getEnvironments,
  updateEnvironment,
} from '../api/client';
import type { EnvComparisonResponse, EnvironmentItem } from '../types';
import { DiffViewer, MethodBadge, RunStatusBadge, StatusBadge } from '../components/ui';

export function EnvironmentsPage({ onMutated }: { onMutated: () => void }) {
  const [envs, setEnvs] = useState<EnvironmentItem[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('http://localhost:5001');
  const [headersText, setHeadersText] = useState('{}');
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [envAId, setEnvAId] = useState('');
  const [envBId, setEnvBId] = useState('');
  const [comparing, setComparing] = useState(false);
  const [comparison, setComparison] = useState<EnvComparisonResponse | null>(null);

  async function load() {
    try {
      const data = await getEnvironments();
      setEnvs(data);
      if (data.length > 0 && !envAId) setEnvAId(data[0].id);
      if (data.length > 1 && !envBId) setEnvBId(data[1].id);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function resetForm() {
    setEditingId(null);
    setName('');
    setBaseUrl('http://localhost:5001');
    setHeadersText('{}');
    setIsDefault(false);
  }

  function startEdit(env: EnvironmentItem) {
    setEditingId(env.id);
    setName(env.name);
    setBaseUrl(env.base_url);
    setHeadersText('');
    setIsDefault(env.is_default);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    let parsedHeaders: Record<string, string> | undefined;

    if (headersText.trim()) {
      try {
        const parsed = JSON.parse(headersText) as Record<string, unknown>;
        parsedHeaders = Object.fromEntries(
          Object.entries(parsed).map(([k, v]) => [k, String(v)])
        );
      } catch {
        setError('Invalid JSON in environment headers.');
        return;
      }
    }

    setSaving(true);
    try {
      if (editingId) {
        await updateEnvironment(editingId, {
          name,
          baseUrl,
          headers: parsedHeaders,
          isDefault,
        });
      } else {
        await createEnvironment({
          name,
          baseUrl,
          headers: parsedHeaders ?? {},
          isDefault,
        });
      }
      resetForm();
      await load();
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await deleteEnvironment(id);
      if (editingId === id) resetForm();
      await load();
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  async function handleCompare() {
    if (!envAId || !envBId) return;
    setComparing(true);
    setError(null);
    try {
      setComparison(await compareEnvironments({ envAId, envBId }));
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setComparing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-white">Environments &amp; A/B Comparison</h2>
        <p className="text-sm text-slate-400">
          Store environment base URLs with AES-256-GCM encrypted headers and diff full suites across targets.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <form
          onSubmit={(e) => void handleSave(e)}
          className="lg:col-span-2 p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4 h-fit"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-indigo-400" />
              {editingId ? 'Edit Environment' : 'Add Environment'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-slate-400 hover:text-white"
              >
                Cancel
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Local / Staging / Proxy"
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">Base URL</label>
            <input
              required
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="http://localhost:5001"
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Encrypted Headers JSON {editingId ? '(blank keeps existing)' : ''}
            </label>
            <textarea
              rows={3}
              value={headersText}
              onChange={(e) => setHeadersText(e.target.value)}
              placeholder='{"Authorization":"Bearer ..."}'
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100"
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="accent-indigo-500"
            />
            Default environment
          </label>
          <button
            type="submit"
            disabled={saving}
            className="w-full py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            {saving ? 'Saving...' : editingId ? 'Update Environment' : 'Save Environment'}
          </button>
        </form>

        <div className="lg:col-span-3 space-y-3">
          {envs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 bg-slate-900 rounded-xl border border-dashed border-slate-800">
              <Globe className="w-8 h-8 mx-auto mb-2 text-slate-600" />
              No environments saved yet. Create two (e.g., Local &amp; Proxy) to run A/B comparisons.
            </div>
          ) : (
            envs.map((env) => (
              <div
                key={env.id}
                className="p-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white text-sm">{env.name}</span>
                    {env.is_default && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                        DEFAULT
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 text-[10px]">
                      <Lock className="w-2.5 h-2.5" />
                      AES-256-GCM
                    </span>
                  </div>
                  <p className="text-xs font-mono text-slate-400 truncate">{env.base_url}</p>
                  <p className="text-[11px] text-slate-500">
                    Stored header keys: {env.header_keys?.length ? env.header_keys.join(', ') : 'none'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => startEdit(env)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                    aria-label="Edit environment"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => void handleDelete(env.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                    aria-label="Delete environment"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-indigo-400" />
            A/B Environment Comparison
          </h3>
          <select
            value={envAId}
            onChange={(e) => setEnvAId(e.target.value)}
            className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-white"
          >
            <option value="">Select Env A</option>
            {envs.map((e) => (
              <option key={e.id} value={e.id}>
                A: {e.name}
              </option>
            ))}
          </select>
          <select
            value={envBId}
            onChange={(e) => setEnvBId(e.target.value)}
            className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-1.5 text-xs text-white"
          >
            <option value="">Select Env B</option>
            {envs.map((e) => (
              <option key={e.id} value={e.id}>
                B: {e.name}
              </option>
            ))}
          </select>
          <button
            onClick={() => void handleCompare()}
            disabled={comparing || !envAId || !envBId}
            className="px-4 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white"
          >
            {comparing ? 'Comparing...' : 'Compare Suites'}
          </button>
        </div>

        {comparison && (
          <div className="space-y-4">
            <div className="text-xs font-mono text-slate-300">
              Compared {comparison.total} scenario(s) | Regressions in B:{' '}
              <span className={comparison.regressionsInB > 0 ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                {comparison.regressionsInB}
              </span>
            </div>
            <div className="space-y-3">
              {comparison.comparisons.map((item) => (
                <div key={item.scenarioId} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <MethodBadge method={item.method} />
                    <span className="font-semibold text-white">{item.scenarioName}</span>
                    {item.regressedInB && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 font-semibold text-[10px]">
                        REGRESSED IN B
                      </span>
                    )}
                    <span className="ml-auto font-mono text-slate-400">
                      Δ latency: {item.latencyDeltaMs >= 0 ? `+${item.latencyDeltaMs}` : item.latencyDeltaMs} ms
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center gap-2">
                      <span className="text-slate-400">Env A:</span>
                      <RunStatusBadge status={item.envA.status} />
                      <StatusBadge status={item.envA.httpStatus} />
                      <span className="ml-auto font-mono text-slate-300">{item.envA.durationMs}ms</span>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex items-center gap-2">
                      <span className="text-slate-400">Env B:</span>
                      <RunStatusBadge status={item.envB.status} />
                      <StatusBadge status={item.envB.httpStatus} />
                      <span className="ml-auto font-mono text-slate-300">{item.envB.durationMs}ms</span>
                    </div>
                  </div>
                  <DiffViewer diff={item.diff} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}