const SENSITIVE_KEYS = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
  'api-key',
  'api_key',
  'password',
  'passwd',
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'secret',
  'client_secret',
  'cvv',
  'card_number',
]);

export function redactSensitiveData(data: unknown): unknown {
  if (data === null || data === undefined) return data;
  if (Array.isArray(data)) return data.map(redactSensitiveData);

  if (typeof data === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      result[key] = SENSITIVE_KEYS.has(key.toLowerCase())
        ? '[REDACTED]'
        : redactSensitiveData(value);
    }
    return result;
  }

  return data;
}

export function stripRedactedHeaders(
  headers: Record<string, unknown> | null | undefined
): Record<string, string> {
  const clean: Record<string, string> = {};
  if (!headers || typeof headers !== 'object') return clean;

  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (lower === 'host' || lower === 'content-length') continue;
    if (value === '[REDACTED]' || value === null || value === undefined) continue;
    clean[key] = String(value);
  }
  return clean;
}
