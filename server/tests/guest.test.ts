import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { buildTestApp, FakeLlm, login, transformPayload } from './helpers';

interface GuestSession {
  token: string;
  user: { username: string };
  limit: { limit: number; used: number; remaining: number; resetAt: string };
}

async function createGuest(app: Express): Promise<GuestSession> {
  const response = await request(app).post('/api/auth/guest');
  expect(response.status).toBe(200);
  return response.body as GuestSession;
}

describe('гостевой режим', () => {
  it('выдаёт уникальный подписанный токен и гостевой лимит', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });

    const first = await createGuest(app);
    const second = await createGuest(app);

    expect(first.token).not.toBe('guest-session');
    expect(first.token.split('.')).toHaveLength(3);
    expect(first.token).not.toBe(second.token);
    expect(first.user.username).toBe('Гость');
    expect(first.limit).toMatchObject({ limit: 5, used: 0, remaining: 5 });
    expect(new Date(first.limit.resetAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('статичный токен guest-session больше не принимается', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });

    const limit = await request(app)
      .get('/api/limit')
      .set('Authorization', 'Bearer guest-session');
    expect(limit.status).toBe(401);

    const transform = await request(app)
      .post('/api/transform')
      .set('Authorization', 'Bearer guest-session')
      .send(transformPayload());
    expect(transform.status).toBe(401);
  });

  it('гостевое преобразование использует mock, а не основной провайдер', async () => {
    const llm = new FakeLlm((input) => [input.text, input.text]);
    const { app, usageStore } = buildTestApp({ llm });
    const guest = await createGuest(app);

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(transformPayload());

    expect(response.status).toBe(200);
    expect(response.body.variants).toHaveLength(2);
    expect(response.body.limit).toMatchObject({ limit: 5, used: 1, remaining: 4 });
    expect(llm.calls).toBe(0);

    const events = usageStore.recent(1);
    expect(events).toHaveLength(1);
    expect(events[0].provider).toBe('mock');
    expect(events[0].username).toMatch(/^guest:/u);
  });

  it('лимит гостя — 5 запросов и не является общим для всех гостей', async () => {
    const llm = new FakeLlm((input) => [input.text, input.text]);
    const { app } = buildTestApp({ llm });
    const firstGuest = await createGuest(app);
    const secondGuest = await createGuest(app);

    for (let index = 0; index < 5; index += 1) {
      const ok = await request(app)
        .post('/api/transform')
        .set('Authorization', `Bearer ${firstGuest.token}`)
        .send(transformPayload());
      expect(ok.status).toBe(200);
      expect(ok.body.limit.limit).toBe(5);
    }

    const blocked = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${firstGuest.token}`)
      .send(transformPayload());
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toBe('limit_exceeded');
    expect(blocked.body.limit).toMatchObject({ limit: 5, used: 5, remaining: 0 });

    const otherGuest = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${secondGuest.token}`)
      .send(transformPayload());
    expect(otherGuest.status).toBe(200);
    expect(otherGuest.body.limit).toMatchObject({ limit: 5, used: 1, remaining: 4 });
    expect(llm.calls).toBe(0);
  });

  it('/api/auth/me и /api/limit возвращают гостю его лимит и имя', async () => {
    const { app } = buildTestApp({ llm: new FakeLlm((input) => [input.text, input.text]) });
    const guest = await createGuest(app);

    await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${guest.token}`)
      .send(transformPayload());

    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${guest.token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.username).toBe('Гость');
    expect(me.body.limit).toMatchObject({ limit: 5, used: 1, remaining: 4 });

    const limit = await request(app)
      .get('/api/limit')
      .set('Authorization', `Bearer ${guest.token}`);
    expect(limit.status).toBe(200);
    expect(limit.body.limit).toMatchObject({ limit: 5, used: 1, remaining: 4 });
  });

  it('обычный пользователь по-прежнему использует основной провайдер и свой лимит', async () => {
    const llm = new FakeLlm((input) => [input.text, input.text]);
    const { app } = buildTestApp({ llm });
    const guest = await createGuest(app);
    const token = await login(app);

    const response = await request(app)
      .post('/api/transform')
      .set('Authorization', `Bearer ${token}`)
      .send(transformPayload());

    expect(response.status).toBe(200);
    expect(response.body.limit.limit).toBe(3);
    expect(llm.calls).toBe(1);

    const guestMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${guest.token}`);
    expect(guestMe.body.limit.used).toBe(0);
  });
});
