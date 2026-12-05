import request from 'supertest';
import { describe, expect, it } from 'vitest';

import type { GenerationInput } from '../src/domain/types';
import { LlmProviderError, LlmTimeoutError } from '../src/llm/errors';
import {
  GigaChatClient,
  type GigaChatConfigLike,
  type HttpRequestOptions,
  type HttpResponse,
} from '../src/llm/gigachat';
import { buildTestApp, login, transformPayload } from './helpers';

function config(overrides: Partial<GigaChatConfigLike> = {}): GigaChatConfigLike {
  return {
    authKey: 'secret-auth-key',
    scope: 'GIGACHAT_API_PERS',
    oauthUrl: 'https://oauth.test/api/v2/oauth',
    apiBaseUrl: 'https://api.test/v1',
    model: 'GigaChat-2',
    timeoutMs: 5000,
    queueWaitMs: 5000,
    temperature: 0.8,
    maxTokens: 700,
    jsonMode: false,
    userAgent: 'style-adapter-test/1.0',
    ...overrides,
  };
}

function input(overrides: Partial<GenerationInput> = {}): GenerationInput {
  return {
    text: 'Встреча с Анной в 15:00.',
    preset: 'boss',
    tone: 'neutral',
    lengthMode: 'same',
    formality: 80,
    factsMode: 'preserve',
    entities: [
      { type: 'name', value: 'Анной' },
      { type: 'number', value: '15:00' },
    ],
    ...overrides,
  };
}

interface RecordedCall {
  options: HttpRequestOptions;
}

function jsonResponse(status: number, payload: unknown): HttpResponse {
  return { status, body: JSON.stringify(payload) };
}

function chatResponse(...variants: string[]): HttpResponse {
  return jsonResponse(200, {
    choices: [
      {
        message: {
          role: 'assistant',
          content: JSON.stringify({ variants: variants.map((text) => ({ text })) }),
        },
        finish_reason: 'stop',
      },
    ],
    usage: { prompt_tokens: 11, completion_tokens: 22, total_tokens: 33 },
  });
}

/** Транспорт, который отдаёт заранее заданные ответы и записывает запросы. */
function fakeTransport(responses: Array<HttpResponse | Error>) {
  const calls: RecordedCall[] = [];
  let index = 0;
  const request = async (options: HttpRequestOptions): Promise<HttpResponse> => {
    calls.push({ options });
    const next = responses[Math.min(index, responses.length - 1)];
    index += 1;
    if (next instanceof Error) throw next;
    return next;
  };
  return { request, calls };
}

describe('GigaChatClient', () => {
  it('получает токен, отправляет запрос с Bearer и User-Agent и возвращает 2 варианта', async () => {
    const transport = fakeTransport([
      jsonResponse(200, { access_token: 'token-1', expires_at: Date.now() + 30 * 60_000 }),
      chatResponse('Первый вариант', 'Второй вариант'),
    ]);
    const client = new GigaChatClient(config(), { request: transport.request });

    const result = await client.generate(input());

    expect(result.variants).toEqual(['Первый вариант', 'Второй вариант']);
    expect(result.usage).toMatchObject({
      promptTokens: 11,
      completionTokens: 22,
      totalTokens: 33,
      estimated: false,
    });
    expect(transport.calls).toHaveLength(2);

    const oauth = transport.calls[0].options;
    expect(oauth.url).toBe('https://oauth.test/api/v2/oauth');
    expect(oauth.method).toBe('POST');
    expect(oauth.headers.Authorization).toBe('Basic secret-auth-key');
    expect(oauth.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(oauth.headers.RqUID).toMatch(/^[0-9a-f-]{36}$/u);
    expect(oauth.body).toBe('scope=GIGACHAT_API_PERS');

    const chat = transport.calls[1].options;
    expect(chat.url).toBe('https://api.test/v1/chat/completions');
    expect(chat.headers.Authorization).toBe('Bearer token-1');
    expect(chat.headers['User-Agent']).toBe('style-adapter-test/1.0');

    const payload = JSON.parse(chat.body as string) as {
      model: string;
      messages: Array<{ role: string; content: string }>;
      temperature: number;
      max_tokens: number;
    };
    expect(payload.model).toBe('GigaChat-2');
    expect(payload.messages[0].role).toBe('system');
    expect(payload.messages[1].role).toBe('user');
    expect(payload.messages[1].content).toContain('Встреча с Анной');
    expect(payload.temperature).toBe(0.8);
    expect(payload.max_tokens).toBe(700);
    expect(payload).not.toHaveProperty('response_format');
  });

  it('оценивает токены, если провайдер не вернул usage', async () => {
    const transport = fakeTransport([
      jsonResponse(200, { access_token: 'token-1', expires_at: Date.now() + 30 * 60_000 }),
      jsonResponse(200, {
        choices: [
          {
            message: {
              content: JSON.stringify({ variants: [{ text: 'Первый' }, { text: 'Второй' }] }),
            },
            finish_reason: 'stop',
          },
        ],
      }),
    ]);
    const client = new GigaChatClient(config(), { request: transport.request });

    const result = await client.generate(input());
    expect(result.usage.estimated).toBe(true);
    expect(result.usage.totalTokens).toBeGreaterThan(0);
    expect(result.usage.totalTokens).toBe(
      result.usage.promptTokens + result.usage.completionTokens,
    );
  });

  it('кэширует токен между запросами', async () => {
    const transport = fakeTransport([
      jsonResponse(200, { access_token: 'token-1', expires_at: Date.now() + 30 * 60_000 }),
      chatResponse('A', 'B'),
      chatResponse('C', 'D'),
    ]);
    const client = new GigaChatClient(config(), { request: transport.request });

    await client.generate(input());
    await client.generate(input());

    expect(transport.calls.filter((call) => call.options.url.includes('oauth'))).toHaveLength(1);
    expect(transport.calls.filter((call) => call.options.url.includes('chat'))).toHaveLength(2);
  });

  it('обновляет токен по 401 и повторяет запрос', async () => {
    const transport = fakeTransport([
      jsonResponse(200, { access_token: 'old-token', expires_at: Date.now() + 30 * 60_000 }),
      jsonResponse(401, { status: 401, message: 'Unauthorized' }),
      jsonResponse(200, { access_token: 'new-token', expires_at: Date.now() + 30 * 60_000 }),
      chatResponse('A', 'B'),
    ]);
    const client = new GigaChatClient(config(), { request: transport.request });

    const result = await client.generate(input());
    expect(result.variants).toEqual(['A', 'B']);

    const chatCalls = transport.calls.filter((call) => call.options.url.includes('chat'));
    expect(chatCalls[0].options.headers.Authorization).toBe('Bearer old-token');
    expect(chatCalls[1].options.headers.Authorization).toBe('Bearer new-token');
  });

  it('маппит 429 в rate_limited', async () => {
    const transport = fakeTransport([
      jsonResponse(200, { access_token: 'token', expires_at: Date.now() + 30 * 60_000 }),
      jsonResponse(429, { status: 429, message: 'Too Many Requests' }),
    ]);
    const client = new GigaChatClient(config(), { request: transport.request });

    await expect(client.generate(input())).rejects.toMatchObject({
      name: 'LlmProviderError',
      reason: 'rate_limited',
    });
  });

  it('маппит 402 и 403 в понятные причины', async () => {
    const paid = fakeTransport([
      jsonResponse(200, { access_token: 'token', expires_at: Date.now() + 30 * 60_000 }),
      jsonResponse(402, { status: 402, message: 'Payment Required' }),
    ]);
    await expect(
      new GigaChatClient(config(), { request: paid.request }).generate(input()),
    ).rejects.toMatchObject({ reason: 'payment_required' });

    const forbidden = fakeTransport([
      jsonResponse(200, { access_token: 'token', expires_at: Date.now() + 30 * 60_000 }),
      jsonResponse(403, { status: 403, message: 'Unauthorized' }),
    ]);
    await expect(
      new GigaChatClient(config(), { request: forbidden.request }).generate(input()),
    ).rejects.toMatchObject({ reason: 'forbidden' });
  });

  it('ошибка получения токена не раскрывает ключ', async () => {
    const transport = fakeTransport([jsonResponse(401, { code: 4, message: "Can't decode" })]);
    const client = new GigaChatClient(config(), { request: transport.request });

    const error = await client.generate(input()).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LlmProviderError);
    expect(String((error as Error).message)).not.toContain('secret-auth-key');
  });

  it('невалидный токен-ответ даёт provider error', async () => {
    const transport = fakeTransport([jsonResponse(200, { expires_at: 1 })]);
    const client = new GigaChatClient(config(), { request: transport.request });

    await expect(client.generate(input())).rejects.toMatchObject({
      reason: 'oauth_invalid_response',
    });
  });

  it('менее двух вариантов считается ошибкой', async () => {
    const transport = fakeTransport([
      jsonResponse(200, { access_token: 'token', expires_at: Date.now() + 30 * 60_000 }),
      jsonResponse(200, {
        choices: [{ message: { content: JSON.stringify({ variants: [{ text: 'Один' }] }) } }],
      }),
    ]);
    const client = new GigaChatClient(config(), { request: transport.request });

    await expect(client.generate(input())).rejects.toMatchObject({ reason: 'invalid_format' });
  });

  it('обрезанный ответ (finish_reason=length) даёт truncated_response', async () => {
    const transport = fakeTransport([
      jsonResponse(200, { access_token: 'token', expires_at: Date.now() + 30 * 60_000 }),
      jsonResponse(200, {
        choices: [
          { message: { content: '{"variants":[{"text":"Один"' }, finish_reason: 'length' },
        ],
      }),
    ]);
    const client = new GigaChatClient(config(), { request: transport.request });

    await expect(client.generate(input())).rejects.toMatchObject({ reason: 'truncated_response' });
  });

  it('сетевой таймаут пробрасывается как LlmTimeoutError', async () => {
    const transport = fakeTransport([new LlmTimeoutError()]);
    const client = new GigaChatClient(config(), { request: transport.request });

    await expect(client.generate(input())).rejects.toBeInstanceOf(LlmTimeoutError);
  });

  it('TLS-ошибка маппится в tls_certificate', async () => {
    const error = Object.assign(new Error('self-signed certificate in certificate chain'), {
      code: 'SELF_SIGNED_CERT_IN_CHAIN',
    });
    const transport = fakeTransport([error]);
    const client = new GigaChatClient(config(), { request: transport.request });

    await expect(client.generate(input())).rejects.toMatchObject({ reason: 'tls_certificate' });
  });

  it('сериализует параллельные запросы (физлицам доступен 1 поток)', async () => {
    let active = 0;
    let maxActive = 0;
    const request = async (options: HttpRequestOptions): Promise<HttpResponse> => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      if (options.url.includes('oauth')) {
        return jsonResponse(200, { access_token: 'token', expires_at: Date.now() + 30 * 60_000 });
      }
      return chatResponse('A', 'B');
    };
    const client = new GigaChatClient(config(), { request });

    await Promise.all([client.generate(input()), client.generate(input()), client.generate(input())]);
    expect(maxActive).toBe(1);
  });

  it('добавляет response_format только при jsonMode=true', async () => {
    const transport = fakeTransport([
      jsonResponse(200, { access_token: 'token', expires_at: Date.now() + 30 * 60_000 }),
      chatResponse('A', 'B'),
    ]);
    const client = new GigaChatClient(config({ jsonMode: true }), { request: transport.request });

    await client.generate(input());
    const chat = transport.calls[1].options;
    expect(JSON.parse(chat.body as string).response_format).toEqual({ type: 'json_object' });
  });

  it('не пишет ключ авторизации в логи при ошибке', async () => {
    const secret = 'super-secret-gigachat-key';
    const transport = fakeTransport([jsonResponse(401, { code: 4, message: "Can't decode" })]);
    const client = new GigaChatClient(config({ authKey: secret }), { request: transport.request });
    const { app, logger } = buildTestApp({ llm: client });

    const token = await login(app);
    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());

    expect(response.status).toBe(502);
    expect(response.body.limit.used).toBe(0);
    expect(JSON.stringify(logger.events)).not.toContain(secret);
    expect(JSON.stringify(response.body)).not.toContain(secret);
  });
});
