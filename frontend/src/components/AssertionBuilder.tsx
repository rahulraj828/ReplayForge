import { Plus, Trash2 } from 'lucide-react';
import type { AssertionRule, AssertionType } from '../types';

const RULE_OPTIONS: Array<{ value: AssertionType; label: string }> = [
  { value: 'status', label: 'HTTP Status Equals' },
  { value: 'status_range', label: 'HTTP Status Range' },
  { value: 'has_field', label: 'JSON Field Exists' },
  { value: 'field_equals', label: 'JSON Field Equals' },
  { value: 'field_type', label: 'JSON Field Type' },
  { value: 'field_contains', label: 'JSON Field Contains' },
  { value: 'max_latency_ms', label: 'Max Latency (ms)' },
];

const DATA_TYPES = ['string', 'number', 'boolean', 'object', 'array', 'null'];

function needsPath(type: AssertionType): boolean {
  return ['has_field', 'field_equals', 'field_type', 'field_contains'].includes(type);
}

function smartParse(raw: string): unknown {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(raw.trim())) return Number(raw.trim());
  if ((raw.startsWith('{') && raw.endsWith('}')) || (raw.startsWith('[') && raw.endsWith(']'))) {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

function displayExpected(val: unknown): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'string') return val;
  return JSON.stringify(val);
}

export function AssertionBuilder({
  rules,
  onChange,
}: {
  rules: AssertionRule[];
  onChange: (next: AssertionRule[]) => void;
}) {
  function addRule() {
    onChange([...rules, { type: 'has_field', path: '' }]);
  }

  function removeRule(index: number) {
    onChange(rules.filter((_, i) => i !== index));
  }

  function updateType(index: number, nextType: AssertionType) {
    const next = [...rules];
    if (nextType === 'status') next[index] = { type: nextType, expected: 200 };
    else if (nextType === 'status_range') next[index] = { type: nextType, expected: { min: 200, max: 299 } };
    else if (nextType === 'has_field') next[index] = { type: nextType, path: '' };
    else if (nextType === 'field_type') next[index] = { type: nextType, path: '', expected: 'string' };
    else if (nextType === 'max_latency_ms') next[index] = { type: nextType, expected: 500 };
    else next[index] = { type: nextType, path: '', expected: '' };
    onChange(next);
  }

  function patchRule(index: number, patch: Partial<AssertionRule>) {
    const next = [...rules];
    next[index] = { ...next[index], ...patch };
    onChange(next);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-slate-300">Assertions</label>
        <button
          type="button"
          onClick={addRule}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30 border border-indigo-500/30 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" /> Add Rule
        </button>
      </div>

      {rules.length === 0 ? (
        <p className="text-xs text-slate-500 italic bg-slate-950/60 border border-slate-800 rounded-lg p-3">
          No rules configured. Defaults to checking HTTP status &lt; 400.
        </p>
      ) : (
        <div className="space-y-2">
          {rules.map((rule, idx) => {
            const range = (rule.expected ?? { min: 200, max: 299 }) as {
              min?: number;
              max?: number;
            };
            return (
              <div
                key={idx}
                className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-slate-950 border border-slate-800"
              >
                <select
                  value={rule.type}
                  onChange={(e) => updateType(idx, e.target.value as AssertionType)}
                  className="rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500"
                >
                  {RULE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                {needsPath(rule.type) && (
                  <input
                    type="text"
                    value={rule.path ?? ''}
                    onChange={(e) => patchRule(idx, { path: e.target.value })}
                    placeholder="path (e.g. totalPrice)"
                    className="flex-1 min-w-[130px] rounded-md bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                )}

                {rule.type === 'status' && (
                  <input
                    type="number"
                    value={Number(rule.expected ?? 200)}
                    onChange={(e) => patchRule(idx, { expected: Number(e.target.value) })}
                    className="w-24 rounded-md bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100"
                  />
                )}

                {rule.type === 'max_latency_ms' && (
                  <input
                    type="number"
                    value={Number(rule.expected ?? 500)}
                    onChange={(e) => patchRule(idx, { expected: Number(e.target.value) })}
                    placeholder="ms"
                    className="w-28 rounded-md bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100"
                  />
                )}

                {rule.type === 'status_range' && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      value={Number(range.min ?? 200)}
                      onChange={(e) =>
                        patchRule(idx, {
                          expected: { min: Number(e.target.value), max: Number(range.max ?? 299) },
                        })
                      }
                      className="w-20 rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs font-mono text-slate-100"
                    />
                    <span className="text-xs text-slate-500">to</span>
                    <input
                      type="number"
                      value={Number(range.max ?? 299)}
                      onChange={(e) =>
                        patchRule(idx, {
                          expected: { min: Number(range.min ?? 200), max: Number(e.target.value) },
                        })
                      }
                      className="w-20 rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs font-mono text-slate-100"
                    />
                  </div>
                )}

                {rule.type === 'field_type' && (
                  <select
                    value={String(rule.expected ?? 'string')}
                    onChange={(e) => patchRule(idx, { expected: e.target.value })}
                    className="rounded-md bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs font-mono text-slate-100"
                  >
                    {DATA_TYPES.map((dt) => (
                      <option key={dt} value={dt}>
                        {dt}
                      </option>
                    ))}
                  </select>
                )}

                {(rule.type === 'field_equals' || rule.type === 'field_contains') && (
                  <input
                    type="text"
                    value={displayExpected(rule.expected)}
                    onChange={(e) => patchRule(idx, { expected: smartParse(e.target.value) })}
                    placeholder="expected value"
                    className="flex-1 min-w-[130px] rounded-md bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                )}

                <button
                  type="button"
                  onClick={() => removeRule(idx)}
                  className="p-1.5 rounded-md text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                  aria-label="Remove assertion"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
