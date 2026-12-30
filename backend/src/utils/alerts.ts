import { pool } from '../config/db';

export interface RegressionAlertPayload {
  scenarioName: string;
  method: string;
  url: string;
  previousStatus: string;
  newStatus: string;
  httpStatus: number | null;
  durationMs: number;
  failedAssertions: string[];
}

export async function dispatchWebhookAlerts(payload: RegressionAlertPayload): Promise<void> {
  try {
    const res = await pool.query('SELECT * FROM alert_webhooks WHERE enabled = TRUE');
    if (res.rows.length === 0) return;

    const summary =
      `[ReplayForge Regression] ${payload.scenarioName} (${payload.method} ${payload.url}) ` +
      `flipped ${payload.previousStatus} -> ${payload.newStatus} | HTTP ${payload.httpStatus ?? 'ERR'} (${payload.durationMs} ms)` +
      (payload.failedAssertions.length > 0
        ? `\nFailed checks: ${payload.failedAssertions.join('; ')}`
        : '');

    await Promise.allSettled(
      res.rows.map(async (hook) => {
        const channel = String(hook.channel_type ?? 'generic').toLowerCase();
        const url = String(hook.url);
        const body =
          channel === 'slack' || url.includes('slack.com')
            ? { text: summary }
            : channel === 'discord' || url.includes('discord.com') || url.includes('discordapp.com')
              ? { content: summary }
              : {
                  event: 'regression_detected',
                  ...payload,
                  message: summary,
                  timestamp: new Date().toISOString(),
                };

        await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(4000),
        });
      })
    );
  } catch (err) {
    console.warn('[ReplayForge Alert] Dispatch error:', err instanceof Error ? err.message : err);
  }
}