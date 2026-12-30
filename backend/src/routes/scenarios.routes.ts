import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { ALLOWED_METHODS, getParam, isValidHttpUrl, toJsonbParam } from '../utils/httpExecutor';
import { redactSensitiveData } from '../utils/redactor';
import { AssertionRule, normalizeAssertions } from '../utils/assertions';
import { computeJsonDiff } from '../utils/jsonDiff';
import { parseOpenApiSpec } from '../utils/importers';
import { classifyFlakiness, computePercentiles } from '../utils/stats';
import { runScenarioRow, RunOptions } from '../utils/scenarioRunner';

const router = Router();

function isInvalidUuid(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: unknown }).code === '22P02';
}

function toStringRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v !== undefined && v !== null) out[k] = String(v);
  }
  return out;
}

function toStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((x) => String(x).trim()).filter((x) => x.length > 0);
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
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch scenarios' });
  }
});

router.post('/import/openapi', async (req: Request, res: Response): Promise<void> => {
  try {
    const items = parseOpenApiSpec(req.body?.spec, req.body?.baseUrlOverride);
    const createdEndpoints = [];
    const createdScenarios = [];

    for (const item of items) {
      const epRes = await pool.query(
        `INSERT INTO endpoints (name, method, url, default_headers, timeout_ms)
         VALUES ($1, $2, $3, $4::jsonb, 5000) RETURNING *`,
        [item.name, item.method, item.url, toJsonbParam(item.headers) ?? '{}']
      );
      createdEndpoints.push(epRes.rows[0]);

      const scRes = await pool.query(
        `INSERT INTO test_scenarios (name, description, method, url, request_headers, request_body, assertions)
         VALUES ($1, 'Imported from OpenAPI spec', $2, $3, $4::jsonb, $5::jsonb, $6::jsonb)
         RETURNING *`,
        [
          item.name,
          item.method,
          item.url,
          toJsonbParam(item.headers) ?? '{}',
          toJsonbParam(item.body),
          toJsonbParam(item.assertions) ?? '[]',
        ]
      );
      createdScenarios.push(scRes.rows[0]);
    }

    res.status(201).json({
      importedCount: createdScenarios.length,
      endpoints: createdEndpoints,
      scenarios: createdScenarios,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'OpenAPI import failed' });
  }
});

router.post('/compare-envs', async (req: Request, res: Response): Promise<void> => {
  try {
    const envAId = String(req.body?.envAId ?? '');
    const envBId = String(req.body?.envBId ?? '');
    if (!envAId || !envBId) {
      res.status(400).json({ error: 'Both envAId and envBId are required' });
      return;
    }

    const ids = Array.isArray(req.body?.scenarioIds) ? req.body.scenarioIds.map(String) : null;
    const scRes =
      ids && ids.length > 0
        ? await pool.query('SELECT * FROM test_scenarios WHERE id = ANY($1::uuid[]) ORDER BY created_at ASC', [ids])
        : await pool.query('SELECT * FROM test_scenarios ORDER BY created_at ASC');

    const comparisons = [];
    for (const sc of scRes.rows) {
      const runA = await runScenarioRow(sc, { environmentId: envAId, skipAlerts: true });
      const runB = await runScenarioRow(sc, { environmentId: envBId, skipAlerts: true });
      const ignored = Array.isArray(sc.ignored_paths) ? sc.ignored_paths.map(String) : [];
      const diff = computeJsonDiff(runA.actual_body, runB.actual_body, ignored);
      comparisons.push({
        scenarioId: sc.id,
        scenarioName: sc.name,
        method: sc.method,
        envA: { status: runA.status, httpStatus: runA.actual_status, durationMs: runA.duration_ms },
        envB: { status: runB.status, httpStatus: runB.actual_status, durationMs: runB.duration_ms },
        statusMatch: runA.actual_status === runB.actual_status && runA.status === runB.status,
        regressedInB: runA.status === 'PASSED' && runB.status !== 'PASSED',
        latencyDeltaMs: Number(runB.duration_ms ?? 0) - Number(runA.duration_ms ?? 0),
        diff,
      });
    }

    res.json({
      envAId,
      envBId,
      total: comparisons.length,
      regressionsInB: comparisons.filter((c) => c.regressedInB).length,
      comparisons,
    });
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid environment or scenario UUID format' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Environment comparison failed' });
  }
});

router.post('/run-all', async (req: Request, res: Response): Promise<void> => {
  try {
    const ids = Array.isArray(req.body?.scenarioIds) ? req.body.scenarioIds.map(String) : null;
    const queryResult =
      ids && ids.length > 0
        ? await pool.query('SELECT * FROM test_scenarios WHERE id = ANY($1::uuid[]) ORDER BY created_at ASC', [ids])
        : await pool.query('SELECT * FROM test_scenarios ORDER BY created_at ASC');

    const scenarios = queryResult.rows;
    const opts: RunOptions = {
      targetBaseUrl: req.body?.targetBaseUrl ? String(req.body.targetBaseUrl) : undefined,
      environmentId: req.body?.environmentId ? String(req.body.environmentId) : undefined,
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
      results.push({ scenarioId: scenario.id, scenarioName: scenario.name, run });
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
      res.status(400).json({ error: 'Invalid UUID format' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to run regression suite' });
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
      'SELECT * FROM test_runs WHERE scenario_id = $1 ORDER BY executed_at DESC LIMIT 25',
      [id]
    );
    res.json({ ...scenarioResult.rows[0], runs: runsResult.rows });
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid scenario ID format' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch scenario' });
  }
});

router.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const sourceCaptureId = req.body?.sourceCaptureId ? String(req.body.sourceCaptureId) : null;
    let method = req.body?.method ? String(req.body.method).toUpperCase() : '';
    let url = req.body?.url ? String(req.body.url).trim() : '';
    let headers: unknown = req.body?.requestHeaders ?? req.body?.headers ?? {};
    let body: unknown = req.body?.requestBody ?? req.body?.body ?? null;
    let sourceStatus: number | null = null;

    if (sourceCaptureId) {
      const capResult = await pool.query('SELECT * FROM captured_requests WHERE id = $1', [sourceCaptureId]);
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
    const ignoredPaths = toStringArray(req.body?.ignoredPaths);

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
        res.status(400).json({ error: 'One or more assertions have an invalid type' });
        return;
      }
      finalAssertions = parsed.assertions;
    } else if (sourceCaptureId) {
      finalAssertions = [{ type: 'status', expected: sourceStatus && sourceStatus < 400 ? sourceStatus : 200 }];
    }

    const saved = await pool.query(
      `INSERT INTO test_scenarios (
         name, description, source_capture_id, method, url,
         request_headers, request_body, assertions, ignored_paths
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb)
       RETURNING *`,
      [
        name,
        description,
        sourceCaptureId,
        method,
        url,
        toJsonbParam(redactSensitiveData(headers)) ?? '{}',
        toJsonbParam(redactSensitiveData(body)),
        toJsonbParam(finalAssertions) ?? '[]',
        toJsonbParam(ignoredPaths) ?? '[]',
      ]
    );
    res.status(201).json(saved.rows[0]);
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid sourceCaptureId UUID format' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create scenario' });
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
    const cur = existing.rows[0];
    const name = req.body?.name !== undefined ? String(req.body.name).trim() : cur.name;
    const description = req.body?.description !== undefined ? req.body.description : cur.description;
    const method = req.body?.method !== undefined ? String(req.body.method).toUpperCase() : cur.method;
    const url = req.body?.url !== undefined ? String(req.body.url).trim() : cur.url;
    const headers =
      req.body?.requestHeaders !== undefined || req.body?.headers !== undefined
        ? redactSensitiveData(req.body.requestHeaders ?? req.body.headers)
        : cur.request_headers;
    const body =
      req.body?.requestBody !== undefined || req.body?.body !== undefined
        ? redactSensitiveData(req.body.requestBody ?? req.body.body)
        : cur.request_body;
    const ignoredPaths = req.body?.ignoredPaths !== undefined ? toStringArray(req.body.ignoredPaths) : cur.ignored_paths;

    if (!ALLOWED_METHODS.has(method)) {
      res.status(400).json({ error: `Unsupported HTTP method: ${method}` });
      return;
    }
    if (!isValidHttpUrl(url)) {
      res.status(400).json({ error: 'URL must start with http:// or https://' });
      return;
    }

    let assertions = cur.assertions;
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
           request_headers = $5::jsonb, request_body = $6::jsonb,
           assertions = $7::jsonb, ignored_paths = $8::jsonb
       WHERE id = $9
       RETURNING *`,
      [
        name,
        description,
        method,
        url,
        toJsonbParam(headers) ?? '{}',
        toJsonbParam(body),
        toJsonbParam(assertions) ?? '[]',
        toJsonbParam(ignoredPaths) ?? '[]',
        id,
      ]
    );
    res.json(updated.rows[0]);
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid scenario ID format' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update scenario' });
  }
});

router.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const result = await pool.query('DELETE FROM test_scenarios WHERE id = $1 RETURNING id', [id]);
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
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete scenario' });
  }
});

router.post('/:id/pin-baseline', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const runId = req.body?.runId ? String(req.body.runId) : null;
    const runRes = runId
      ? await pool.query('SELECT * FROM test_runs WHERE id = $1 AND scenario_id = $2', [runId, id])
      : await pool.query('SELECT * FROM test_runs WHERE scenario_id = $1 ORDER BY executed_at DESC LIMIT 1', [id]);

    if (runRes.rows.length === 0) {
      res.status(404).json({ error: 'No matching test run found to pin as baseline' });
      return;
    }
    const r = runRes.rows[0];
    const updated = await pool.query(
      `UPDATE test_scenarios
       SET baseline_run_id = $1, baseline_status = $2, baseline_body = $3::jsonb
       WHERE id = $4
       RETURNING *`,
      [r.id, r.actual_status, toJsonbParam(r.actual_body), id]
    );
    res.json(updated.rows[0]);
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid scenario or run ID format' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to pin baseline' });
  }
});

router.delete('/:id/pin-baseline', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const updated = await pool.query(
      `UPDATE test_scenarios
       SET baseline_run_id = NULL, baseline_status = NULL, baseline_body = NULL
       WHERE id = $1
       RETURNING *`,
      [id]
    );
    res.json(updated.rows[0]);
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid scenario ID format' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to unpin baseline' });
  }
});

router.post('/:id/run-batch', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const scRes = await pool.query('SELECT * FROM test_scenarios WHERE id = $1', [id]);
    if (scRes.rows.length === 0) {
      res.status(404).json({ error: 'Test scenario not found' });
      return;
    }
    const rawCount = Number(req.body?.count ?? 5);
    const count = Number.isFinite(rawCount) ? Math.min(Math.max(Math.round(rawCount), 2), 25) : 5;

    const opts: RunOptions = {
      targetBaseUrl: req.body?.targetBaseUrl ? String(req.body.targetBaseUrl) : undefined,
      environmentId: req.body?.environmentId ? String(req.body.environmentId) : undefined,
      skipAlerts: true,
    };

    if (opts.targetBaseUrl && !isValidHttpUrl(opts.targetBaseUrl)) {
      res.status(400).json({ error: 'targetBaseUrl must start with http:// or https://' });
      return;
    }

    const runs = [];
    for (let i = 0; i < count; i++) {
      runs.push(await runScenarioRow(scRes.rows[0], opts));
    }

    const passCount = runs.filter((r) => r.status === 'PASSED').length;
    const failCount = runs.filter((r) => r.status === 'FAILED').length;
    const errorCount = runs.filter((r) => r.status === 'ERROR').length;

    res.json({
      scenarioId: id,
      scenarioName: scRes.rows[0].name,
      total: count,
      passed: passCount,
      failed: failCount,
      error: errorCount,
      reliabilityPct: Math.round((passCount / count) * 100),
      classification: classifyFlakiness(passCount, count),
      latency: computePercentiles(runs.map((r) => Number(r.duration_ms ?? 0))),
      runs,
    });
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid scenario ID format' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Batch flaky check failed' });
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
      environmentId: req.body?.environmentId ? String(req.body.environmentId) : undefined,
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
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to execute scenario' });
  }
});

export default router;