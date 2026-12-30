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
  'pan',
  'ssn',
  'otp',
]);

const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b/g;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const API_KEY_RE = /\b(?:sk|pk|ghp|gho|xoxb|AIza)[A-Za-z0-9_-]{12,}\b/g;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_RE = /(?<![\w-])(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?![\w-])/g;
const CARD_CANDIDATE_RE = /(?<![A-Za-z0-9-])(?:4\d{3}|5[1-5]\d{2}|3[47]\d{2}|6(?:011|5\d{2}))[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{1,7}(?![A-Za-z0-9-])/g;

function passesLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function redactString(input: string): string {
  if (!input || input === '[REDACTED]') return input;

  return input
    .replace(BEARER_RE, 'Bearer [REDACTED]')
    .replace(JWT_RE, '[REDACTED_JWT]')
    .replace(API_KEY_RE, '[REDACTED_KEY]')
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(PHONE_RE, '[REDACTED_PHONE]')
    .replace(CARD_CANDIDATE_RE, (match) => {
      const digits = match.replace(/[\s-]/g, '');
      return passesLuhn(digits) ? '[REDACTED_CARD]' : match;
    });
}

export function redactSensitiveData(data: unknown): unknown {
  if (data === null || data === undefined) return data;
  if (typeof data === 'string') return redactString(data);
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
    if (value === null || value === undefined) continue;
    const str = String(value);
    if (str.includes('[REDACTED')) continue;
    clean[key] = str;
  }
  return clean;
}