import { describe, expect, it } from 'vitest';

import type { TokenUsage } from '../src/domain/usage';
import { UsageStore } from '../src/usage/usageStore';

function usage(total: number): TokenUsage {
  return {
    promptTokens: Math.floor(total / 2),
    completionTokens: total - Math.floor(total / 2),
    totalTokens: total,
    estimated: false,
  };
}

function record(store: UsageStore, username: string, total: number, at?: Date) {
  return store.record({
    username,
    at,
    usage: usage(total),
    provider: 'test',
    preset: 'friends',
    durationMs: 10,
  });
}

describe('UsageStore', () => {
  it('группирует запросы по пользователю и считает токены', () => {
    let now = new Date('2026-12-04T10:00:00.000Z');
    const store = new UsageStore({ timeZone: 'UTC', now: () => now });

    record(store, 'Max', 100);
    now = new Date('2026-12-04T11:00:00.000Z');
    record(store, 'Max', 50);
    record(store, 'Medium', 70);

    const summary = store.today();
    expect(summary.dayKey).toBe('2026-12-04');
    expect(summary.requests).toBe(3);
    expect(summary.totalTokens).toBe(220);
    expect(summary.users.map((user) => user.username)).toEqual(['Max', 'Medium']);
    expect(summary.users[0]).toMatchObject({ requests: 2, totalTokens: 150 });
    expect(summary.users[0].lastAt).toBe('2026-12-04T11:00:00.000Z');
  });

  it('не смешивает дни и учитывает часовой пояс', () => {
    let now = new Date('2026-12-04T23:30:00.000Z');
    const store = new UsageStore({ timeZone: 'Europe/Moscow', now: () => now });

    // 23:30 UTC 4 декабря — это уже 02:30 5 декабря в Москве.
    record(store, 'Max', 10);
    expect(store.today().dayKey).toBe('2026-12-05');

    now = new Date('2026-12-05T21:00:00.000Z');
    // 21:00 UTC 5 декабря — это 00:00 6 декабря в Москве.
    record(store, 'Max', 20);
    expect(store.today().dayKey).toBe('2026-12-06');
    expect(store.summaryForDay('2026-12-05').requests).toBe(1);
  });

  it('хранит последние события в обратном порядке и ограничивает размер', () => {
    const store = new UsageStore({ timeZone: 'UTC', maxEvents: 2 });
    record(store, 'Max', 10);
    record(store, 'Medium', 20);
    record(store, 'Hard', 30);

    const recent = store.recent(10);
    expect(recent).toHaveLength(2);
    expect(recent.map((event) => event.username)).toEqual(['Hard', 'Medium']);
    // Дневная сводка не теряет более старые события из-за лимита recent.
    expect(store.today().requests).toBe(3);
  });

  it('ищет пользователя без учёта регистра', () => {
    const store = new UsageStore({ timeZone: 'UTC' });
    record(store, 'Max', 10);

    expect(store.userSummary('max')).toMatchObject({ username: 'Max', requests: 1 });
    expect(store.userSummary('unknown')).toBeNull();
  });

  it('clear очищает статистику', () => {
    const store = new UsageStore({ timeZone: 'UTC' });
    record(store, 'Max', 10);
    store.clear();

    expect(store.today().requests).toBe(0);
    expect(store.recent()).toEqual([]);
  });
});
