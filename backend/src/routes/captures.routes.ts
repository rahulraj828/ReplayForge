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

// Execute a live request, redact sensitive fields, and save to captured_requests
router.post('/execute', async (req: Request, res: Response): Promise<void> => {
  try {
    const endpointId = req.body?.endpointId ? String(req.body.endpointId) : null;
    let method = req.body?.method ? String(req.body.method).toUpperCase() : '';
    let url = req.body?.url ? String(req.body.url).trim() : '';
    let headers: Record<string, string> = toStringRecord(req.body?.headers);
    const body = req.body?.body ?? null;
    let timeoutMs = req.body?.timeoutMs ? Number(req.body.timeoutMs) : 5000;
    const correlationId = req.body?.correlationId ? String(req.body.correlationId) : undefined;

    if (endpointId) {
      const epResult = await pool.query('SELECT * FROM endpoints WHERE id = $1', [endpointId]);
      if (epResult.rows.length === 0) {
        res.status(404).json({ error: 'Referenced endpoint not found' });
        return;
      }
      const ep = epResult.rows[0];
      method = method || String(ep.method).toUpperCase();
      url = url || String(ep.url);
      headers = { ...toStringRecord(ep.default_headers), ...headers };
      timeoutMs = req.body?.timeoutMs ? Number(req.body.timeoutMs) : Number(ep.timeout_ms || 5000);
    }

    if (!ALLOWED_METHODS.has(method)) {
      res.status(400).json({ error: `Unsupported HTTP method: ${method || '(empty)'}` });
      return;
    }
    if (!isValidHttpUrl(url)) {
      res.status(400).json({ error: 'URL must start with http:// or https://' });
      return;
    }

    // Run live request BEFORE redacting so target API receives real auth headers
    const result = await executeHttpRequest({
      method,
      url,
      headers,
      body,
      timeoutMs,
      correlationId,
    });

    const redactedReqHeaders = redactSensitiveData(headers);
    const redactedReqBody = redactSensitiveData(body);
    const redactedResHeaders = redactSensitiveData(result.responseHeaders);
    const redactedResBody = redactSensitiveData(result.responseBody);

    const saved = await pool.query(
      `INSERT INTO captured_requests (
         endpoint_id, method, url, request_headers, request_body,
         response_status, response_headers, response_body,
         duration_ms, is_failure, correlation_id
       )
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7::jsonb, $8::jsonb, $9, $10, $11)
       RETURNING *`,
      [
        endpointId,
        method,
        url,
        toJsonbParam(redactedReqHeaders) ?? '{}',
        toJsonbParam(redactedReqBody),
        result.responseStatus,
        toJsonbParam(redactedResHeaders) ?? '{}',
        toJsonbParam(redactedResBody),
        result.durationMs,
        result.isFailure,
        result.correlationId,
      ]
    );

    res.status(201).json(saved.rows[0]);
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid endpointId UUID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to execute request capture',
    });
  }
});

// List captures with optional filters: failuresOnly, endpointId, method, limit
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (req.query.failuresOnly === 'true') {
      conditions.push('is_failure = TRUE');
    }
    if (req.query.endpointId) {
      params.push(String(req.query.endpointId));
      conditions.push(`endpoint_id = $${params.length}`);
    }
    if (req.query.method) {
      params.push(String(req.query.method).toUpperCase());
      conditions.push(`method = $${params.length}`);
    }

    const rawLimit = Number(req.query.limit ?? 50);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.round(rawLimit), 1), 200) : 50;
    params.push(limit);

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await pool.query(
      `SELECT * FROM captured_requests ${whereClause} ORDER BY created_at DESC LIMIT $${params.length}`,
      params
    );

    res.json(result.rows);
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid filter UUID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to fetch captures',
    });
  }
});

router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const result = await pool.query('SELECT * FROM captured_requests WHERE id = $1', [id]);
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Captured request not found' });
      return;
    }
    res.json(result.rows[0]);
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid capture ID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to fetch capture',
    });
  }
});

router.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const result = await pool.query(
      'DELETE FROM captured_requests WHERE id = $1 RETURNING id',
      [id]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Captured request not found' });
      return;
    }
    res.json({ deleted: true, id: result.rows[0].id });
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid capture ID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to delete capture',
    });
  }
});

// Replay a captured request against original or designated test environment
router.post('/:id/replay', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const origResult = await pool.query('SELECT * FROM captured_requests WHERE id = $1', [id]);
    if (origResult.rows.length === 0) {
      res.status(404).json({ error: 'Captured request not found' });
      return;
    }
    const orig = origResult.rows[0];

    let replayUrl = String(orig.url);
    if (req.body?.overrideUrl) {
      replayUrl = String(req.body.overrideUrl).trim();
    } else if (req.body?.targetBaseUrl) {
      const originalParsed = new URL(String(orig.url));
      const baseClean = String(req.body.targetBaseUrl).trim().replace(/\/+$/, '');
      replayUrl = `${baseClean}${originalParsed.pathname}${originalParsed.search}`;
    }

    if (!isValidHttpUrl(replayUrl)) {
      res.status(400).json({ error: 'Replay URL must start with http:// or https://' });
      return;
    }

    const baseHeaders = stripRedactedHeaders(orig.request_headers);
    const overrideHeaders = toStringRecord(req.body?.overrideHeaders);
    const mergedHeaders: Record<string, string> = { ...baseHeaders, ...overrideHeaders };

    const replayBody =
      req.body?.overrideBody !== undefined ? req.body.overrideBody : orig.request_body;
    const timeoutMs = req.body?.timeoutMs ? Number(req.body.timeoutMs) : 5000;
    const saveAsNewCapture = req.body?.saveAsNewCapture !== false;
    const replayCorrelationId = orig.correlation_id
      ? `${orig.correlation_id}-replay`
      : undefined;

    const exec = await executeHttpRequest({
      method: String(orig.method),
      url: replayUrl,
      headers: mergedHeaders,
      body: replayBody,
      timeoutMs,
      correlationId: replayCorrelationId,
    });

    const redactedReqHeaders = redactSensitiveData(mergedHeaders);
    const redactedReqBody = redactSensitiveData(replayBody);
    const redactedResHeaders = redactSensitiveData(exec.responseHeaders);
    const redactedResBody = redactSensitiveData(exec.responseBody);

    let replayPayload: unknown = {
      method: orig.method,
      url: replayUrl,
      request_headers: redactedReqHeaders,
      request_body: redactedReqBody,
      response_status: exec.responseStatus,
      response_headers: redactedResHeaders,
      response_body: redactedResBody,
      duration_ms: exec.durationMs,
      is_failure: exec.isFailure,
      correlation_id: exec.correlationId,
      saved: false,
    };

    if (saveAsNewCapture) {
      const saved = await pool.query(
        `INSERT INTO captured_requests (
           endpoint_id, method, url, request_headers, request_body,
           response_status, response_headers, response_body,
           duration_ms, is_failure, correlation_id
         )
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7::jsonb, $8::jsonb, $9, $10, $11)
         RETURNING *`,
        [
          orig.endpoint_id,
          orig.method,
          replayUrl,
          toJsonbParam(redactedReqHeaders) ?? '{}',
          toJsonbParam(redactedReqBody),
          exec.responseStatus,
          toJsonbParam(redactedResHeaders) ?? '{}',
          toJsonbParam(redactedResBody),
          exec.durationMs,
          exec.isFailure,
          exec.correlationId,
        ]
      );
      replayPayload = saved.rows[0];
    }

    res.json({
      original: {
        id: orig.id,
        method: orig.method,
        url: orig.url,
        responseStatus: orig.response_status,
        durationMs: orig.duration_ms,
        isFailure: orig.is_failure,
      },
      replay: replayPayload,
      comparison: {
        previousStatus: orig.response_status,
        newStatus: exec.responseStatus,
        statusChanged: orig.response_status !== exec.responseStatus,
        recovered: Boolean(orig.is_failure) && !exec.isFailure,
        regressed: !orig.is_failure && exec.isFailure,
        durationDeltaMs: exec.durationMs - Number(orig.duration_ms ?? 0),
      },
    });
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid capture ID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to replay capture',
    });
  }
});

export default router;
