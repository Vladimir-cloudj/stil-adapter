import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { TokenUsage } from '../src/domain/usage';
import { summarizeLatency, UsageStore } from '../src/usage/usageStore';

const tempDirs: string[] = [];

function makeTempUsageFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'style-adapter-usage-'));
  tempDirs.push(dir);
  return path.join(dir, 'usage.json');
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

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

  it('сохраняет статистику в файл и восстанавливает после рестарта', () => {
    const usageFile = makeTempUsageFile();
    const now = new Date('2026-12-04T10:00:00.000Z');
    const first = new UsageStore({ timeZone: 'UTC', now: () => now, storagePath: usageFile });

    const saved = record(first, 'Max', 100);
    record(first, 'Max', 50);

    const second = new UsageStore({
      timeZone: 'UTC',
      now: () => new Date('2026-12-04T12:00:00.000Z'),
      storagePath: usageFile,
    });

    expect(second.today()).toMatchObject({ dayKey: '2026-12-04', requests: 2, totalTokens: 150 });
    expect(second.recent()).toHaveLength(2);
    expect(second.recent()[0].id).toBeGreaterThan(saved.id);
    expect(second.recent()[1]).toMatchObject({ id: saved.id, username: 'Max', totalTokens: 100 });

    // Новые события продолжают нумерацию, а не начинают её заново.
    const next = record(second, 'Medium', 10);
    expect(next.id).toBe(saved.id + 2);
  });

  it('clear сохраняет пустое состояние в файл', () => {
    const usageFile = makeTempUsageFile();
    const now = new Date('2026-12-04T10:00:00.000Z');
    const store = new UsageStore({ timeZone: 'UTC', now: () => now, storagePath: usageFile });
    record(store, 'Max', 10);
    store.clear();

    const restored = new UsageStore({ timeZone: 'UTC', now: () => now, storagePath: usageFile });
    expect(restored.today().requests).toBe(0);
    expect(restored.recent()).toEqual([]);
  });

  it('считает p50, p95 и максимум задержки за день', () => {
    const now = new Date('2026-12-04T10:00:00.000Z');
    const store = new UsageStore({ timeZone: 'UTC', now: () => now });
    store.record({
      username: 'Max',
      at: now,
      usage: usage(10),
      provider: 'test',
      preset: 'friends',
      durationMs: 30,
    });
    store.record({
      username: 'Max',
      at: now,
      usage: usage(10),
      provider: 'test',
      preset: 'friends',
      durationMs: 120,
    });

    expect(store.latencyForDay('2026-12-04')).toEqual({
      samples: 2,
      p50Ms: 30,
      p95Ms: 120,
      maxMs: 120,
    });
    expect(store.latencyForDay('2026-12-05')).toBeNull();
  });

  it('падает с понятной ошибкой на битом файле статистики', () => {
    const usageFile = makeTempUsageFile();
    fs.writeFileSync(usageFile, 'не json');
    expect(() => new UsageStore({ storagePath: usageFile })).toThrow(
      'Не удалось прочитать JSON-файл',
    );

    fs.writeFileSync(usageFile, JSON.stringify({ version: 1, nextId: 0, events: [{}], daily: {} }));
    expect(() => new UsageStore({ storagePath: usageFile })).toThrow('Некорректное событие №1');
  });
});

describe('summarizeLatency', () => {
  it('возвращает null для пустого списка', () => {
    expect(summarizeLatency([])).toBeNull();
  });

  it('считает процентили методом ближайшего ранга', () => {
    const durations = Array.from({ length: 20 }, (_, index) => (index + 1) * 10);
    expect(summarizeLatency(durations)).toEqual({
      samples: 20,
      p50Ms: 100,
      p95Ms: 190,
      maxMs: 200,
    });
  });
});
