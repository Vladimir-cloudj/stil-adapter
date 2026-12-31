import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { LlmProviderError, LlmTimeoutError } from '../src/llm/errors';
import { MAX_VARIANT_CHARS } from '../src/llm/limits';
import { buildTestApp, FakeLlm, login, transformPayload } from './helpers';

describe('auth', () => {
  it('логинит тестового пользователя и отдаёт лимит', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });

    const response = await request(app)
      .post('/api/auth/login')
      .send({ username: 'Max', password: 'Max12345' });

    expect(response.status).toBe(200);
    expect(response.body.user.username).toBe('Max');
    expect(response.body.token).toBeTypeOf('string');
    expect(response.body.limit).toMatchObject({ limit: 3, used: 0, remaining: 3 });
  });

  it('логин без учёта регистра', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });
    const response = await request(app)
      .post('/api/auth/login')
      .send({ username: 'max', password: 'Max12345' });
    expect(response.status).toBe(200);
  });

  it('отклоняет неверный пароль', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });
    const response = await request(app)
      .post('/api/auth/login')
      .send({ username: 'Max', password: 'wrong' });

    expect(response.status).toBe(401);
    expect(response.body.error).toBe('invalid_credentials');
  });

  it('защищает преобразование токеном', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });
    const response = await request(app).post('/api/transform').send(transformPayload());
    expect(response.status).toBe(401);
  });

  it('/me возвращает пользователя и лимит', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });
    const token = await login(app);

    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(response.body.user.username).toBe('Max');
    expect(response.body.limit.remaining).toBe(3);
  });
});

describe('POST /api/transform — валидация', () => {
  it('пустой ввод отклоняется', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });
    const token = await login(app);

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload({ text: '   ' }));

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('empty_input');
  });

  it('больше 60 слов отклоняется', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });
    const token = await login(app);
    const longText = Array.from({ length: 61 }, () => 'слово').join(' ');

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload({ text: longText }));

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('too_long');
  });

  it('некорректные настройки отклоняются', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });
    const token = await login(app);

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...transformPayload(), formality: 150 });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('validation');
  });

  it('удалённый пресет «дневник» отклоняется', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });
    const token = await login(app);

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...transformPayload(), preset: 'diary' });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('validation');
  });
});

describe('POST /api/transform — успешный сценарий', () => {
  it('возвращает 2 варианта, бейджи сущностей и остаток лимита', async () => {
    const { app, logger, usageStore } = buildTestApp({
      llm: new FakeLlm((input) => [input.text, `Дружелюбно: ${input.text}`]),
    });
    const token = await login(app);

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());

    expect(response.status).toBe(200);
    expect(response.body.variants).toHaveLength(2);
    expect(response.body.variants[0].text).toContain('Встреча с Анной');
    expect(response.body.limit).toMatchObject({ used: 1, remaining: 2 });

    const entities = response.body.variants[0].entities as Array<{ type: string; value: string; preserved: boolean }>;
    expect(entities.some((entity) => entity.type === 'name' && entity.value === 'Анной')).toBe(true);
    expect(entities.some((entity) => entity.type === 'number' && entity.value === '15:00')).toBe(true);
    expect(entities.every((entity) => entity.preserved)).toBe(true);

    expect(logger.events.some((event) => event.event === 'transform_success')).toBe(true);
    expect(usageStore.recent(1)[0]).toMatchObject({
      username: 'Max',
      totalTokens: 30,
      provider: 'fake',
    });
  });

  it('помечает потерянные сущности как несохранённые', async () => {
    const { app } = buildTestApp({
      llm: new FakeLlm(() => ['Созвон завтра.', 'Встреча в 15:00.']),
    });
    const token = await login(app);

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());

    const firstVariant = response.body.variants[0].entities as Array<{ value: string; preserved: boolean }>;
    const nameEntity = firstVariant.find((entity) => entity.value === 'Анной');
    expect(nameEntity?.preserved).toBe(false);
  });

  it('не пишет текст пользователя в логи', async () => {
    const { app, logger } = buildTestApp({
      llm: new FakeLlm((input) => [input.text, input.text]),
    });
    const token = await login(app);
    const marker = 'СЕКРЕТНЫЙМАРКЕР';

    await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload({ text: `Встреча с Анной в 15:00. ${marker}` }));

    expect(JSON.stringify(logger.events)).not.toContain(marker);
  });
});

describe('POST /api/transform — лимит', () => {
  it('после исчерпания возвращает 429 с временем сброса и не вызывает LLM', async () => {
    const llm = new FakeLlm((input) => [input.text, input.text]);
    const { app } = buildTestApp({ llm, dailyLimit: 2 });
    const token = await login(app);

    const first = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());
    const second = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());
    const third = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
    expect(third.body.error).toBe('limit_exceeded');
    expect(third.body.limit.remaining).toBe(0);
    expect(new Date(third.body.limit.resetAt).getTime()).toBeGreaterThan(Date.now());
    expect(llm.calls).toBe(2);
  });

  it('повторная генерация считается отдельным запросом', async () => {
    const llm = new FakeLlm((input) => [input.text, input.text]);
    const { app } = buildTestApp({ llm, dailyLimit: 5 });
    const token = await login(app);

    await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());
    await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());

    const limit = await request(app).get('/api/limit').set('Authorization', `Bearer ${token}`);
    expect(limit.body.limit).toMatchObject({ used: 2, remaining: 3 });
    expect(llm.calls).toBe(2);
  });
});

describe('POST /api/transform — ошибки провайдера', () => {
  it('таймаут даёт 504 и не списывает попытку', async () => {
    const { app, limitStore, usageStore } = buildTestApp({
      llm: new FakeLlm(async () => {
        throw new LlmTimeoutError();
      }),
    });
    const token = await login(app);

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());

    expect(response.status).toBe(504);
    expect(response.body.error).toBe('timeout');
    expect(response.body.limit.used).toBe(0);
    expect(limitStore.status('Max').used).toBe(0);
    expect(usageStore.recent(1)).toHaveLength(0);
  });

  it('сбой провайдера даёт 502 и не списывает попытку', async () => {
    const { app, logger } = buildTestApp({
      llm: new FakeLlm(async () => {
        throw new LlmProviderError('http_500');
      }),
    });
    const token = await login(app);

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());

    expect(response.status).toBe(502);
    expect(response.body.error).toBe('provider_error');
    expect(response.body.limit.used).toBe(0);
    expect(logger.events.some((event) => event.event === 'transform_provider_error')).toBe(true);
  });

  it('отклоняет слишком длинный ответ LLM и возвращает попытку', async () => {
    const { app, logger } = buildTestApp({
      llm: new FakeLlm(() => ['а'.repeat(MAX_VARIANT_CHARS + 1), 'Короткий вариант']),
    });
    const token = await login(app);

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());

    expect(response.status).toBe(502);
    expect(response.body.error).toBe('provider_error');
    expect(response.body.limit.used).toBe(0);
    expect(
      logger.events.some(
        (event) => event.event === 'transform_provider_error' && event.meta?.reason === 'response_too_long',
      ),
    ).toBe(true);
  });

  it('один вариант от провайдера считается ошибкой', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm(() => ['только один']) });
    const token = await login(app);

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());

    expect(response.status).toBe(502);
    expect(response.body.limit.used).toBe(0);
  });
});

describe('персистентность состояния', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('лимит и статистика переживают рестарт приложения', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'style-adapter-state-'));
    tempDirs.push(dir);
    const limitFile = path.join(dir, 'limits.json');
    const usageFile = path.join(dir, 'usage.json');

    const first = buildTestApp({
      llm: new FakeLlm((input) => [input.text, `${input.text}!`]),
      limitFile,
      usageFile,
    });
    const token = await login(first.app);
    const response = await request(first.app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());
    expect(response.status).toBe(200);

    const second = buildTestApp({
      llm: new FakeLlm((input) => [input.text, `${input.text}!`]),
      limitFile,
      usageFile,
    });
    const tokenAfterRestart = await login(second.app);

    const limitResponse = await request(second.app)
      .get('/api/limit')
      .set('Authorization', `Bearer ${tokenAfterRestart}`);
    expect(limitResponse.status).toBe(200);
    expect(limitResponse.body.limit).toMatchObject({ limit: 3, used: 1, remaining: 2 });
    expect(second.usageStore.today().requests).toBe(1);
  });
});

describe('GET /api/health', () => {
  it('публично отдаёт статус и имя провайдера', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.provider).toBe('fake');
    expect(response.body.limits).toMatchObject({ dailyLimit: 3, maxWords: 60 });
  });
});

describe('обработчик ошибок тела запроса', () => {
  it('тело больше лимита отдаёт 413, а не 500', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });
    const token = await login(app);

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(transformPayload({ text: 'а'.repeat(40_000) })));

    expect(response.status).toBe(413);
    expect(response.body.error).toBe('payload_too_large');
  });

  it('битый JSON отдаёт 400 invalid_json', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });
    const token = await login(app);

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/json')
      .send('{не json');

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('invalid_json');
  });
});
