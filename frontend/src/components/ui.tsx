import type { ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Minus,
  Plus,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import type { AssertionResult, DiffSummary } from '../types';

export function MethodBadge({ method }: { method: string }) {
  const m = method.toUpperCase();
  const styles: Record<string, string> = {
    GET: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    POST: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    PUT: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    PATCH: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    DELETE: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${
        styles[m] ?? 'bg-slate-700/40 text-slate-300 border-slate-600'
      }`}
    >
      {m}
    </span>
  );
}

export function StatusBadge({ status }: { status: number | null }) {
  if (status === null || status === undefined) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/30">
        ERR
      </span>
    );
  }
  const color =
    status < 300
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : status < 400
        ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
        : status < 500
          ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
          : 'bg-rose-500/20 text-rose-300 border-rose-500/40';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-mono font-semibold border ${color}`}>
      {status}
    </span>
  );
}

export function RunStatusBadge({ status }: { status: 'PASSED' | 'FAILED' | 'ERROR' | null | undefined }) {
  if (!status) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-800 text-slate-400 border border-slate-700">
        Not run
      </span>
    );
  }
  if (status === 'PASSED') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
        <CheckCircle2 className="w-3 h-3" /> PASSED
      </span>
    );
  }
  if (status === 'FAILED') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30">
        <XCircle className="w-3 h-3" /> FAILED
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
      <AlertTriangle className="w-3 h-3" /> ERROR
    </span>
  );
}

export function JsonViewer({
  data,
  emptyLabel = 'No payload',
  maxHeight = 'max-h-72',
}: {
  data: unknown;
  emptyLabel?: string;
  maxHeight?: string;
}) {
  if (data === null || data === undefined) {
    return (
      <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs text-slate-500 italic">
        {emptyLabel}
      </div>
    );
  }

  const lines = JSON.stringify(data, null, 2).split('\n');
  return (
    <pre
      className={`rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs font-mono leading-relaxed overflow-auto ${maxHeight}`}
    >
      {lines.map((line, i) => {
        const isRedacted = line.includes('[REDACTED]');
        return (
          <div
            key={i}
            className={
              isRedacted
                ? 'bg-amber-500/10 text-amber-300 -mx-3 px-3 border-l-2 border-amber-400'
                : 'text-slate-200'
            }
          >
            {line}
          </div>
        );
      })}
    </pre>
  );
}

function formatCompact(val: unknown): string {
  if (val === undefined) return 'undefined';
  return JSON.stringify(val);
}

export function DiffViewer({ diff }: { diff: DiffSummary | null }) {
  if (!diff || diff.baselineSource === 'none') {
    return (
      <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs text-slate-400">
        First execution recorded as baseline. Run this scenario again to inspect response diffs.
      </div>
    );
  }

  const sourceLabel =
    diff.baselineSource === 'source_capture' ? 'Source Capture' : 'Previous Run';

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
        <span>Compared against:</span>
        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-medium">
          {sourceLabel}
        </span>
        {diff.statusChanged && (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-mono">
            HTTP {diff.baselineStatus ?? 'ERR'} -&gt; {diff.newStatus ?? 'ERR'}
          </span>
        )}
        <span className="ml-auto font-mono">
          {diff.totalChanges} field change{diff.totalChanges === 1 ? '' : 's'}
        </span>
      </div>

      {!diff.hasChanges ? (
        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-3 text-xs text-emerald-300">
          Response payload matches baseline identically.
        </div>
      ) : (
        <div className="rounded-lg bg-slate-950 border border-slate-800 divide-y divide-slate-800/80 overflow-hidden">
          {diff.added.map((item) => (
            <div
              key={`add-${item.path}`}
              className="flex items-start gap-2 px-3 py-2 text-xs font-mono bg-emerald-500/5"
            >
              <Plus className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
              <span className="text-emerald-300 font-semibold shrink-0">{item.path}</span>
              <span className="text-emerald-200 break-all">{formatCompact(item.value)}</span>
            </div>
          ))}
          {diff.removed.map((item) => (
            <div
              key={`rem-${item.path}`}
              className="flex items-start gap-2 px-3 py-2 text-xs font-mono bg-rose-500/5"
            >
              <Minus className="w-3.5 h-3.5 text-rose-400 mt-0.5 shrink-0" />
              <span className="text-rose-300 font-semibold shrink-0">{item.path}</span>
              <span className="text-rose-200/80 line-through break-all">
                {formatCompact(item.value)}
              </span>
            </div>
          ))}
          {diff.changed.map((item) => (
            <div
              key={`chg-${item.path}`}
              className="flex items-start gap-2 px-3 py-2 text-xs font-mono bg-amber-500/5"
            >
              <RefreshCw className="w-3.5 h-3.5 text-amber-400 mt-0.5 shrink-0" />
              <span className="text-amber-300 font-semibold shrink-0">{item.path}</span>
              <span className="text-rose-300/80 line-through break-all">
                {formatCompact(item.before)}
              </span>
              <span className="text-slate-500">-&gt;</span>
              <span className="text-emerald-300 break-all">
                {formatCompact(item.after)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AssertionList({ results }: { results: AssertionResult[] }) {
  if (!results || results.length === 0) {
    return <p className="text-xs text-slate-500 italic">No assertions evaluated.</p>;
  }
  return (
    <div className="space-y-1.5">
      {results.map((r, i) => (
        <div
          key={`${r.type}-${r.path ?? i}`}
          className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs ${
            r.passed
              ? 'bg-emerald-500/5 border-emerald-500/20'
              : 'bg-rose-500/10 border-rose-500/30'
          }`}
        >
          {r.passed ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold text-slate-200">{r.type}</span>
              {r.path && (
                <span className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-[11px] text-sky-300">
                  {r.path}
                </span>
              )}
            </div>
            <p className={r.passed ? 'text-slate-300 mt-0.5' : 'text-rose-200 mt-0.5'}>
              {r.message}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <h3 className="text-base font-semibold text-white">{title}</h3>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
