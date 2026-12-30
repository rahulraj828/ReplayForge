import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import {
  ALLOWED_METHODS,
  executeHttpRequest,
  getParam,
  isValidHttpUrl,
  toJsonbParam,
} from '../utils/httpExecutor';
import { redactSensitiveData, stripRedactedHeaders } from '../utils/redactor';
import {
  AssertionRule,
  evaluateAssertions,
  normalizeAssertions,
} from '../utils/assertions';
import { computeJsonDiff } from '../utils/jsonDiff';

const router = Router();

function isInvalidUuid(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '22P02'
  );
}

function toStringRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value !== undefined && value !== null) {
      out[key] = String(value);
    }
  }
  return out;
}

interface RunOptions {
  targetBaseUrl?: string;
  overrideHeaders?: Record<string, string>;
  timeoutMs?: number;
}

async function runScenarioRow(scenario: Record<string, unknown>, opts: RunOptions = {}) {
  let targetUrl = String(scenario.url);
  if (opts.targetBaseUrl) {
    const parsed = new URL(targetUrl);
    const baseClean = opts.targetBaseUrl.trim().replace(/\/+$/, '');
    targetUrl = `${baseClean}${parsed.pathname}${parsed.search}`;
  }

  const baseHeaders = stripRedactedHeaders(
    scenario.request_headers as Record<string, unknown> | null
  );
  const mergedHeaders: Record<string, string> = {
    ...baseHeaders,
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
    `SELECT actual_status, actual_body
     FROM test_runs
     WHERE scenario_id = $1
     ORDER BY executed_at DESC
     LIMIT 1`,
    [scenario.id]
  );

  let baselineSource: 'previous_run' | 'source_capture' | 'none' = 'none';
  let baselineStatus: number | null = null;
  let baselineBody: unknown = null;

  if (prevRun.rows.length > 0) {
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

  const diffCore =
    baselineSource === 'none'
      ? { hasChanges: false, totalChanges: 0, added: [], removed: [], changed: [] }
      : computeJsonDiff(baselineBody, redactedBody);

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
  const runStatus =
    exec.responseStatus === null ? 'ERROR' : allPassed ? 'PASSED' : 'FAILED';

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

  return savedRun.rows[0];
}

router.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT
         s.*,
         lr.id AS last_run_id,
         lr.status AS last_run_status,
         lr.actual_status AS last_run_actual_status,
         lr.duration_ms AS last_run_duration_ms,
         lr.executed_at AS last_run_at,
         lr.diff_summary AS last_run_diff_summary,
         COALESCE(rc.run_count, 0)::int AS run_count
       FROM test_scenarios s
       LEFT JOIN LATERAL (
         SELECT id, status, actual_status, duration_ms, executed_at, diff_summary
         FROM test_runs
         WHERE scenario_id = s.id
         ORDER BY executed_at DESC
         LIMIT 1
       ) lr ON TRUE
       LEFT JOIN (
         SELECT scenario_id, COUNT(*) AS run_count
         FROM test_runs
         GROUP BY scenario_id
       ) rc ON rc.scenario_id = s.id
       ORDER BY s.created_at DESC`
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to fetch scenarios',
    });
  }
});

router.post('/run-all', async (req: Request, res: Response): Promise<void> => {
  try {
    const ids = Array.isArray(req.body?.scenarioIds)
      ? req.body.scenarioIds.map(String)
      : null;

    const queryResult =
      ids && ids.length > 0
        ? await pool.query(
            'SELECT * FROM test_scenarios WHERE id = ANY($1::uuid[]) ORDER BY created_at ASC',
            [ids]
          )
        : await pool.query('SELECT * FROM test_scenarios ORDER BY created_at ASC');

    const scenarios = queryResult.rows;
    const opts: RunOptions = {
      targetBaseUrl: req.body?.targetBaseUrl ? String(req.body.targetBaseUrl) : undefined,
      overrideHeaders: toStringRecord(req.body?.overrideHeaders),
      timeoutMs: req.body?.timeoutMs ? Number(req.body.timeoutMs) : undefined,
    };

    if (opts.targetBaseUrl && !isValidHttpUrl(opts.targetBaseUrl)) {
      res.status(400).json({ error: 'targetBaseUrl must start with http:// or https://' });
      return;
    }

    const suiteStart = performance.now();
    const results = [];
    let passed = 0;
    let failed = 0;
    let error = 0;

    for (const scenario of scenarios) {
      const run = await runScenarioRow(scenario, opts);
      if (run.status === 'PASSED') passed += 1;
      else if (run.status === 'FAILED') failed += 1;
      else error += 1;

      results.push({
        scenarioId: scenario.id,
        scenarioName: scenario.name,
        run,
      });
    }

    res.json({
      total: scenarios.length,
      passed,
      failed,
      error,
      totalDurationMs: Math.round(performance.now() - suiteStart),
      executedAt: new Date().toISOString(),
      results,
    });
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid scenarioIds UUID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to run regression suite',
    });
  }
});

router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const scenarioResult = await pool.query('SELECT * FROM test_scenarios WHERE id = $1', [id]);
    if (scenarioResult.rows.length === 0) {
      res.status(404).json({ error: 'Test scenario not found' });
      return;
    }
    const runsResult = await pool.query(
      'SELECT * FROM test_runs WHERE scenario_id = $1 ORDER BY executed_at DESC LIMIT 20',
      [id]
    );
    res.json({
      ...scenarioResult.rows[0],
      runs: runsResult.rows,
    });
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid scenario ID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to fetch scenario',
    });
  }
});

router.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const sourceCaptureId = req.body?.sourceCaptureId
      ? String(req.body.sourceCaptureId)
      : null;

    let method = req.body?.method ? String(req.body.method).toUpperCase() : '';
    let url = req.body?.url ? String(req.body.url).trim() : '';
    let headers: unknown = req.body?.requestHeaders ?? req.body?.headers ?? {};
    let body: unknown = req.body?.requestBody ?? req.body?.body ?? null;
    let sourceStatus: number | null = null;

    if (sourceCaptureId) {
      const capResult = await pool.query(
        'SELECT * FROM captured_requests WHERE id = $1',
        [sourceCaptureId]
      );
      if (capResult.rows.length === 0) {
        res.status(404).json({ error: 'Source capture not found' });
        return;
      }
      const cap = capResult.rows[0];
      method = method || String(cap.method).toUpperCase();
      url = url || String(cap.url);
      headers = req.body?.requestHeaders ?? req.body?.headers ?? cap.request_headers ?? {};
      body = req.body?.requestBody ?? req.body?.body ?? cap.request_body ?? null;
      sourceStatus = cap.response_status;
    }

    const name = String(req.body?.name ?? '').trim();
    const description = req.body?.description ? String(req.body.description).trim() : null;

    if (!name) {
      res.status(400).json({ error: 'Scenario name is required' });
      return;
    }
    if (!ALLOWED_METHODS.has(method)) {
      res.status(400).json({ error: `Unsupported HTTP method: ${method || '(empty)'}` });
      return;
    }
    if (!isValidHttpUrl(url)) {
      res.status(400).json({ error: 'URL must start with http:// or https://' });
      return;
    }

    let finalAssertions: AssertionRule[] = [];
    if (req.body?.assertions !== undefined) {
      const parsed = normalizeAssertions(req.body.assertions);
      if (parsed.invalidCount > 0) {
        res.status(400).json({
          error: 'One or more assertions have an invalid type',
          allowedTypes: [
            'status',
            'status_range',
            'has_field',
            'field_equals',
            'field_type',
            'field_contains',
            'max_latency_ms',
          ],
        });
        return;
      }
      finalAssertions = parsed.assertions;
    } else if (sourceCaptureId) {
      const expectedStatus = sourceStatus && sourceStatus < 400 ? sourceStatus : 200;
      finalAssertions = [{ type: 'status', expected: expectedStatus }];
    }

    const redactedHeaders = redactSensitiveData(headers);
    const redactedBody = redactSensitiveData(body);

    const saved = await pool.query(
      `INSERT INTO test_scenarios (
         name, description, source_capture_id, method, url,
         request_headers, request_body, assertions
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb)
       RETURNING *`,
      [
        name,
        description,
        sourceCaptureId,
        method,
        url,
        toJsonbParam(redactedHeaders) ?? '{}',
        toJsonbParam(redactedBody),
        toJsonbParam(finalAssertions) ?? '[]',
      ]
    );

    res.status(201).json(saved.rows[0]);
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid sourceCaptureId UUID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to create scenario',
    });
  }
});

router.put('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const existing = await pool.query('SELECT * FROM test_scenarios WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      res.status(404).json({ error: 'Test scenario not found' });
      return;
    }

    const current = existing.rows[0];
    const name = req.body?.name !== undefined ? String(req.body.name).trim() : current.name;
    const description =
      req.body?.description !== undefined ? req.body.description : current.description;
    const method =
      req.body?.method !== undefined ? String(req.body.method).toUpperCase() : current.method;
    const url = req.body?.url !== undefined ? String(req.body.url).trim() : current.url;
    const headers =
      req.body?.requestHeaders !== undefined || req.body?.headers !== undefined
        ? redactSensitiveData(req.body.requestHeaders ?? req.body.headers)
        : current.request_headers;
    const body =
      req.body?.requestBody !== undefined || req.body?.body !== undefined
        ? redactSensitiveData(req.body.requestBody ?? req.body.body)
        : current.request_body;

    if (!ALLOWED_METHODS.has(method)) {
      res.status(400).json({ error: `Unsupported HTTP method: ${method}` });
      return;
    }
    if (!isValidHttpUrl(url)) {
      res.status(400).json({ error: 'URL must start with http:// or https://' });
      return;
    }

    let assertions = current.assertions;
    if (req.body?.assertions !== undefined) {
      const parsed = normalizeAssertions(req.body.assertions);
      if (parsed.invalidCount > 0) {
        res.status(400).json({ error: 'One or more assertions have an invalid type' });
        return;
      }
      assertions = parsed.assertions;
    }

    const updated = await pool.query(
      `UPDATE test_scenarios
       SET name = $1, description = $2, method = $3, url = $4,
           request_headers = $5::jsonb, request_body = $6::jsonb, assertions = $7::jsonb
       WHERE id = $8
       RETURNING *`,
      [
        name,
        description,
        method,
        url,
        toJsonbParam(headers) ?? '{}',
        toJsonbParam(body),
        toJsonbParam(assertions) ?? '[]',
        id,
      ]
    );

    res.json(updated.rows[0]);
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid scenario ID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to update scenario',
    });
  }
});

router.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const result = await pool.query(
      'DELETE FROM test_scenarios WHERE id = $1 RETURNING id',
      [id]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Test scenario not found' });
      return;
    }
    res.json({ deleted: true, id: result.rows[0].id });
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid scenario ID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to delete scenario',
    });
  }
});

router.post('/:id/run', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const scenarioResult = await pool.query('SELECT * FROM test_scenarios WHERE id = $1', [id]);
    if (scenarioResult.rows.length === 0) {
      res.status(404).json({ error: 'Test scenario not found' });
      return;
    }

    const opts: RunOptions = {
      targetBaseUrl: req.body?.targetBaseUrl ? String(req.body.targetBaseUrl) : undefined,
      overrideHeaders: toStringRecord(req.body?.overrideHeaders),
      timeoutMs: req.body?.timeoutMs ? Number(req.body.timeoutMs) : undefined,
    };

    if (opts.targetBaseUrl && !isValidHttpUrl(opts.targetBaseUrl)) {
      res.status(400).json({ error: 'targetBaseUrl must start with http:// or https://' });
      return;
    }

    const scenario = scenarioResult.rows[0];
    const run = await runScenarioRow(scenario, opts);
    res.status(201).json({ scenario, run });
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid scenario ID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to execute scenario',
    });
  }
});

export default router;
