import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BookmarkPlus,
  FileText,
  GitBranch,
  Play,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  createScenario,
  deleteCapture,
  executeCapture,
  explainCapture,
  exportCaptureCurl,
  exportCaptureMarkdown,
  extractErrorMessage,
  getCaptures,
  getEndpoints,
  getTrace,
  importCurl,
  replayCapture,
} from '../api/client';
import type {
  ApiEndpoint,
  AssertionRule,
  CapturedRequest,
  ExplanationResult,
  HttpMethod,
  ReplayComparison,
  TraceResponse,
} from '../types';
import { AssertionBuilder } from '../components/AssertionBuilder';
import {
  CopyButton,
  ExplainModal,
  formatTimeShort,
  JsonViewer,
  MethodBadge,
  Modal,
  StatusBadge,
} from '../components/ui';

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

export function CapturesPage({
  prefillEndpoint,
  onClearPrefill,
  onMutated,
}: {
  prefillEndpoint: ApiEndpoint | null;
  onClearPrefill: () => void;
  onMutated: () => void;
}) {
  const [endpoints, setEndpoints] = useState<ApiEndpoint[]>([]);
  const [captures, setCaptures] = useState<CapturedRequest[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [failuresOnly, setFailuresOnly] = useState(false);
  const [methodFilter, setMethodFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [endpointId, setEndpointId] = useState('');
  const [method, setMethod] = useState<HttpMethod>('POST');
  const [url, setUrl] = useState('http://localhost:5001/api/orders');
  const [timeoutMs, setTimeoutMs] = useState(3000);
  const [headersText, setHeadersText] = useState(
    JSON.stringify(
      { Authorization: 'Bearer demo-secret-jwt', 'x-api-key': 'sk-live-12345' },
      null,
      2
    )
  );
  const [bodyText, setBodyText] = useState(
    JSON.stringify(
      { item: 'Keyboard', quantity: 1, amount: 2500, card_number: '4111-1111-1111-1111' },
      null,
      2
    )
  );
  const [executing, setExecuting] = useState(false);

  const [replayBaseUrl, setReplayBaseUrl] = useState('');
  const [replayHeadersText, setReplayHeadersText] = useState('');
  const [replaying, setReplaying] = useState(false);
  const [replayBanner, setReplayBanner] = useState<ReplayComparison | null>(null);

  const [scenarioModalOpen, setScenarioModalOpen] = useState(false);
  const [scName, setScName] = useState('');
  const [scDesc, setScDesc] = useState('');
  const [scIgnored, setScIgnored] = useState('orderId, correlationId');
  const [scRules, setScRules] = useState<AssertionRule[]>([]);
  const [savingScenario, setSavingScenario] = useState(false);

  const [curlModalOpen, setCurlModalOpen] = useState(false);
  const [curlInput, setCurlInput] = useState(
    "curl -X POST 'http://localhost:5001/api/orders' -H 'Authorization: Bearer demo-jwt' -d '{\"item\":\"Headset\",\"quantity\":1,\"amount\":2200}'"
  );
  const [importingCurl, setImportingCurl] = useState(false);

  const [exportModal, setExportModal] = useState<{ title: string; text: string } | null>(null);
  const [traceModal, setTraceModal] = useState<TraceResponse | null>(null);
  const [explainOpen, setExplainOpen] = useState(false);
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [explainResult, setExplainResult] = useState<ExplanationResult | null>(null);

  async function loadCaptures() {
    try {
      const data = await getCaptures({
        failuresOnly: failuresOnly || undefined,
        method: methodFilter || undefined,
        limit: 80,
      });
      setCaptures(data);
      if (data.length > 0 && !data.some((c) => c.id === selectedId)) {
        setSelectedId(data[0].id);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  useEffect(() => {
    void getEndpoints().then(setEndpoints).catch(() => {});
  }, []);

  useEffect(() => {
    void loadCaptures();
  }, [failuresOnly, methodFilter]);

  useEffect(() => {
    if (!prefillEndpoint) return;
    setEndpointId(prefillEndpoint.id);
    setMethod(prefillEndpoint.method);
    setUrl(prefillEndpoint.url);
    setTimeoutMs(prefillEndpoint.timeout_ms);
    if (Object.keys(prefillEndpoint.default_headers ?? {}).length > 0) {
      setHeadersText(JSON.stringify(prefillEndpoint.default_headers, null, 2));
    }
    onClearPrefill();
  }, [prefillEndpoint, onClearPrefill]);

  const selected = captures.find((c) => c.id === selectedId) ?? null;

  function handlePickEndpoint(id: string) {
    setEndpointId(id);
    const ep = endpoints.find((x) => x.id === id);
    if (!ep) return;
    setMethod(ep.method);
    setUrl(ep.url);
    setTimeoutMs(ep.timeout_ms);
  }

  async function handleExecute(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setReplayBanner(null);

    let headers: Record<string, string> = {};
    try {
      const parsed = JSON.parse(headersText || '{}') as Record<string, unknown>;
      headers = Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, String(v)]));
    } catch {
      setError('Invalid JSON in request headers.');
      return;
    }

    let body: unknown = undefined;
    if (!['GET', 'HEAD'].includes(method) && bodyText.trim()) {
      try {
        body = JSON.parse(bodyText);
      } catch {
        setError('Invalid JSON in request body.');
        return;
      }
    }

    setExecuting(true);
    try {
      const saved = await executeCapture({
        endpointId: endpointId || undefined,
        method,
        url,
        headers,
        body,
        timeoutMs: Number(timeoutMs),
      });
      await loadCaptures();
      setSelectedId(saved.id);
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setExecuting(false);
    }
  }

  async function handleImportCurl(e: FormEvent) {
    e.preventDefault();
    setImportingCurl(true);
    setError(null);
    try {
      const parsed = await importCurl(curlInput);
      setEndpointId('');
      setMethod(parsed.method);
      setUrl(parsed.url);
      setHeadersText(JSON.stringify(parsed.headers ?? {}, null, 2));
      setBodyText(parsed.body ? JSON.stringify(parsed.body, null, 2) : '');
      setCurlModalOpen(false);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setImportingCurl(false);
    }
  }

  async function handleReplay() {
    if (!selected) return;
    setError(null);
    let overrideHeaders: Record<string, string> | undefined;
    if (replayHeadersText.trim()) {
      try {
        const parsed = JSON.parse(replayHeadersText) as Record<string, unknown>;
        overrideHeaders = Object.fromEntries(
          Object.entries(parsed).map(([k, v]) => [k, String(v)])
        );
      } catch {
        setError('Invalid JSON in replay override headers.');
        return;
      }
    }

    setReplaying(true);
    try {
      const res = await replayCapture(selected.id, {
        targetBaseUrl: replayBaseUrl.trim() || undefined,
        overrideHeaders,
        saveAsNewCapture: true,
      });
      setReplayBanner(res.comparison);
      await loadCaptures();
      setSelectedId(res.replay.id);
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setReplaying(false);
    }
  }

  async function handleExportCurl() {
    if (!selected) return;
    try {
      const res = await exportCaptureCurl(selected.id);
      setExportModal({ title: 'Export as cURL Command', text: res.curl });
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  async function handleExportMarkdown() {
    if (!selected) return;
    try {
      const res = await exportCaptureMarkdown(selected.id);
      setExportModal({ title: 'Export Markdown Bug Report (GitHub Issue)', text: res.markdown });
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  async function handleOpenTrace() {
    if (!selected?.correlation_id) return;
    try {
      setTraceModal(await getTrace(selected.correlation_id));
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
      setExplainResult(await explainCapture(selected.id));
    } catch (err) {
      setExplainError(extractErrorMessage(err));
    } finally {
      setExplainLoading(false);
    }
  }

  async function handleDeleteCapture(id: string) {
    try {
      await deleteCapture(id);
      setReplayBanner(null);
      await loadCaptures();
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  function openScenarioModal() {
    if (!selected) return;
    const pathName = (() => {
      try {
        return new URL(selected.url).pathname;
      } catch {
        return selected.url;
      }
    })();
    setScName(`${selected.method} ${pathName} Regression`);
    setScDesc('Promoted from captured execution');
    setScIgnored('orderId, correlationId');
    const expectedStatus =
      selected.response_status && selected.response_status < 400
        ? selected.response_status
        : 201;
    setScRules([{ type: 'status', expected: expectedStatus }]);
    setScenarioModalOpen(true);
  }

  async function handleSaveScenario(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSavingScenario(true);
    try {
      await createScenario({
        name: scName,
        description: scDesc,
        sourceCaptureId: selected.id,
        assertions: scRules,
        ignoredPaths: scIgnored.split(',').map((s) => s.trim()).filter(Boolean),
      });
      setScenarioModalOpen(false);
      onMutated();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSavingScenario(false);
    }
  }

  const maxTraceMs = Math.max(
    1,
    ...(traceModal?.events.map((ev) => Number(ev.duration_ms ?? 1)) ?? [1])
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-white">Capture, Redact &amp; Replay</h2>
          <p className="text-sm text-slate-400">
            Execute live requests, intercept via proxy (:5050), import cURL, inspect traces, and export bug reports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setCurlModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700"
          >
            <Terminal className="w-3.5 h-3.5 text-indigo-400" /> Import cURL
          </button>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs bg-amber-500/10 text-amber-300 border border-amber-500/30">
            <ShieldCheck className="w-3.5 h-3.5" /> Deep redaction active
          </span>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => void handleExecute(e)}
        className="p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <select
            value={endpointId}
            onChange={(e) => handlePickEndpoint(e.target.value)}
            className="md:col-span-3 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-200"
          >
            <option value="">Custom Request</option>
            {endpoints.map((ep) => (
              <option key={ep.id} value={ep.id}>
                [{ep.method}] {ep.name}
              </option>
            ))}
          </select>

          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as HttpMethod)}
            className="md:col-span-2 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs font-mono text-white"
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
            placeholder="http://localhost:5001/api/orders"
            className="md:col-span-5 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white"
          />

          <input
            type="number"
            min={100}
            value={timeoutMs}
            onChange={(e) => setTimeoutMs(Number(e.target.value))}
            title="Timeout in ms"
            className="md:col-span-2 rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Request Headers (JSON) - sent live, stored redacted
            </label>
            <textarea
              rows={4}
              value={headersText}
              onChange={(e) => setHeadersText(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Request Body (JSON)</label>
            <textarea
              rows={4}
              disabled={['GET', 'HEAD'].includes(method)}
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100 disabled:opacity-40"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={executing}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors"
          >
            <Send className="w-4 h-4" />
            {executing ? 'Executing...' : 'Execute & Capture'}
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-col max-h-[680px]">
          <div className="p-3 border-b border-slate-800 flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={failuresOnly}
                onChange={(e) => setFailuresOnly(e.target.checked)}
                className="accent-rose-500"
              />
              Failures only
            </label>
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="ml-auto rounded bg-slate-950 border border-slate-700 px-2 py-1 text-xs text-slate-200"
            >
              <option value="">All methods</option>
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <button
              onClick={() => void loadCaptures()}
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
              aria-label="Refresh captures"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-y-auto divide-y divide-slate-800/70">
            {captures.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No captures found.</div>
            ) : (
              captures.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    setSelectedId(c.id);
                    setReplayBanner(null);
                  }}
                  className={`w-full text-left p-3 transition-colors ${
                    selectedId === c.id
                      ? 'bg-indigo-500/15 border-l-2 border-indigo-400'
                      : 'hover:bg-slate-800/50 border-l-2 border-transparent'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5">
                      <MethodBadge method={c.method} />
                      <StatusBadge status={c.response_status} />
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">
                      {c.duration_ms ?? 0} ms
                    </span>
                  </div>
                  <p className="text-xs font-mono text-slate-200 truncate">{c.url}</p>
                  <p className="text-[10px] text-slate-500 mt-1">{formatTimeShort(c.created_at)}</p>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-8 rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-5">
          {!selected ? (
            <div className="py-20 text-center text-sm text-slate-500">
              Select a captured execution on the left to inspect payloads or replay it.
            </div>
          ) : (
            <>
              <div className="space-y-3 border-b border-slate-800 pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <MethodBadge method={selected.method} />
                  <StatusBadge status={selected.response_status} />
                  <span className="text-xs font-mono text-slate-300">
                    {selected.duration_ms ?? 0} ms
                  </span>
                  {selected.is_failure && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] bg-rose-500/20 text-rose-300 border border-rose-500/30">
                      FAILURE
                    </span>
                  )}
                  <span className="ml-auto text-[11px] font-mono text-slate-500 truncate max-w-[240px]">
                    ID: {selected.correlation_id ?? '-'}
                  </span>
                </div>
                <p className="text-xs font-mono text-slate-200 break-all">{selected.url}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={openScenarioModal}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" /> Save as Scenario
                  </button>
                  <button
                    onClick={() => void handleExplain()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/30"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Explain
                  </button>
                  {selected.correlation_id && (
                    <button
                      onClick={() => void handleOpenTrace()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-200"
                    >
                      <GitBranch className="w-3.5 h-3.5" /> Trace
                    </button>
                  )}
                  <button
                    onClick={() => void handleExportCurl()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    <Terminal className="w-3.5 h-3.5" /> cURL
                  </button>
                  <button
                    onClick={() => void handleExportMarkdown()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    <FileText className="w-3.5 h-3.5" /> Bug Report
                  </button>
                  <button
                    onClick={() => void handleDeleteCapture(selected.id)}
                    className="ml-auto p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                    aria-label="Delete capture"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {replayBanner && (
                <div
                  className={`flex flex-wrap items-center gap-2 px-4 py-2.5 rounded-lg border text-xs font-mono ${
                    replayBanner.recovered
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : replayBanner.regressed
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                        : 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                  }`}
                >
                  <span>Replay result:</span>
                  <span>{replayBanner.previousStatus ?? 'ERR'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span>{replayBanner.newStatus ?? 'ERR'}</span>
                  <span className="font-semibold">
                    {replayBanner.recovered
                      ? 'RECOVERED'
                      : replayBanner.regressed
                        ? 'REGRESSED'
                        : 'UNCHANGED'}
                  </span>
                  <span className="ml-auto">
                    {replayBanner.durationDeltaMs >= 0
                      ? `+${replayBanner.durationDeltaMs}`
                      : replayBanner.durationDeltaMs}{' '}
                    ms delta
                  </span>
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2.5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  <input
                    value={replayBaseUrl}
                    onChange={(e) => setReplayBaseUrl(e.target.value)}
                    placeholder="Target Base URL override (optional)"
                    className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs font-mono text-white"
                  />
                  <input
                    value={replayHeadersText}
                    onChange={(e) => setReplayHeadersText(e.target.value)}
                    placeholder='Override headers JSON (e.g. {"Authorization":"Bearer ..."})'
                    className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs font-mono text-white"
                  />
                </div>
                <button
                  onClick={() => void handleReplay()}
                  disabled={replaying}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white"
                >
                  <Play className="w-3.5 h-3.5" />
                  {replaying ? 'Replaying...' : 'Replay Request Now'}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-300">
                    Request Headers (Redacted)
                  </h4>
                  <JsonViewer data={selected.request_headers} maxHeight="max-h-40" />
                  <h4 className="text-xs font-semibold text-slate-300 pt-1">
                    Request Body (Redacted)
                  </h4>
                  <JsonViewer data={selected.request_body} emptyLabel="No request body" />
                </div>
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-300">Response Body</h4>
                  <JsonViewer data={selected.response_body} emptyLabel="No response body" />
                  <h4 className="text-xs font-semibold text-slate-300 pt-1">Response Headers</h4>
                  <JsonViewer data={selected.response_headers} maxHeight="max-h-40" />
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {scenarioModalOpen && (
        <Modal title="Save Capture as Test Scenario" onClose={() => setScenarioModalOpen(false)}>
          <form onSubmit={(e) => void handleSaveScenario(e)} className="space-y-4">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Scenario Name</label>
              <input
                required
                value={scName}
                onChange={(e) => setScName(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Description</label>
              <input
                value={scDesc}
                onChange={(e) => setScDesc(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Ignored JSON Paths (comma-separated, supports *)
              </label>
              <input
                value={scIgnored}
                onChange={(e) => setScIgnored(e.target.value)}
                placeholder="orderId, correlationId, items.*.id"
                className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white"
              />
            </div>
            <AssertionBuilder rules={scRules} onChange={setScRules} />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setScenarioModalOpen(false)}
                className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingScenario}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                {savingScenario ? 'Saving...' : 'Create Scenario'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {curlModalOpen && (
        <Modal title="Import cURL Command" onClose={() => setCurlModalOpen(false)}>
          <form onSubmit={(e) => void handleImportCurl(e)} className="space-y-4">
            <textarea
              rows={6}
              required
              value={curlInput}
              onChange={(e) => setCurlInput(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-100"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCurlModalOpen(false)}
                className="px-4 py-2 rounded-lg text-xs text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={importingCurl}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                {importingCurl ? 'Parsing...' : 'Parse into Runner'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {exportModal && (
        <Modal title={exportModal.title} onClose={() => setExportModal(null)}>
          <div className="space-y-3">
            <div className="flex justify-end">
              <CopyButton text={exportModal.text} label="Copy to Clipboard" />
            </div>
            <pre className="rounded-lg bg-slate-950 border border-slate-800 p-4 text-xs font-mono text-slate-200 overflow-auto max-h-96 whitespace-pre-wrap">
              {exportModal.text}
            </pre>
          </div>
        </Modal>
      )}

      {traceModal && (
        <Modal title={`Correlation Trace: ${traceModal.rootCorrelationId}`} onClose={() => setTraceModal(null)}>
          <div className="space-y-4">
            <div className="flex items-center gap-4 text-xs text-slate-400 font-mono">
              <span>{traceModal.count} event(s)</span>
              <span>Total duration: {traceModal.totalDurationMs} ms</span>
            </div>
            <div className="space-y-2.5">
              {traceModal.events.map((ev) => {
                const dur = Number(ev.duration_ms ?? 0);
                const pctWidth = Math.max(4, Math.round((dur / maxTraceMs) * 100));
                const isReplay = String(ev.correlation_id ?? '').endsWith('-replay');
                return (
                  <div key={ev.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <MethodBadge method={ev.method} />
                      <StatusBadge status={ev.response_status} />
                      {isReplay && (
                        <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[10px] font-semibold">
                          REPLAY
                        </span>
                      )}
                      <span className="font-mono text-slate-200 truncate">{ev.url}</span>
                      <span className="ml-auto font-mono text-slate-400">{dur} ms</span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-slate-900 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${ev.is_failure ? 'bg-rose-500' : 'bg-emerald-500'}`}
                        style={{ width: `${pctWidth}%` }}
                      />
                    </div>
                    <p className="text-[10px] font-mono text-slate-500">
                      {new Date(ev.created_at).toLocaleString()} | {ev.correlation_id}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </Modal>
      )}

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