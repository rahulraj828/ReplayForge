export interface DiffAdded {
  path: string;
  value: unknown;
}

export interface DiffRemoved {
  path: string;
  value: unknown;
}

export interface DiffChanged {
  path: string;
  before: unknown;
  after: unknown;
}

export interface JsonDiffResult {
  hasChanges: boolean;
  totalChanges: number;
  added: DiffAdded[];
  removed: DiffRemoved[];
  changed: DiffChanged[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function joinPath(base: string, key: string | number): string {
  if (typeof key === 'number') return `${base}[${key}]`;
  return base ? `${base}.${key}` : key;
}

function walkDiff(
  before: unknown,
  after: unknown,
  path: string,
  out: { added: DiffAdded[]; removed: DiffRemoved[]; changed: DiffChanged[] }
): void {
  if (Object.is(before, after)) return;

  if (Array.isArray(before) && Array.isArray(after)) {
    const maxLen = Math.max(before.length, after.length);
    for (let i = 0; i < maxLen; i++) {
      const nextPath = joinPath(path, i);
      if (i >= before.length) {
        out.added.push({ path: nextPath, value: after[i] });
      } else if (i >= after.length) {
        out.removed.push({ path: nextPath, value: before[i] });
      } else {
        walkDiff(before[i], after[i], nextPath, out);
      }
    }
    return;
  }

  if (isPlainObject(before) && isPlainObject(after)) {
    const allKeys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of allKeys) {
      const nextPath = joinPath(path, key);
      const inBefore = Object.prototype.hasOwnProperty.call(before, key);
      const inAfter = Object.prototype.hasOwnProperty.call(after, key);
      if (!inBefore && inAfter) {
        out.added.push({ path: nextPath, value: after[key] });
      } else if (inBefore && !inAfter) {
        out.removed.push({ path: nextPath, value: before[key] });
      } else {
        walkDiff(before[key], after[key], nextPath, out);
      }
    }
    return;
  }

  out.changed.push({ path: path || '$root', before, after });
}

export function computeJsonDiff(baseline: unknown, current: unknown): JsonDiffResult {
  const out = {
    added: [] as DiffAdded[],
    removed: [] as DiffRemoved[],
    changed: [] as DiffChanged[],
  };
  walkDiff(baseline, current, '', out);
  const totalChanges = out.added.length + out.removed.length + out.changed.length;
  return {
    hasChanges: totalChanges > 0,
    totalChanges,
    ...out,
  };
}
