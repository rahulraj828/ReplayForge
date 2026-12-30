import { Router, Request, Response } from 'express';
import { pool } from '../config/db';

const router = Router();

function isInvalidUuid(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '22P02'
  );
}

router.get('/stats', async (_req: Request, res: Response): Promise<void> => {
  try {
    const [countsRes, runStatsRes, recentRes] = await Promise.all([
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM endpoints) AS endpoints_count,
          (SELECT COUNT(*)::int FROM captured_requests) AS captures_count,
          (SELECT COUNT(*)::int FROM captured_requests WHERE is_failure = TRUE) AS failures_count,
          (SELECT COUNT(*)::int FROM test_scenarios) AS scenarios_count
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
    ]);

    const counts = countsRes.rows[0];
    const rs = runStatsRes.rows[0];
    const passRate = rs.runs_count > 0 ? Math.round((rs.passed_runs / rs.runs_count) * 100) : 0;

    res.json({
      endpointsCount: counts.endpoints_count,
      capturesCount: counts.captures_count,
      failuresCount: counts.failures_count,
      scenariosCount: counts.scenarios_count,
      runsCount: rs.runs_count,
      passedRuns: rs.passed_runs,
      failedRuns: rs.failed_runs,
      errorRuns: rs.error_runs,
      passRate,
      avgDurationMs: rs.avg_duration_ms,
      recentRuns: recentRes.rows,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load stats',
    });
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
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid scenarioId filter UUID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to fetch test runs',
    });
  }
});

export default router;
