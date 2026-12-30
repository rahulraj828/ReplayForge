import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Pencil, Plus, Send, Server, Trash2 } from 'lucide-react';
import {
  createEndpoint,
  deleteEndpoint,
  extractErrorMessage,
  getEndpoints,
  updateEndpoint,
} from '../api/client';
import type { ApiEndpoint, HttpMethod } from '../types';
import { MethodBadge } from '../components/ui';

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

export function EndpointsPage({
  onCaptureEndpoint,
  onMutated,
}: {
  onCaptureEndpoint: (ep: ApiEndpoint) => void;
  onMutated: () => void;
}) {
  const [endpoints, setEndpoints] = useState<ApiEndpoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [method, setMethod] = useState<HttpMethod>('POST');
  const [url, setUrl] = useState('http://localhost:5001/api/orders');
  const [timeoutMs, setTimeoutMs] = useState(3000);
  const [headersText, setHeadersText] = useState('{}');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    try {
      setEndpoints(await getEndpoints());
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function resetForm() {
    setEditingId(null);
    setName('');
    setMethod('POST');
    setUrl('http://localhost:5001/api/orders');
    setTimeoutMs(3000);
    setHeadersText('{}');
    setError(null);
  }

  function startEdit(ep: ApiEndpoint) {
    setEditingId(ep.id);
    setName(ep.name);
    setMethod(ep.method);
    setUrl(ep.url);
    setTimeoutMs(ep.timeout_ms);
    setHeadersText(JSON.stringify(ep.default_headers ?? {}, null, 2));
    setError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    let defaultHeaders: Record<string, string> = {};
    try {
      const parsed = JSON.parse(headersText || '{}') as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setError('Default headers must be a JSON object.');
        return;
      }
      defaultHeaders = Object.fromEntries(
        Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [k, String(v)])
      );
    } catch {
      setError('Invalid JSON in default headers.');
      return;
    }

    setSaving(true);
    try {
      const payload = { name, method, url, defaultHeaders, timeoutMs: Number(timeoutMs) };
      if (editingId) {
        await updateEndpoint(editingId, payload);
      } else {
        await createEndpoint(payload);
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
      await deleteEndpoint(id);
      if (editingId === id) resetForm();
      await load();
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-white">Managed API Endpoints</h2>
        <p className="text-sm text-slate-400">
          Register reusable service endpoints with default headers and timeout limits.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="lg:col-span-2 p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4 h-fit"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-indigo-400" />
              {editingId ? 'Edit Endpoint' : 'Register Endpoint'}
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

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-300 mb-1">Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Create Order API"
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Method</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as HttpMethod)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-sm font-mono text-white focus:outline-none focus:border-indigo-500"
              >
                {METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-xs text-slate-300 mb-1">Timeout (ms)</label>
              <input
                type="number"
                min={100}
                value={timeoutMs}
                onChange={(e) => setTimeoutMs(Number(e.target.value))}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">URL</label>
            <input
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="http://localhost:5001/api/orders"
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Default Headers (JSON)</label>
            <textarea
              rows={3}
              value={headersText}
              onChange={(e) => setHeadersText(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white transition-colors"
          >
            {saving ? 'Saving...' : editingId ? 'Update Endpoint' : 'Save Endpoint'}
          </button>
        </form>

        <div className="lg:col-span-3 space-y-3">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-400 bg-slate-900 rounded-xl border border-slate-800">
              Loading endpoints...
            </div>
          ) : endpoints.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 bg-slate-900 rounded-xl border border-dashed border-slate-800">
              <Server className="w-8 h-8 mx-auto mb-2 text-slate-600" />
              No endpoints registered yet. Add one on the left to begin capturing requests.
            </div>
          ) : (
            endpoints.map((ep) => (
              <div
                key={ep.id}
                className="p-4 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 transition-colors flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <MethodBadge method={ep.method} />
                    <span className="font-semibold text-white text-sm">{ep.name}</span>
                  </div>
                  <p className="text-xs font-mono text-slate-400 truncate">{ep.url}</p>
                  <p className="text-[11px] text-slate-500">
                    Timeout: {ep.timeout_ms} ms | Default headers:{' '}
                    {Object.keys(ep.default_headers ?? {}).length}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => onCaptureEndpoint(ep)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30"
                  >
                    <Send className="w-3.5 h-3.5" /> Capture
                  </button>
                  <button
                    onClick={() => startEdit(ep)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                    aria-label="Edit endpoint"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => void handleDelete(ep.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                    aria-label="Delete endpoint"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
