import { ALLOWED_METHODS } from './httpExecutor';
import type { AssertionRule } from './assertions';

export interface ParsedCurl {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

function tokenizeShell(input: string): string[] {
  const normalized = input.replace(/\\\r?\n/g, ' ').replace(/\^\r?\n/g, ' ').trim();
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else if (ch === '\\' && quote === '"' && i + 1 < normalized.length) {
        current += normalized[++i];
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

export function parseCurlCommand(raw: string): ParsedCurl {
  const tokens = tokenizeShell(raw);
  if (tokens.length === 0) throw new Error('Empty cURL command');
  const start = tokens[0].toLowerCase() === 'curl' ? 1 : 0;

  let method = '';
  let url = '';
  const headers: Record<string, string> = {};
  let bodyRaw: string | null = null;

  for (let i = start; i < tokens.length; i++) {
    const t = tokens[i];
    if ((t === '-X' || t === '--request') && tokens[i + 1]) {
      method = tokens[++i].toUpperCase();
    } else if ((t === '-H' || t === '--header') && tokens[i + 1]) {
      const pair = tokens[++i];
      const idx = pair.indexOf(':');
      if (idx > 0) {
        headers[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
      }
    } else if (
      (t === '-d' || t === '--data' || t === '--data-raw' || t === '--data-binary') &&
      tokens[i + 1]
    ) {
      bodyRaw = tokens[++i];
    } else if (t === '--url' && tokens[i + 1]) {
      url = tokens[++i];
    } else if (!t.startsWith('-') && /^https?:\/\//i.test(t)) {
      url = t;
    }
  }

  if (!url) throw new Error('Could not find an http:// or https:// URL in cURL command');
  if (!method) method = bodyRaw !== null ? 'POST' : 'GET';
  if (!ALLOWED_METHODS.has(method)) throw new Error(`Unsupported HTTP method: ${method}`);

  let body: unknown = null;
  if (bodyRaw !== null) {
    try {
      body = JSON.parse(bodyRaw);
    } catch {
      body = { rawText: bodyRaw };
    }
  }

  return { method, url, headers, body };
}

function shellEscapeSingle(value: string): string {
  return value.replace(/'/g, "'\\''");
}

export function toCurlCommand(capture: {
  method: string;
  url: string;
  request_headers?: Record<string, unknown> | null;
  request_body?: unknown;
}): string {
  const parts = [`curl -X ${capture.method.toUpperCase()} '${shellEscapeSingle(capture.url)}'`];
  const headers = capture.request_headers ?? {};
  for (const [key, val] of Object.entries(headers)) {
    if (val === undefined || val === null) continue;
    const str = String(val);
    const display = str.includes('[REDACTED')
      ? `<YOUR_${key.toUpperCase().replace(/[^A-Z0-9]/g, '_')}>`
      : str;
    parts.push(`  -H '${shellEscapeSingle(`${key}: ${display}`)}'`);
  }
  if (capture.request_body !== null && capture.request_body !== undefined) {
    parts.push(`  -d '${shellEscapeSingle(JSON.stringify(capture.request_body))}'`);
  }
  return parts.join(' \\\n');
}

export interface OpenApiImportedItem {
  name: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
  assertions: AssertionRule[];
}

export function parseOpenApiSpec(spec: unknown, baseUrlOverride?: string): OpenApiImportedItem[] {
  if (!spec || typeof spec !== 'object') throw new Error('OpenAPI document must be a JSON object');
  const doc = spec as {
    servers?: Array<{ url?: string }>;
    paths?: Record<string, Record<string, Record<string, unknown>>>;
  };
  if (!doc.paths || typeof doc.paths !== 'object') {
    throw new Error('OpenAPI document is missing a "paths" object');
  }

  const rawBase = baseUrlOverride?.trim() || doc.servers?.[0]?.url?.trim() || 'http://localhost:5001';
  const baseUrl = rawBase.replace(/\/+$/, '');
  const items: OpenApiImportedItem[] = [];

  for (const [routePath, pathObj] of Object.entries(doc.paths)) {
    if (!pathObj || typeof pathObj !== 'object') continue;
    for (const [m, op] of Object.entries(pathObj)) {
      const method = m.toUpperCase();
      if (!ALLOWED_METHODS.has(method)) continue;

      const summary =
        typeof op?.summary === 'string' && op.summary.trim()
          ? op.summary.trim()
          : `${method} ${routePath}`;

      const responses = (op?.responses ?? {}) as Record<
        string,
        {
          content?: Record<
            string,
            { schema?: { required?: string[]; properties?: Record<string, { type?: string }> } }
          >;
        }
      >;

      const okCode = Object.keys(responses).find((code) => /^2\d\d$/.test(code));
      const assertions: AssertionRule[] = okCode
        ? [{ type: 'status', expected: Number(okCode) }]
        : [{ type: 'status_range', expected: { min: 200, max: 299 } }];

      const okSchema = okCode ? responses[okCode]?.content?.['application/json']?.schema : undefined;
      if (okSchema?.required && Array.isArray(okSchema.required)) {
        for (const reqField of okSchema.required.slice(0, 6)) {
          assertions.push({ type: 'has_field', path: reqField });
          const propType = okSchema.properties?.[reqField]?.type;
          if (propType && ['string', 'number', 'boolean', 'object', 'array'].includes(propType)) {
            assertions.push({ type: 'field_type', path: reqField, expected: propType });
          }
        }
      }

      const normalizedPath = routePath.replace(/\{([^}]+)\}/g, '1');
      items.push({
        name: summary,
        method,
        url: `${baseUrl}${normalizedPath.startsWith('/') ? normalizedPath : `/${normalizedPath}`}`,
        headers: { 'Content-Type': 'application/json' },
        body: ['POST', 'PUT', 'PATCH'].includes(method) ? {} : null,
        assertions,
      });
    }
  }

  if (items.length === 0) throw new Error('No valid HTTP operations found in OpenAPI spec');
  return items;
}

export function buildMarkdownBugReport(capture: {
  id: string;
  method: string;
  url: string;
  response_status: number | null;
  duration_ms: number | null;
  correlation_id: string | null;
  request_headers: Record<string, unknown>;
  request_body: unknown;
  response_body: unknown;
  created_at: string;
}): string {
  const fence = '`'.repeat(3);
  const curl = toCurlCommand(capture);
  return [
    `## Bug Report: ${capture.method} ${capture.url} returned HTTP ${capture.response_status ?? 'NO_RESPONSE'}`,
    '',
    `- **Capture ID:** \`${capture.id}\``,
    `- **Correlation ID:** \`${capture.correlation_id ?? 'N/A'}\``,
    `- **Status:** \`${capture.response_status ?? 'NETWORK_ERROR'}\``,
    `- **Latency:** \`${capture.duration_ms ?? 0} ms\``,
    `- **Captured At:** ${capture.created_at}`,
    '',
    '### Reproduction (cURL)',
    `${fence}bash`,
    curl,
    fence,
    '',
    '### Request Body (Redacted)',
    `${fence}json`,
    JSON.stringify(capture.request_body ?? null, null, 2),
    fence,
    '',
    '### Response Body',
    `${fence}json`,
    JSON.stringify(capture.response_body ?? null, null, 2),
    fence,
    '',
    '_Generated by ReplayForge — secrets automatically redacted._',
  ].join('\n');
}