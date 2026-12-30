import { redactSensitiveData } from './redactor';
import type { AssertionRule } from './assertions';

export interface ExplanationResult {
  source: 'gemini' | 'heuristic';
  summary: string;
  probableRootCause: string;
  suggestedFixes: string[];
  suggestedAssertions: AssertionRule[];
}

function heuristicExplain(ctx: {
  method: string;
  url: string;
  status: number | null;
  responseBody: unknown;
  durationMs: number | null;
}): ExplanationResult {
  const status = ctx.status;
  const bodyStr = JSON.stringify(ctx.responseBody ?? '');
  const suggestedAssertions: AssertionRule[] = [
    { type: 'status', expected: status && status < 400 ? status : 200 },
  ];

  if (status === null) {
    return {
      source: 'heuristic',
      summary: `${ctx.method} ${ctx.url} failed with a network error or timeout (${ctx.durationMs ?? 0} ms).`,
      probableRootCause: 'Target service may be offline, unreachable, or exceeded the configured request timeout.',
      suggestedFixes: [
        'Verify the target server port and health endpoint are running.',
        'Check upstream DB/third-party slow queries or increase timeoutMs cautiously.',
      ],
      suggestedAssertions: [{ type: 'max_latency_ms', expected: 1000 }],
    };
  }

  if (status === 401 || status === 403) {
    return {
      source: 'heuristic',
      summary: `Authentication/Authorization rejected the request with HTTP ${status}.`,
      probableRootCause: 'Missing, expired, or redacted auth header/token (or insufficient role permissions).',
      suggestedFixes: [
        'Pass a fresh token via overrideHeaders when replaying redacted captures.',
        'Use a Multi-Step Workflow to fetch a live token before calling protected endpoints.',
      ],
      suggestedAssertions: [{ type: 'status_range', expected: { min: 200, max: 299 } }],
    };
  }

  if (status === 404) {
    return {
      source: 'heuristic',
      summary: `Resource or route not found (HTTP 404) at ${ctx.url}.`,
      probableRootCause: 'Endpoint path changed, resource ID does not exist, or base URL points to the wrong environment.',
      suggestedFixes: [
        'Confirm the path matches the deployed API router and environment base URL.',
        'If testing dynamic IDs, create the resource first via a chained workflow step.',
      ],
      suggestedAssertions,
    };
  }

  if (status >= 500) {
    const hints: string[] = [
      'Inspect server logs using the recorded correlationId to trace the exact stack frame.',
      'Pin a healthy response as Golden Baseline once fixed so future regressions trigger diffs.',
    ];
    if (/discount|undefined|null/i.test(bodyStr)) {
      hints.unshift('Guard against undefined/null values in business-logic helpers (e.g., high-value order paths).');
    }
    return {
      source: 'heuristic',
      summary: `Server-side failure (HTTP ${status}) returned from ${ctx.url}.`,
      probableRootCause:
        bodyStr && bodyStr !== 'null'
          ? `Server returned error payload: ${bodyStr.slice(0, 180)}`
          : 'Unhandled exception or downstream dependency failure inside the target service.',
      suggestedFixes: hints,
      suggestedAssertions: [
        { type: 'status_range', expected: { min: 200, max: 299 } },
        { type: 'max_latency_ms', expected: 500 },
      ],
    };
  }

  if (ctx.responseBody && typeof ctx.responseBody === 'object' && !Array.isArray(ctx.responseBody)) {
    const keys = Object.keys(ctx.responseBody as Record<string, unknown>).slice(0, 3);
    for (const k of keys) {
      suggestedAssertions.push({ type: 'has_field', path: k });
    }
  }

  return {
    source: 'heuristic',
    summary: `Request succeeded with HTTP ${status} in ${ctx.durationMs ?? 0} ms.`,
    probableRootCause: 'No HTTP failure detected. Review JSON diff or latency SLA to verify contract stability.',
    suggestedFixes: [
      'Configure ignoredPaths for volatile fields (orderId, date, correlationId) to reduce diff noise.',
      'Run the Flaky Detector (5x-10x) to confirm stability under repeated execution.',
    ],
    suggestedAssertions,
  };
}

export async function explainFailureWithAI(input: {
  method: string;
  url: string;
  status: number | null;
  requestBody: unknown;
  responseBody: unknown;
  durationMs: number | null;
  diffSummary?: unknown;
}): Promise<ExplanationResult> {
  const safePayload = {
    method: input.method,
    url: input.url,
    status: input.status,
    durationMs: input.durationMs,
    requestBody: redactSensitiveData(input.requestBody),
    responseBody: redactSensitiveData(input.responseBody),
    diffSummary: redactSensitiveData(input.diffSummary ?? null),
  };

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return heuristicExplain(safePayload);
  }

  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
  const prompt = [
    'You are an API reliability engineer analyzing a redacted HTTP failure payload.',
    'Respond ONLY with valid JSON having keys:',
    '{"summary": string, "probableRootCause": string, "suggestedFixes": string[], "suggestedAssertions": [{"type": "status"|"status_range"|"has_field"|"field_equals"|"field_type"|"field_contains"|"max_latency_ms", "path"?: string, "expected"?: any}]}',
    '',
    'Redacted snapshot:',
    JSON.stringify(safePayload, null, 2),
  ].join('\n');

  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
        signal: AbortSignal.timeout(12000),
      }
    );

    if (!resp.ok) return heuristicExplain(safePayload);

    const data = (await resp.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return heuristicExplain(safePayload);

    const parsed = JSON.parse(rawText) as Partial<ExplanationResult>;
    return {
      source: 'gemini',
      summary: String(parsed.summary ?? 'Failure analysis generated.'),
      probableRootCause: String(parsed.probableRootCause ?? 'Review payload and logs.'),
      suggestedFixes: Array.isArray(parsed.suggestedFixes) ? parsed.suggestedFixes.map(String) : [],
      suggestedAssertions: Array.isArray(parsed.suggestedAssertions)
        ? (parsed.suggestedAssertions as AssertionRule[])
        : [],
    };
  } catch {
    return heuristicExplain(safePayload);
  }
}