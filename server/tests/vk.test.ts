import { describe, expect, it } from 'vitest';

import type { VkConfig } from '../src/config';
import type { TokenUsage } from '../src/domain/usage';
import { createMemoryLogger } from '../src/logger';
import { UsageStore } from '../src/usage/usageStore';
import type { VkApi, VkUpdate } from '../src/vk/api';
import { createVkAuth, MAX_AUTH_ATTEMPTS } from '../src/vk/auth';
import { handleVkUpdate } from '../src/vk/bot';
import { createCommandHandler } from '../src/vk/commands';
import { runLongPoll } from '../src/vk/longPoll';

function makeVkConfig(overrides: Partial<VkConfig> = {}): VkConfig {
  return {
    enabled: true,
    groupId: 123,
    token: 'secret-community-token',
    adminUserIds: [42],
    adminPassword: 'test-password',
    authTtlMinutes: 30,
    apiVersion: '5.199',
    longPollWaitSec: 25,
    timeZone: 'UTC',
    ...overrides,
  };
}

function usage(total: number): TokenUsage {
  return {
    promptTokens: total / 2,
    completionTokens: total / 2,
    totalTokens: total,
    estimated: false,
  };
}

function makeUsageStore(now: Date): UsageStore {
  const store = new UsageStore({ timeZone: 'UTC', now: () => now });
  store.record({
    username: 'Max',
    at: now,
    usage: usage(1000),
    provider: 'gigachat:GigaChat-2',
    preset: 'friends',
    durationMs: 10,
  });
  store.record({
    username: 'Medium',
    at: now,
    usage: usage(500),
    provider: 'gigachat:GigaChat-2',
    preset: 'boss',
    durationMs: 20,
  });
  return store;
}

describe('VkAuth', () => {
  it('пускает только администратора с верным паролем', () => {
    let now = 1_000_000;
    const auth = createVkAuth(makeVkConfig(), () => now);

    expect(auth.authenticate(99, 'test-password')).toMatchObject({
      ok: false,
      reason: 'not_admin',
    });
    expect(auth.authenticate(42, 'wrong')).toMatchObject({ ok: false, reason: 'invalid' });
    expect(auth.authenticate(42, 'test-password')).toMatchObject({ ok: true });
    expect(auth.isAuthorized(42)).toBe(true);

    now += 30 * 60_000 + 1;
    expect(auth.isAuthorized(42)).toBe(false);
  });

  it('блокирует после нескольких неверных попыток', () => {
    const now = 1_000_000;
    const auth = createVkAuth(makeVkConfig(), () => now);

    for (let attempt = 1; attempt < MAX_AUTH_ATTEMPTS; attempt += 1) {
      expect(auth.authenticate(42, 'wrong').reason).toBe('invalid');
    }
    const blocked = auth.authenticate(42, 'wrong');
    expect(blocked.reason).toBe('blocked');
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
  });

  it('не пускает без настроенного пароля', () => {
    const auth = createVkAuth(makeVkConfig({ adminPassword: '' }));
    expect(auth.authenticate(42, 'anything')).toMatchObject({
      ok: false,
      reason: 'no_password',
    });
  });
});

describe('команды VK-бота', () => {
  const now = new Date('2026-12-04T10:00:00.000Z');

  function setup(overrides: Partial<VkConfig> = {}) {
    const config = makeVkConfig(overrides);
    const auth = createVkAuth(config, () => now.getTime());
    const usageStore = makeUsageStore(now);
    const handler = createCommandHandler({ config, usageStore, auth });
    const send = (userId: number, text: string) =>
      handler({ userId, peerId: userId, text, now });
    return { auth, handler, send };
  }

  it('не показывает статистику без пароля', () => {
    const { send } = setup();

    const reply = send(42, '/stats');
    expect(reply).toContain('Требуется авторизация');
    expect(reply).not.toContain('Статистика');
  });

  it('не показывает статистику не-администратору и подсказывает VK ID', () => {
    const { send } = setup();

    const reply = send(99, '/stats');
    expect(reply).toContain('Ваш VK ID: 99');
    expect(reply).not.toContain('Статистика');

    const help = send(99, '/help');
    expect(help).toContain('Ваш VK ID: 99');
  });

  it('открывает доступ по паролю и показывает сводку', () => {
    const { send } = setup();

    expect(send(42, '/auth test-password')).toContain('Доступ открыт');
    const stats = send(42, '/stats');
    expect(stats).toContain('Статистика');
    expect(stats).toContain('Max');
    expect(stats).toContain('Medium');
    expect(stats).toMatch(/1\s?000/u);

    const last = send(42, '/last 1');
    expect(last).toContain('Последние 1');
    expect(last).toContain('Medium');

    const user = send(42, '/user max');
    expect(user).toContain('Пользователь Max');
  });

  it('показывает p95 задержки в /stats', () => {
    const { send } = setup();
    send(42, '/auth test-password');

    const stats = send(42, '/stats');
    expect(stats).toContain('p95 20 мс');
    expect(stats).toContain('медиана 10 мс');
  });

  it('закрывает доступ по /logout', () => {
    const { send } = setup();

    send(42, '/auth test-password');
    expect(send(42, '/logout')).toContain('Доступ закрыт');
    expect(send(42, '/stats')).toContain('Требуется авторизация');
  });

  it('не повторяет пароль в ответах', () => {
    const { send } = setup();
    const replies = [
      send(42, '/auth wrong'),
      send(42, '/auth test-password'),
      send(42, '/stats'),
      send(42, '/help'),
    ];

    expect(replies.join('\n')).not.toContain('test-password');
  });

  it('при пустом allowlist подсказывает VK ID', () => {
    const { send } = setup({ adminUserIds: [] });
    const reply = send(777, '/auth anything');

    expect(reply).toContain('Список администраторов пуст');
    expect(reply).toContain('Ваш VK ID: 777');
  });
});

describe('обработка событий VK', () => {
  const now = new Date('2026-12-04T10:00:00.000Z');

  function messageUpdate(fromId: number, text: string, peerId = fromId): VkUpdate {
    return {
      type: 'message_new',
      object: {
        message: {
          from_id: fromId,
          peer_id: peerId,
          text,
          id: 1,
          date: Math.floor(now.getTime() / 1000),
        },
      },
    };
  }

  function setup() {
    const config = makeVkConfig();
    const auth = createVkAuth(config, () => now.getTime());
    const usageStore = makeUsageStore(now);
    const handler = createCommandHandler({ config, usageStore, auth });
    const logger = createMemoryLogger();
    const sent: Array<{ peerId: number; text: string }> = [];
    const api: VkApi = {
      getLongPollServer: async () => ({ server: 'https://lp.test', key: 'secret', ts: '1' }),
      sendMessage: async (peerId, text) => {
        sent.push({ peerId, text });
      },
    };
    return { api, handler, logger, sent };
  }

  it('отвечает в личном сообщении и не логирует текст с паролем', async () => {
    const { api, handler, logger, sent } = setup();

    await handleVkUpdate(messageUpdate(42, '/auth test-password'), { handler, api, logger });
    await handleVkUpdate(messageUpdate(42, '/stats'), { handler, api, logger });

    expect(sent).toHaveLength(2);
    expect(sent[0].text).toContain('Доступ открыт');
    expect(sent[1].text).toContain('Статистика');

    const logs = JSON.stringify(logger.events);
    expect(logs).not.toContain('test-password');
    expect(logs).not.toContain('secret-community-token');
  });

  it('игнорирует беседы и сообщения сообщества', async () => {
    const { api, handler, logger, sent } = setup();

    await handleVkUpdate(messageUpdate(42, '/stats', 2000000001), { handler, api, logger });
    await handleVkUpdate(messageUpdate(-123, '/stats'), { handler, api, logger });

    expect(sent).toHaveLength(0);
  });
});

describe('Long Poll', () => {
  it('получает обновления и обновляет ts', async () => {
    const logger = createMemoryLogger();
    const controller = new AbortController();
    const urls: string[] = [];
    let requests = 0;

    const fetchImpl = (async (input: string | URL | Request) => {
      urls.push(String(input));
      requests += 1;
      return new Response(
        JSON.stringify({
          ts: '2',
          updates: [{ type: 'message_new', object: {} }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const received: VkUpdate[] = [];
    const api: VkApi = {
      getLongPollServer: async () => ({
        server: 'https://lp.test',
        key: 'secret-longpoll-key',
        ts: '1',
      }),
      sendMessage: async () => undefined,
    };

    await runLongPoll({
      api,
      logger,
      waitSec: 1,
      fetchImpl,
      signal: controller.signal,
      onUpdate: (update) => {
        received.push(update);
        controller.abort();
      },
    });

    expect(requests).toBe(1);
    expect(received).toHaveLength(1);
    expect(urls[0]).toContain('ts=1');
    expect(JSON.stringify(logger.events)).not.toContain('secret-longpoll-key');
  });

  it('перезапрашивает ключ при failed=2', async () => {
    const logger = createMemoryLogger();
    const controller = new AbortController();
    let sessions = 0;
    let requests = 0;

    const fetchImpl = (async () => {
      requests += 1;
      if (requests === 2) controller.abort();
      return new Response(requests === 1 ? JSON.stringify({ failed: 2 }) : JSON.stringify({ ts: '3', updates: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const api: VkApi = {
      getLongPollServer: async () => {
        sessions += 1;
        return { server: 'https://lp.test', key: `secret-${sessions}`, ts: '1' };
      },
      sendMessage: async () => undefined,
    };

    await runLongPoll({
      api,
      logger,
      waitSec: 1,
      fetchImpl,
      signal: controller.signal,
      onUpdate: () => undefined,
    });

    expect(sessions).toBe(2);
    expect(requests).toBe(2);
    expect(JSON.stringify(logger.events)).not.toContain('secret-');
  });

  it('не роняет цикл при сетевой ошибке и не логирует ключ', async () => {
    const logger = createMemoryLogger();
    const controller = new AbortController();

    const fetchImpl = (async () => {
      throw new Error('network down');
    }) as typeof fetch;

    const api: VkApi = {
      getLongPollServer: async () => ({
        server: 'https://lp.test',
        key: 'secret-longpoll-key',
        ts: '1',
      }),
      sendMessage: async () => undefined,
    };

    await runLongPoll({
      api,
      logger,
      waitSec: 1,
      fetchImpl,
      signal: controller.signal,
      sleep: async () => {
        controller.abort();
      },
      onUpdate: () => undefined,
    });

    expect(logger.events.some((event) => event.event === 'vk_longpoll_error')).toBe(true);
    const logs = JSON.stringify(logger.events);
    expect(logs).not.toContain('secret-longpoll-key');
    expect(logs).not.toContain('network down');
  });
});
