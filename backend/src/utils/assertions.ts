export type AssertionType =
  | 'status'
  | 'status_range'
  | 'has_field'
  | 'field_equals'
  | 'field_type'
  | 'field_contains'
  | 'max_latency_ms';

export interface AssertionRule {
  type: AssertionType;
  path?: string;
  expected?: unknown;
}

export interface AssertionResult {
  type: string;
  path?: string;
  expected?: unknown;
  actual: unknown;
  passed: boolean;
  message: string;
}

export const VALID_ASSERTION_TYPES = new Set<AssertionType>([
  'status',
  'status_range',
  'has_field',
  'field_equals',
  'field_type',
  'field_contains',
  'max_latency_ms',
]);

export function normalizeAssertions(raw: unknown): {
  assertions: AssertionRule[];
  invalidCount: number;
} {
  if (!Array.isArray(raw)) return { assertions: [], invalidCount: 0 };

  const assertions: AssertionRule[] = [];
  let invalidCount = 0;

  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      invalidCount += 1;
      continue;
    }
    const obj = item as Record<string, unknown>;
    const type = String(obj.type ?? '').trim() as AssertionType;
    if (!VALID_ASSERTION_TYPES.has(type)) {
      invalidCount += 1;
      continue;
    }
    assertions.push({
      type,
      path:
        obj.path !== undefined && obj.path !== null && String(obj.path).trim() !== ''
          ? String(obj.path).trim()
          : undefined,
      expected: obj.expected,
    });
  }

  return { assertions, invalidCount };
}

export function getByPath(root: unknown, path?: string): { exists: boolean; value: unknown } {
  if (!path) return { exists: false, value: undefined };

  const segments = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter((s) => s.length > 0);

  let current: unknown = root;
  for (const seg of segments) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return { exists: false, value: undefined };
    }
    if (Array.isArray(current)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) {
        return { exists: false, value: undefined };
      }
      current = current[idx];
    } else {
      const record = current as Record<string, unknown>;
      if (!Object.prototype.hasOwnProperty.call(record, seg)) {
        return { exists: false, value: undefined };
      }
      current = record[seg];
    }
  }

  return { exists: true, value: current };
}

function valueType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, idx) => deepEqual(item, b[idx]));
  }

  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  return keysA.every(
    (k) => Object.prototype.hasOwnProperty.call(objB, k) && deepEqual(objA[k], objB[k])
  );
}

export function evaluateAssertions(
  assertions: AssertionRule[],
  actualStatus: number | null,
  actualBody: unknown,
  durationMs: number
): AssertionResult[] {
  if (assertions.length === 0) {
    const passed = actualStatus !== null && actualStatus < 400;
    return [
      {
        type: 'status_ok',
        expected: '2xx/3xx',
        actual: actualStatus,
        passed,
        message: passed
          ? `HTTP status ${actualStatus} is healthy`
          : `Expected 2xx/3xx status but got ${actualStatus ?? 'NO_RESPONSE'}`,
      },
    ];
  }

  return assertions.map((rule): AssertionResult => {
    switch (rule.type) {
      case 'status': {
        const expected = Number(rule.expected);
        const passed = actualStatus === expected;
        return {
          type: rule.type,
          expected,
          actual: actualStatus,
          passed,
          message: passed
            ? `Status matched ${expected}`
            : `Expected status ${expected}, got ${actualStatus ?? 'NO_RESPONSE'}`,
        };
      }

      case 'status_range': {
        const range = (rule.expected ?? {}) as { min?: unknown; max?: unknown };
        const min = Number(range.min ?? 200);
        const max = Number(range.max ?? 299);
        const passed = actualStatus !== null && actualStatus >= min && actualStatus <= max;
        return {
          type: rule.type,
          expected: { min, max },
          actual: actualStatus,
          passed,
          message: passed
            ? `Status ${actualStatus} is within ${min}-${max}`
            : `Expected status in ${min}-${max}, got ${actualStatus ?? 'NO_RESPONSE'}`,
        };
      }

      case 'has_field': {
        const found = getByPath(actualBody, rule.path);
        return {
          type: rule.type,
          path: rule.path,
          expected: 'exists',
          actual: found.exists ? found.value : undefined,
          passed: found.exists,
          message: found.exists
            ? `Field '${rule.path}' is present`
            : `Field '${rule.path}' is missing from response`,
        };
      }

      case 'field_equals': {
        const found = getByPath(actualBody, rule.path);
        const passed = found.exists && deepEqual(found.value, rule.expected);
        return {
          type: rule.type,
          path: rule.path,
          expected: rule.expected,
          actual: found.exists ? found.value : undefined,
          passed,
          message: passed
            ? `Field '${rule.path}' equals ${JSON.stringify(rule.expected)}`
            : `Field '${rule.path}' expected ${JSON.stringify(rule.expected)}, got ${found.exists ? JSON.stringify(found.value) : 'MISSING'}`,
        };
      }

      case 'field_type': {
        const found = getByPath(actualBody, rule.path);
        const actualType = found.exists ? valueType(found.value) : 'missing';
        const expectedType = String(rule.expected ?? '');
        const passed = found.exists && actualType === expectedType;
        return {
          type: rule.type,
          path: rule.path,
          expected: expectedType,
          actual: actualType,
          passed,
          message: passed
            ? `Field '${rule.path}' has type '${expectedType}'`
            : `Field '${rule.path}' expected type '${expectedType}', got '${actualType}'`,
        };
      }

      case 'field_contains': {
        const found = getByPath(actualBody, rule.path);
        let passed = false;
        if (found.exists && typeof found.value === 'string') {
          passed = found.value.toLowerCase().includes(String(rule.expected ?? '').toLowerCase());
        } else if (found.exists && Array.isArray(found.value)) {
          passed = found.value.some((el) => deepEqual(el, rule.expected));
        }
        return {
          type: rule.type,
          path: rule.path,
          expected: rule.expected,
          actual: found.exists ? found.value : undefined,
          passed,
          message: passed
            ? `Field '${rule.path}' contains ${JSON.stringify(rule.expected)}`
            : `Field '${rule.path}' does not contain ${JSON.stringify(rule.expected)}`,
        };
      }

      case 'max_latency_ms': {
        const maxMs = Number(rule.expected);
        const passed = Number.isFinite(maxMs) && durationMs <= maxMs;
        return {
          type: rule.type,
          expected: maxMs,
          actual: durationMs,
          passed,
          message: passed
            ? `Latency ${durationMs}ms <= ${maxMs}ms`
            : `Latency ${durationMs}ms exceeded limit ${maxMs}ms`,
        };
      }
    }
  });
}
