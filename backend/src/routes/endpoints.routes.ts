import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import {
  ALLOWED_METHODS,
  getParam,
  isValidHttpUrl,
  toJsonbParam,
} from '../utils/httpExecutor';

const router = Router();

function isInvalidUuid(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '22P02'
  );
}

router.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      'SELECT * FROM endpoints ORDER BY created_at DESC'
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to fetch endpoints',
    });
  }
});

router.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const method = String(req.body?.method ?? 'GET').toUpperCase();
    const url = String(req.body?.url ?? '').trim();
    const defaultHeaders = req.body?.defaultHeaders ?? req.body?.default_headers ?? {};
    const timeoutMs = Number(req.body?.timeoutMs ?? req.body?.timeout_ms ?? 5000);

    if (!name) {
      res.status(400).json({ error: 'Endpoint name is required' });
      return;
    }
    if (!ALLOWED_METHODS.has(method)) {
      res.status(400).json({ error: `Unsupported HTTP method: ${method}` });
      return;
    }
    if (!isValidHttpUrl(url)) {
      res.status(400).json({ error: 'URL must start with http:// or https://' });
      return;
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      res.status(400).json({ error: 'timeoutMs must be a positive number' });
      return;
    }

    const result = await pool.query(
      `INSERT INTO endpoints (name, method, url, default_headers, timeout_ms)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       RETURNING *`,
      [name, method, url, toJsonbParam(defaultHeaders) ?? '{}', Math.round(timeoutMs)]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to create endpoint',
    });
  }
});

router.put('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const existing = await pool.query('SELECT * FROM endpoints WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      res.status(404).json({ error: 'Endpoint not found' });
      return;
    }

    const current = existing.rows[0];
    const name = req.body?.name !== undefined ? String(req.body.name).trim() : current.name;
    const method =
      req.body?.method !== undefined ? String(req.body.method).toUpperCase() : current.method;
    const url = req.body?.url !== undefined ? String(req.body.url).trim() : current.url;
    const defaultHeaders =
      req.body?.defaultHeaders ?? req.body?.default_headers ?? current.default_headers;
    const timeoutMs = Number(
      req.body?.timeoutMs ?? req.body?.timeout_ms ?? current.timeout_ms
    );

    if (!ALLOWED_METHODS.has(method)) {
      res.status(400).json({ error: `Unsupported HTTP method: ${method}` });
      return;
    }
    if (!isValidHttpUrl(url)) {
      res.status(400).json({ error: 'URL must start with http:// or https://' });
      return;
    }

    const result = await pool.query(
      `UPDATE endpoints
       SET name = $1, method = $2, url = $3, default_headers = $4::jsonb, timeout_ms = $5
       WHERE id = $6
       RETURNING *`,
      [name, method, url, toJsonbParam(defaultHeaders) ?? '{}', Math.round(timeoutMs), id]
    );

    res.json(result.rows[0]);
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid endpoint ID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to update endpoint',
    });
  }
});

router.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const result = await pool.query(
      'DELETE FROM endpoints WHERE id = $1 RETURNING id',
      [id]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Endpoint not found' });
      return;
    }
    res.json({ deleted: true, id: result.rows[0].id });
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid endpoint ID format' });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to delete endpoint',
    });
  }
});

export default router;
