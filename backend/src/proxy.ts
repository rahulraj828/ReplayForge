import crypto from 'node:crypto';
import dotenv from 'dotenv';
import express, { Request, Response } from 'express';
import axios, { type Method } from 'axios';
import cors from 'cors';
import { pool } from './config/db';
import { redactSensitiveData } from './utils/redactor';
import { toJsonbParam } from './utils/httpExecutor';

dotenv.config();

const PROXY_PORT = Number(process.env.PROXY_PORT || 5050);
const PROXY_TARGET = (process.env.PROXY_TARGET || 'http://localhost:5001').replace(/\/+$/, '');
const HOP_BY_HOP = new Set([
  'host',
  'content-length',
  'connection',
  'transfer-encoding',
  'keep-alive',
  'accept-encoding',
]);

const app = express();
app.use(cors());
app.use(express.raw({ type: '*/*', limit: '10mb' }));

function safeParseJson(buf: Buffer | undefined, contentType: string): unknown {
  if (!buf || buf.length === 0) return null;
  const text = buf.toString('utf8');
  if (contentType.includes('application/json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
    try {
      return JSON.parse(text);
    } catch {
      return { rawText: text };
    }
  }
  return { rawText: text };
}

app.use(async (req: Request, res: Response) => {
  const correlationId = String(req.headers['x-correlation-id'] || crypto.randomUUID());
  const targetUrl = `${PROXY_TARGET}${req.originalUrl}`;
  const fwdHeaders: Record<string, string> = {};

  for (const [k, v] of Object.entries(req.headers)) {
    if (HOP_BY_HOP.has(k.toLowerCase()) || v === undefined) continue;
    fwdHeaders[k] = Array.isArray(v) ? v.join(', ') : String(v);
  }
  fwdHeaders['x-correlation-id'] = correlationId;

  const rawBody = Buffer.isBuffer(req.body) && req.body.length > 0 ? req.body : undefined;
  const reqContentType = String(req.headers['content-type'] ?? '');
  const reqBodyForLog = safeParseJson(rawBody, reqContentType);

  const start = performance.now();
  try {
    const upstream = await axios.request({
      method: req.method as Method,
      url: targetUrl,
      headers: fwdHeaders,
      data: rawBody,
      timeout: 10000,
      responseType: 'arraybuffer',
      validateStatus: () => true,
    });

    const durationMs = Math.round(performance.now() - start);
    const resBuf = Buffer.from(upstream.data as ArrayBuffer);
    const resContentType = String(upstream.headers['content-type'] ?? '');
    const resBodyForLog = safeParseJson(resBuf, resContentType);

    void pool
      .query(
        `INSERT INTO captured_requests (
           method, url, request_headers, request_body,
           response_status, response_headers, response_body,
           duration_ms, is_failure, correlation_id
         )
         VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6::jsonb, $7::jsonb, $8, $9, $10)`,
        [
          req.method.toUpperCase(),
          targetUrl,
          toJsonbParam(redactSensitiveData(fwdHeaders)) ?? '{}',
          toJsonbParam(redactSensitiveData(reqBodyForLog)),
          upstream.status,
          toJsonbParam(redactSensitiveData(upstream.headers)) ?? '{}',
          toJsonbParam(redactSensitiveData(resBodyForLog)),
          durationMs,
          upstream.status >= 400,
          correlationId,
        ]
      )
      .catch((err) => console.warn('[Proxy DB Log]', err.message));

    for (const [k, v] of Object.entries(upstream.headers)) {
      if (HOP_BY_HOP.has(k.toLowerCase()) || v === undefined) continue;
      res.setHeader(k, v as string | string[]);
    }
    res.setHeader('x-replayforge-captured', 'true');
    res.setHeader('x-correlation-id', correlationId);
    res.status(upstream.status).send(resBuf);
  } catch (err) {
    const durationMs = Math.round(performance.now() - start);
    const message = err instanceof Error ? err.message : 'Proxy upstream error';
    void pool
      .query(
        `INSERT INTO captured_requests (
           method, url, request_headers, request_body,
           response_status, response_headers, response_body,
           duration_ms, is_failure, correlation_id
         )
         VALUES ($1, $2, $3::jsonb, $4::jsonb, NULL, '{}'::jsonb, $5::jsonb, $6, TRUE, $7)`,
        [
          req.method.toUpperCase(),
          targetUrl,
          toJsonbParam(redactSensitiveData(fwdHeaders)) ?? '{}',
          toJsonbParam(redactSensitiveData(reqBodyForLog)),
          toJsonbParam({ error: message }),
          durationMs,
          correlationId,
        ]
      )
      .catch(() => {});
    res.status(502).json({ error: 'Proxy upstream unreachable', detail: message, correlationId });
  }
});

app.listen(PROXY_PORT, () => {
  console.log(`ReplayForge Capture Proxy listening on http://localhost:${PROXY_PORT} -> ${PROXY_TARGET}`);
});