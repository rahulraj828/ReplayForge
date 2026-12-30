export interface LatencyStats {
  count: number;
  min: number;
  max: number;
  avg: number;
  p50: number;
  p95: number;
  p99: number;
}

export type FlakinessLabel = 'STABLE_PASS' | 'FLAKY' | 'STABLE_FAIL' | 'NO_DATA';

export function computePercentiles(values: number[]): LatencyStats {
  const clean = values.filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
  if (clean.length === 0) {
    return { count: 0, min: 0, max: 0, avg: 0, p50: 0, p95: 0, p99: 0 };
  }
  const pick = (pct: number): number => {
    const idx = Math.ceil((pct / 100) * clean.length) - 1;
    return Math.round(clean[Math.min(Math.max(idx, 0), clean.length - 1)]);
  };
  const sum = clean.reduce((acc, n) => acc + n, 0);
  return {
    count: clean.length,
    min: Math.round(clean[0]),
    max: Math.round(clean[clean.length - 1]),
    avg: Math.round(sum / clean.length),
    p50: pick(50),
    p95: pick(95),
    p99: pick(99),
  };
}

export function classifyFlakiness(passCount: number, totalCount: number): FlakinessLabel {
  if (totalCount <= 0) return 'NO_DATA';
  if (passCount === totalCount) return 'STABLE_PASS';
  if (passCount === 0) return 'STABLE_FAIL';
  return 'FLAKY';
}