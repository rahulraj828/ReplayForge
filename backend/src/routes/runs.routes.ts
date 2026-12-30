import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { getParam } from '../utils/httpExecutor';
import { computePercentiles } from '../utils/stats';
import { explainFailureWithAI } from '../utils/aiExplainer';

const router = Router();

router.get('/stats', async (_req: Request, res: Response): Promise<void> => {
  try {
    const [countsRes, runStatsRes, recentRes, latenciesRes] = await Promise.all([
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM endpoints) AS endpoints_count,
          (SELECT COUNT(*)::int FROM captured_requests) AS captures_count,
          (SELECT COUNT(*)::int FROM captured_requests WHERE is_failure = TRUE) AS failures_count,
          (SELECT COUNT(*)::int FROM test_scenarios) AS scenarios_count,
          (SELECT COUNT(*)::int FROM workflows) AS workflows_count,
          (SELECT COUNT(*)::int FROM environments) AS environments_count
      `),
      pool.query(`
        SELECT
          COUNT(*)::int AS runs_count,
          COUNT(*) FILTER (WHERE status = 'PASSED')::int AS passed_runs,
          COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed_runs,
          COUNT(*) FILTER (WHERE status = 'ERROR')::int AS error_runs,
          COALESCE(ROUND(AVG(duration_ms))::int, 0) AS avg_duration_ms
        FROM test_runs
      `),
      pool.query(`
        SELECT
          r.id, r.scenario_id, s.name AS scenario_name, s.method,
          r.status, r.actual_status, r.duration_ms, r.diff_summary, r.executed_at
        FROM test_runs r
        JOIN test_scenarios s ON s.id = r.scenario_id
        ORDER BY r.executed_at DESC
        LIMIT 15
      `),
      pool.query('SELECT duration_ms FROM test_runs ORDER BY executed_at DESC LIMIT 200'),
    ]);

    const counts = countsRes.rows[0];
    const rs = runStatsRes.rows[0];
    const passRate = rs.runs_count > 0 ? Math.round((rs.passed_runs / rs.runs_count) * 100) : 0;
    const latencyPercentiles = computePercentiles(
      latenciesRes.rows.map((r) => Number(r.duration_ms ?? 0))
    );

    res.json({
      endpointsCount: counts.endpoints_count,
      capturesCount: counts.captures_count,
      failuresCount: counts.failures_count,
      scenariosCount: counts.scenarios_count,
      workflowsCount: counts.workflows_count,
      environmentsCount: counts.environments_count,
      runsCount: rs.runs_count,
      passedRuns: rs.passed_runs,
      failedRuns: rs.failed_runs,
      errorRuns: rs.error_runs,
      passRate,
      avgDurationMs: rs.avg_duration_ms,
      latencyPercentiles,
      recentRuns: recentRes.rows,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load stats' });
  }
});

router.get('/:id/explain', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const result = await pool.query(
      `SELECT r.*, s.method, s.url, s.request_body
       FROM test_runs r
       JOIN test_scenarios s ON s.id = r.scenario_id
       WHERE r.id = $1`,
      [id]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Run not found' });
      return;
    }
    const r = result.rows[0];
    const explanation = await explainFailureWithAI({
      method: r.method,
      url: r.url,
      status: r.actual_status,
      requestBody: r.request_body,
      responseBody: r.actual_body,
      durationMs: r.duration_ms,
      diffSummary: r.diff_summary,
    });
    res.json(explanation);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to explain run' });
  }
});

router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (req.query.scenarioId) {
      params.push(String(req.query.scenarioId));
      conditions.push(`r.scenario_id = $${params.length}`);
    }
    if (req.query.status) {
      params.push(String(req.query.status).toUpperCase());
      conditions.push(`r.status = $${params.length}`);
    }

    const rawLimit = Number(req.query.limit ?? 50);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.round(rawLimit), 1), 200) : 50;
    params.push(limit);

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await pool.query(
      `SELECT
         r.*,
         s.name AS scenario_name,
         s.method AS scenario_method,
         s.url AS scenario_url
       FROM test_runs r
       JOIN test_scenarios s ON s.id = r.scenario_id
       ${whereClause}
       ORDER BY r.executed_at DESC
       LIMIT $${params.length}`,
      params
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch test runs' });
  }
});

export default router;