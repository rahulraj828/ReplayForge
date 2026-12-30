import { describe, expect, it } from 'vitest';
import { redactSensitiveData, redactString, stripRedactedHeaders } from '../src/utils/redactor';
import { evaluateAssertions } from '../src/utils/assertions';
import { computeJsonDiff } from '../src/utils/jsonDiff';
import { classifyFlakiness, computePercentiles } from '../src/utils/stats';
import { parseCurlCommand, parseOpenApiSpec } from '../src/utils/importers';

describe('redactor', () => {
  it('masks sensitive keys and value-level secrets without corrupting order IDs', () => {
    const output = redactSensitiveData({
      Authorization: 'Bearer super-secret-jwt',
      nested: { password: '123', orderId: 'ORD-1798646243037' },
      note: 'User a@b.co leaked eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.abcdef123456',
    }) as Record<string, unknown>;

    expect(output.Authorization).toBe('[REDACTED]');
    expect((output.nested as Record<string, unknown>).password).toBe('[REDACTED]');
    expect((output.nested as Record<string, unknown>).orderId).toBe('ORD-1798646243037');
    expect(String(output.note)).toContain('[REDACTED_EMAIL]');
    expect(String(output.note)).toContain('[REDACTED_JWT]');
  });

  it('masks Luhn-valid credit cards embedded in free text', () => {
    expect(redactString('Declined card 4111-1111-1111-1111')).toContain('[REDACTED_CARD]');
  });

  it('strips redacted placeholders before replay', () => {
    expect(stripRedactedHeaders({ Authorization: '[REDACTED]', Accept: 'application/json' }))
      .toEqual({ Accept: 'application/json' });
  });
});

describe('assertions', () => {
  it('evaluates nested dot-path rules accurately', () => {
    const res = evaluateAssertions(
      [
        { type: 'status', expected: 201 },
        { type: 'field_equals', path: 'orders.0.status', expected: 'CONFIRMED' },
        { type: 'field_type', path: 'totalPrice', expected: 'number' },
        { type: 'max_latency_ms', expected: 200 },
      ],
      201,
      { orders: [{ status: 'CONFIRMED' }], totalPrice: 2500 },
      45
    );
    expect(res.every((r) => r.passed)).toBe(true);
  });
});

describe('jsonDiff', () => {
  it('ignores volatile paths including array wildcards', () => {
    const diff = computeJsonDiff(
      { orderId: 'ORD-1', total_price: 499, items: [{ id: 1, qty: 2 }] },
      { orderId: 'ORD-2', totalPrice: 499, items: [{ id: 9, qty: 2 }] },
      ['orderId', 'items.*.id']
    );
    expect(diff.added.map((x) => x.path)).toEqual(['totalPrice']);
    expect(diff.removed.map((x) => x.path)).toEqual(['total_price']);
    expect(diff.changed).toHaveLength(0);
  });
});

describe('stats', () => {
  it('calculates latency percentiles and flaky labels', () => {
    const stats = computePercentiles([10, 20, 30, 40, 100]);
    expect(stats.p50).toBe(30);
    expect(stats.p95).toBe(100);
    expect(classifyFlakiness(3, 5)).toBe('FLAKY');
    expect(classifyFlakiness(5, 5)).toBe('STABLE_PASS');
    expect(classifyFlakiness(0, 5)).toBe('STABLE_FAIL');
  });
});

describe('importers', () => {
  it('parses cURL commands and OpenAPI specs', () => {
    const parsed = parseCurlCommand(
      `curl -X POST 'http://localhost:5001/api/orders' -H 'Authorization: Bearer abc' -d '{"item":"Book"}'`
    );
    expect(parsed.method).toBe('POST');
    expect(parsed.headers.Authorization).toBe('Bearer abc');
    expect(parsed.body).toEqual({ item: 'Book' });

    const ops = parseOpenApiSpec({
      servers: [{ url: 'http://localhost:5001' }],
      paths: {
        '/api/items': {
          get: {
            summary: 'List Items',
            responses: {
              '200': {
                content: {
                  'application/json': {
                    schema: { required: ['items'], properties: { items: { type: 'array' } } },
                  },
                },
              },
            },
          },
        },
      },
    });
    expect(ops[0].assertions).toContainEqual({ type: 'has_field', path: 'items' });
  });
});