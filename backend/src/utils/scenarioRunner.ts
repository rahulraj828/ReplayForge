import { pool } from '../config/db';
import { executeHttpRequest, toJsonbParam } from './httpExecutor';
import { redactSensitiveData, stripRedactedHeaders } from './redactor';
import { AssertionRule, evaluateAssertions } from './assertions';
import { computeJsonDiff } from './jsonDiff';
import { dispatchWebhookAlerts } from './alerts';
import { resolveEnvironment } from '../routes/environments.routes';

export interface RunOptions {
  targetBaseUrl?: string;
  environmentId?: string;
  overrideHeaders?: Record<string, string>;
  timeoutMs?: number;
  skipAlerts?: boolean;
}

export async function runScenarioRow(scenario: Record<string, unknown>, opts: RunOptions = {}) {
  let effectiveBaseUrl = opts.targetBaseUrl;
  let envHeaders: Record<string, string> = {};

  if (opts.environmentId) {
    const env = await resolveEnvironment(opts.environmentId);
    if (!env) throw new Error('Referenced environment not found');
    effectiveBaseUrl = effectiveBaseUrl || env.baseUrl;
    envHeaders = env.headers;
  }

  let targetUrl = String(scenario.url);
  if (effectiveBaseUrl) {
    const parsed = new URL(targetUrl);
    const baseClean = effectiveBaseUrl.trim().replace(/\/+$/, '');
    targetUrl = `${baseClean}${parsed.pathname}${parsed.search}`;
  }

  const baseHeaders = stripRedactedHeaders(scenario.request_headers as Record<string, unknown> | null);
  const mergedHeaders: Record<string, string> = {
    ...baseHeaders,
    ...envHeaders,
    ...(opts.overrideHeaders ?? {}),
  };

  const exec = await executeHttpRequest({
    method: String(scenario.method),
    url: targetUrl,
    headers: mergedHeaders,
    body: scenario.request_body,
    timeoutMs: opts.timeoutMs ?? 5000,
  });

  const redactedBody = redactSensitiveData(exec.responseBody);

  const prevRun = await pool.query(
    `SELECT status, actual_status, actual_body
     FROM test_runs
     WHERE scenario_id = $1
     ORDER BY executed_at DESC
     LIMIT 1`,
    [scenario.id]
  );
  const previousStatusLabel = prevRun.rows.length > 0 ? String(prevRun.rows[0].status) : null;

  let baselineSource: 'golden_baseline' | 'previous_run' | 'source_capture' | 'none' = 'none';
  let baselineStatus: number | null = null;
  let baselineBody: unknown = null;

  if (
    scenario.baseline_run_id ||
    (scenario.baseline_body !== null && scenario.baseline_body !== undefined)
  ) {
    baselineSource = 'golden_baseline';
    baselineStatus = (scenario.baseline_status as number | null) ?? null;
    baselineBody = scenario.baseline_body;
  } else if (prevRun.rows.length > 0) {
    baselineSource = 'previous_run';
    baselineStatus = prevRun.rows[0].actual_status;
    baselineBody = prevRun.rows[0].actual_body;
  } else if (scenario.source_capture_id) {
    const cap = await pool.query(
      'SELECT response_status, response_body FROM captured_requests WHERE id = $1',
      [scenario.source_capture_id]
    );
    if (cap.rows.length > 0) {
      baselineSource = 'source_capture';
      baselineStatus = cap.rows[0].response_status;
      baselineBody = cap.rows[0].response_body;
    }
  }

  const ignoredPaths = Array.isArray(scenario.ignored_paths)
    ? scenario.ignored_paths.map(String)
    : [];

  const diffCore =
    baselineSource === 'none'
      ? { hasChanges: false, totalChanges: 0, ignoredPaths, added: [], removed: [], changed: [] }
      : computeJsonDiff(baselineBody, redactedBody, ignoredPaths);

  const diffSummary = {
    baselineSource,
    baselineStatus,
    newStatus: exec.responseStatus,
    statusChanged: baselineSource !== 'none' && baselineStatus !== exec.responseStatus,
    ...diffCore,
  };

  const rawAssertions = Array.isArray(scenario.assertions)
    ? (scenario.assertions as AssertionRule[])
    : [];
  const assertionResults = evaluateAssertions(
    rawAssertions,
    exec.responseStatus,
    redactedBody,
    exec.durationMs
  );

  const allPassed = assertionResults.every((r) => r.passed);
  const runStatus = exec.responseStatus === null ? 'ERROR' : allPassed ? 'PASSED' : 'FAILED';

  const savedRun = await pool.query(
    `INSERT INTO test_runs (
       scenario_id, status, actual_status, actual_body,
       duration_ms, assertion_results, diff_summary
     )
     VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb, $7::jsonb)
     RETURNING *`,
    [
      scenario.id,
      runStatus,
      exec.responseStatus,
      toJsonbParam(redactedBody),
      exec.durationMs,
      toJsonbParam(assertionResults) ?? '[]',
      toJsonbParam(diffSummary),
    ]
  );

  if (!opts.skipAlerts && previousStatusLabel === 'PASSED' && runStatus !== 'PASSED') {
    void dispatchWebhookAlerts({
      scenarioName: String(scenario.name),
      method: String(scenario.method),
      url: targetUrl,
      previousStatus: previousStatusLabel,
      newStatus: runStatus,
      httpStatus: exec.responseStatus,
      durationMs: exec.durationMs,
      failedAssertions: assertionResults.filter((a) => !a.passed).map((a) => a.message),
    });
  }

  return savedRun.rows[0];
}