import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { ALLOWED_METHODS, executeHttpRequest, getParam, isValidHttpUrl, toJsonbParam } from '../utils/httpExecutor';
import { redactSensitiveData } from '../utils/redactor';
import { AssertionRule, evaluateAssertions, getByPath } from '../utils/assertions';
import { resolveEnvironment } from './environments.routes';

const router = Router();

interface WorkflowStep {
  name: string;
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  extract?: Record<string, string>;
  assertions?: AssertionRule[];
  timeoutMs?: number;
}

function interpolate(value: unknown, vars: Record<string, unknown>): unknown {
  if (typeof value === 'string') {
    return value.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_match, key: string) => {
      const val = vars[key];
      return val !== undefined && val !== null ? String(val) : '';
    });
  }
  if (Array.isArray(value)) return value.map((item) => interpolate(item, vars));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = interpolate(v, vars);
    }
    return out;
  }
  return value;
}

router.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT w.*, lr.status AS last_run_status, lr.duration_ms AS last_run_duration_ms, lr.executed_at AS last_run_at
       FROM workflows w
       LEFT JOIN LATERAL (
         SELECT status, duration_ms, executed_at
         FROM workflow_runs
         WHERE workflow_id = w.id
         ORDER BY executed_at DESC
         LIMIT 1
       ) lr ON TRUE
       ORDER BY w.created_at DESC`
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list workflows' });
  }
});

router.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const description = req.body?.description ? String(req.body.description).trim() : null;
    const steps = Array.isArray(req.body?.steps) ? (req.body.steps as WorkflowStep[]) : [];

    if (!name || steps.length === 0) {
      res.status(400).json({ error: 'Workflow name and at least one step are required' });
      return;
    }

    const saved = await pool.query(
      `INSERT INTO workflows (name, description, steps)
       VALUES ($1, $2, $3::jsonb)
       RETURNING *`,
      [name, description, toJsonbParam(steps) ?? '[]']
    );
    res.status(201).json(saved.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create workflow' });
  }
});

router.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const result = await pool.query('DELETE FROM workflows WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    res.json({ deleted: true, id: result.rows[0].id });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete workflow' });
  }
});

router.get('/:id/runs', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const result = await pool.query(
      'SELECT * FROM workflow_runs WHERE workflow_id = $1 ORDER BY executed_at DESC LIMIT 20',
      [id]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch workflow runs' });
  }
});

router.post('/:id/run', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const wfRes = await pool.query('SELECT * FROM workflows WHERE id = $1', [id]);
    if (wfRes.rows.length === 0) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }

    const wf = wfRes.rows[0];
    const steps = (Array.isArray(wf.steps) ? wf.steps : []) as WorkflowStep[];
    const vars: Record<string, unknown> = { ...(req.body?.variables ?? {}) };

    let envBaseUrl = req.body?.targetBaseUrl ? String(req.body.targetBaseUrl).replace(/\/+$/, '') : '';
    let envHeaders: Record<string, string> = {};
    if (req.body?.environmentId) {
      const env = await resolveEnvironment(String(req.body.environmentId));
      if (env) {
        envBaseUrl = envBaseUrl || env.baseUrl;
        envHeaders = env.headers;
      }
    }

    const stepResults = [];
    const extractedKeys: string[] = [];
    let overallPassed = true;
    const totalStart = performance.now();

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const method = String(step.method ?? 'GET').toUpperCase();
      if (!ALLOWED_METHODS.has(method)) {
        overallPassed = false;
        stepResults.push({ stepIndex: i, name: step.name, status: 'ERROR', error: `Bad method: ${method}` });
        break;
      }

      let resolvedUrl = String(interpolate(step.url, vars));
      if (envBaseUrl && resolvedUrl.startsWith('/')) {
        resolvedUrl = `${envBaseUrl}${resolvedUrl}`;
      } else if (envBaseUrl && /^https?:\/\//i.test(resolvedUrl)) {
        const parsed = new URL(resolvedUrl);
        resolvedUrl = `${envBaseUrl}${parsed.pathname}${parsed.search}`;
      }

      if (!isValidHttpUrl(resolvedUrl)) {
        overallPassed = false;
        stepResults.push({ stepIndex: i, name: step.name, status: 'ERROR', error: `Invalid URL: ${resolvedUrl}` });
        break;
      }

      const resolvedHeaders = {
        ...envHeaders,
        ...((interpolate(step.headers ?? {}, vars) as Record<string, string>) ?? {}),
      };
      const resolvedBody = interpolate(step.body ?? null, vars);

      const exec = await executeHttpRequest({
        method,
        url: resolvedUrl,
        headers: resolvedHeaders,
        body: resolvedBody,
        timeoutMs: step.timeoutMs ?? 5000,
      });

      const extractedThisStep: Record<string, string> = {};
      if (step.extract && typeof step.extract === 'object') {
        for (const [varName, jsonPath] of Object.entries(step.extract)) {
          const found = getByPath(exec.responseBody, String(jsonPath));
          if (found.exists) {
            vars[varName] = found.value;
            extractedKeys.push(varName);
            extractedThisStep[varName] = 'EXTRACTED';
          } else {
            extractedThisStep[varName] = 'MISSING';
          }
        }
      }

      const redactedResBody = redactSensitiveData(exec.responseBody);
      const assertions = evaluateAssertions(
        Array.isArray(step.assertions) ? step.assertions : [],
        exec.responseStatus,
        exec.responseBody,
        exec.durationMs
      );
      const stepPassed = exec.responseStatus !== null && assertions.every((a) => a.passed);
      if (!stepPassed) overallPassed = false;

      stepResults.push({
        stepIndex: i,
        name: step.name || `Step ${i + 1}`,
        method,
        url: resolvedUrl,
        status: exec.responseStatus === null ? 'ERROR' : stepPassed ? 'PASSED' : 'FAILED',
        httpStatus: exec.responseStatus,
        durationMs: exec.durationMs,
        extracted: extractedThisStep,
        assertions,
        responseBody: redactedResBody,
      });

      if (!stepPassed && req.body?.stopOnFailure !== false) break;
    }

    const totalDurationMs = Math.round(performance.now() - totalStart);
    const wfStatus = overallPassed ? 'PASSED' : 'FAILED';

    const saved = await pool.query(
      `INSERT INTO workflow_runs (workflow_id, status, duration_ms, step_results, extracted_keys)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)
       RETURNING *`,
      [id, wfStatus, totalDurationMs, toJsonbParam(stepResults) ?? '[]', toJsonbParam(extractedKeys) ?? '[]']
    );
    res.status(201).json(saved.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Workflow execution failed' });
  }
});

export default router;