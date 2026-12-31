import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { buildTestApp, FakeLlm } from './helpers';

function makeApp(isProduction: boolean) {
  return buildTestApp({
    llm: new FakeLlm((input) => [input.text, input.text]),
    isProduction,
  }).app;
}

describe('заголовки безопасности', () => {
  it('отдаёт базовые заголовки и строгий Content-Security-Policy', async () => {
    const response = await request(makeApp(false)).get('/api/health');

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['referrer-policy']).toBe('no-referrer');

    const csp = response.headers['content-security-policy'];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('https://fonts.googleapis.com');
    expect(csp).toContain('https://fonts.gstatic.com');

    const scriptSrc = csp?.split('; ').find((part) => part.startsWith('script-src'));
    expect(scriptSrc).toBe("script-src 'self'");
  });

  it('не отправляет HSTS вне production', async () => {
    const response = await request(makeApp(false)).get('/api/health');
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  it('в production отправляет HSTS на год', async () => {
    const response = await request(makeApp(true)).get('/api/health');
    expect(response.headers['strict-transport-security']).toBe(
      'max-age=31536000; includeSubDomains',
    );
  });
});
