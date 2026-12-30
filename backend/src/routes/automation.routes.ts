import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { getParam, isValidHttpUrl, toJsonbParam } from '../utils/httpExecutor';
import { dispatchWebhookAlerts } from '../utils/alerts';

export const webhooksRouter = Router();
export const schedulesRouter = Router();

webhooksRouter.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query('SELECT * FROM alert_webhooks ORDER BY created_at DESC');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list webhooks' });
  }
});

webhooksRouter.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const url = String(req.body?.url ?? '').trim();
    const channelType = String(req.body?.channelType ?? 'generic').toLowerCase();
    if (!name || !isValidHttpUrl(url)) {
      res.status(400).json({ error: 'Valid name and webhook URL are required' });
      return;
    }
    const saved = await pool.query(
      `INSERT INTO alert_webhooks (name, url, channel_type, enabled)
       VALUES ($1, $2, $3, TRUE) RETURNING *`,
      [name, url, channelType]
    );
    res.status(201).json(saved.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create webhook' });
  }
});

webhooksRouter.post('/test', async (_req: Request, res: Response): Promise<void> => {
  try {
    await dispatchWebhookAlerts({
      scenarioName: 'Test Alert Verification',
      method: 'POST',
      url: 'http://localhost:5001/api/orders',
      previousStatus: 'PASSED',
      newStatus: 'FAILED',
      httpStatus: 500,
      durationMs: 42,
      failedAssertions: ['Expected status 201, got 500'],
    });
    res.json({ sent: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to send test alert' });
  }
});

webhooksRouter.patch('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const updated = await pool.query(
      'UPDATE alert_webhooks SET enabled = $1 WHERE id = $2 RETURNING *',
      [Boolean(req.body?.enabled), id]
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ error: 'Webhook not found' });
      return;
    }
    res.json(updated.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update webhook' });
  }
});

webhooksRouter.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    await pool.query('DELETE FROM alert_webhooks WHERE id = $1', [id]);
    res.json({ deleted: true, id });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete webhook' });
  }
});

schedulesRouter.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query('SELECT * FROM schedules ORDER BY created_at DESC');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list schedules' });
  }
});

schedulesRouter.post('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const name = String(req.body?.name ?? '').trim();
    const intervalMinutes = Math.max(1, Math.round(Number(req.body?.intervalMinutes ?? 60)));
    const environmentId = req.body?.environmentId ? String(req.body.environmentId) : null;
    const scenarioIds = Array.isArray(req.body?.scenarioIds) ? req.body.scenarioIds.map(String) : [];
    if (!name) {
      res.status(400).json({ error: 'Schedule name is required' });
      return;
    }
    const saved = await pool.query(
      `INSERT INTO schedules (name, interval_minutes, environment_id, scenario_ids, enabled)
       VALUES ($1, $2, $3, $4::jsonb, TRUE) RETURNING *`,
      [name, intervalMinutes, environmentId, toJsonbParam(scenarioIds) ?? '[]']
    );
    res.status(201).json(saved.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create schedule' });
  }
});

schedulesRouter.patch('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    const updated = await pool.query(
      'UPDATE schedules SET enabled = $1 WHERE id = $2 RETURNING *',
      [Boolean(req.body?.enabled), id]
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ error: 'Schedule not found' });
      return;
    }
    res.json(updated.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update schedule' });
  }
});

schedulesRouter.delete('/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const id = getParam(req.params.id);
    await pool.query('DELETE FROM schedules WHERE id = $1', [id]);
    res.json({ deleted: true, id });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete schedule' });
  }
});