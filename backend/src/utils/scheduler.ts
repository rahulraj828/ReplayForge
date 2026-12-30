import { pool } from '../config/db';
import { runScenarioRow } from './scenarioRunner';

let timer: NodeJS.Timeout | null = null;
let runningTick = false;

async function tick() {
  if (runningTick) return;
  runningTick = true;
  try {
    const due = await pool.query(
      `SELECT * FROM schedules
       WHERE enabled = TRUE
         AND (last_run_at IS NULL OR last_run_at <= NOW() - (interval_minutes || ' minutes')::interval)`
    );

    for (const sched of due.rows) {
      const ids = Array.isArray(sched.scenario_ids) ? sched.scenario_ids.map(String) : [];
      const scRes =
        ids.length > 0
          ? await pool.query('SELECT * FROM test_scenarios WHERE id = ANY($1::uuid[])', [ids])
          : await pool.query('SELECT * FROM test_scenarios');

      let failedCount = 0;
      for (const sc of scRes.rows) {
        const run = await runScenarioRow(sc, {
          environmentId: sched.environment_id ? String(sched.environment_id) : undefined,
        });
        if (run.status !== 'PASSED') failedCount += 1;
      }

      const finalStatus =
        scRes.rows.length === 0 ? 'SKIPPED' : failedCount === 0 ? 'PASSED' : 'FAILED';
      await pool.query(
        'UPDATE schedules SET last_run_at = NOW(), last_status = $1 WHERE id = $2',
        [finalStatus, sched.id]
      );
    }
  } catch (err) {
    console.warn('[ReplayForge Scheduler] Tick skipped:', err instanceof Error ? err.message : err);
  } finally {
    runningTick = false;
  }
}

export function startScheduler() {
  if (timer) return;
  timer = setInterval(() => {
    void tick();
  }, 30000);
  timer.unref();
}