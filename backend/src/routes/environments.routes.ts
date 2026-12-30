import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { decryptSecret, encryptSecret } from '../utils/crypto';
import { getParam, isValidHttpUrl, toJsonbParam } from '../utils/httpExecutor';

const router = Router();

function isInvalidUuid(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: unknown }).code === '22P02';
}

export interface ResolvedEnvironment {
  id: string;
  name: string;
  baseUrl: string;
  headers: Record<string, string>;
}

export async function resolveEnvironment(envId: string): Promise<ResolvedEnvironment | null> {
  const res = await pool.query('SELECT * FROM environments WHERE id = $1', [envId]);
  if (res.rows.length === 0) return null;
  const row = res.rows[0];
  let headers: Record<string, string> = {};
  if (row.encrypted_headers) {
    try {
      headers = JSON.parse(decryptSecret(String(row.encrypted_headers))) as Record<string, string>;
    } catch {
      headers = {};
    }
  }
  return {
    id: row.id,
    name: row.name,
    baseUrl: String(row.base_url).replace(/\/+$/, ''),
    headers,
  };
}

function toStringRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v !== undefined && v !== null) out[k] = String(v);
  }
  return out;
}

router.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT id, name, base_url, header_keys, is_default, created_at
       FROM environments
       ORDER BY is_default DESC, created_at ASC`
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list environments' });
  }
});

router.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const baseUrl = String(req.body?.baseUrl ?? req.body?.base_url ?? '').trim().replace(/\/+$/, '');
    const headers = toStringRecord(req.body?.headers);
    const isDefault = Boolean(req.body?.isDefault);

    if (!name) {
      res.status(400).json({ error: 'Environment name is required' });
      return;
    }
    if (!isValidHttpUrl(baseUrl)) {
      res.status(400).json({ error: 'baseUrl must start with http:// or https://' });
      return;
    }

    if (isDefault) await pool.query('UPDATE environments SET is_default = FALSE');

    const encrypted = Object.keys(headers).length > 0 ? encryptSecret(JSON.stringify(headers)) : null;
    const saved = await pool.query(
      `INSERT INTO environments (name, base_url, encrypted_headers, header_keys, is_default)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       RETURNING id, name, base_url, header_keys, is_default, created_at`,
      [name, baseUrl, encrypted, toJsonbParam(Object.keys(headers)) ?? '[]', isDefault]
    );
    res.status(201).json(saved.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create environment' });
  }
});

router.put('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const existing = await pool.query('SELECT * FROM environments WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      res.status(404).json({ error: 'Environment not found' });
      return;
    }
    const cur = existing.rows[0];
    const name = req.body?.name !== undefined ? String(req.body.name).trim() : cur.name;
    const baseUrl =
      req.body?.baseUrl !== undefined || req.body?.base_url !== undefined
        ? String(req.body.baseUrl ?? req.body.base_url).trim().replace(/\/+$/, '')
        : cur.base_url;
    const isDefault = req.body?.isDefault !== undefined ? Boolean(req.body.isDefault) : cur.is_default;

    if (!isValidHttpUrl(baseUrl)) {
      res.status(400).json({ error: 'baseUrl must start with http:// or https://' });
      return;
    }
    if (isDefault) await pool.query('UPDATE environments SET is_default = FALSE WHERE id <> $1', [id]);

    let encrypted = cur.encrypted_headers;
    let headerKeys = cur.header_keys;
    if (req.body?.headers !== undefined) {
      const headers = toStringRecord(req.body.headers);
      encrypted = Object.keys(headers).length > 0 ? encryptSecret(JSON.stringify(headers)) : null;
      headerKeys = Object.keys(headers);
    }

    const updated = await pool.query(
      `UPDATE environments
       SET name = $1, base_url = $2, encrypted_headers = $3, header_keys = $4::jsonb, is_default = $5
       WHERE id = $6
       RETURNING id, name, base_url, header_keys, is_default, created_at`,
      [name, baseUrl, encrypted, toJsonbParam(headerKeys) ?? '[]', isDefault, id]
    );
    res.json(updated.rows[0]);
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid environment ID format' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update environment' });
  }
});

router.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const result = await pool.query('DELETE FROM environments WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'Environment not found' });
      return;
    }
    res.json({ deleted: true, id: result.rows[0].id });
  } catch (err) {
    if (isInvalidUuid(err)) {
      res.status(400).json({ error: 'Invalid environment ID format' });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete environment' });
  }
});

export default router;