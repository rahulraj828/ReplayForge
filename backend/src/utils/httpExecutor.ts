import axios, { type Method } from 'axios';
import crypto from 'crypto';

export interface ExecutionRequest {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  correlationId?: string;
}

export interface ExecutionResult {
  responseStatus: number | null;
  responseHeaders: Record<string, unknown>;
  responseBody: unknown;
  durationMs: number;
  isFailure: boolean;
  correlationId: string;
}

export const ALLOWED_METHODS = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);

export function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

export function toJsonbParam(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  return JSON.stringify(value);
}

function normalizeResponseBody(data: unknown): unknown {
  if (data === undefined || data === null || data === '') return null;
  if (typeof data === 'string') {
    try {
      return JSON.parse(data);
    } catch {
      return { rawText: data };
    }
  }
  return data;
}

function normalizeHeaders(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  return JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
}

export async function executeHttpRequest(req: ExecutionRequest): Promise<ExecutionResult> {
  const correlationId = req.correlationId || crypto.randomUUID();
  const outboundHeaders: Record<string, string> = {};

  if (req.headers) {
    for (const [key, value] of Object.entries(req.headers)) {
      const lower = key.toLowerCase();
      if (lower === 'host' || lower === 'content-length') continue;
      outboundHeaders[key] = String(value);
    }
  }

  const hasCorrHeader = Object.keys(outboundHeaders).some(
    (k) => k.toLowerCase() === 'x-correlation-id'
  );
  if (!hasCorrHeader) {
    outboundHeaders['x-correlation-id'] = correlationId;
  }

  const method = req.method.toUpperCase() as Method;
  const timeout = req.timeoutMs && req.timeoutMs > 0 ? req.timeoutMs : 5000;
  const shouldSendBody =
    !['GET', 'HEAD'].includes(method) && req.body !== undefined && req.body !== null;

  const start = performance.now();
  try {
    const response = await axios.request({
      method,
      url: req.url,
      headers: outboundHeaders,
      data: shouldSendBody ? req.body : undefined,
      timeout,
      validateStatus: () => true,
    });

    const durationMs = Math.round(performance.now() - start);
    return {
      responseStatus: response.status,
      responseHeaders: normalizeHeaders(response.headers),
      responseBody: normalizeResponseBody(response.data),
      durationMs,
      isFailure: response.status >= 400,
      correlationId,
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - start);
    const message = err instanceof Error ? err.message : 'Request execution failed';
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? 'NETWORK_ERROR')
        : 'NETWORK_ERROR';

    return {
      responseStatus: null,
      responseHeaders: {},
      responseBody: {
        error: code === 'ECONNABORTED' ? 'Request timed out' : message,
        code,
        timeoutMs: code === 'ECONNABORTED' ? timeout : undefined,
      },
      durationMs,
      isFailure: true,
      correlationId,
    };
  }
}
