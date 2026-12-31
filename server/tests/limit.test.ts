import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { LimitStore } from '../src/limit/limitStore';

const tempDirs: string[] = [];

function makeTempLimitFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'style-adapter-limits-'));
  tempDirs.push(dir);
  return path.join(dir, 'limits.json');
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function fixedClock(start: Date) {
  let current = start;
  return {
    now: () => current,
    set: (date: Date) => {
      current = date;
    },
  };
}

describe('LimitStore', () => {
  it('стартует с полным лимитом и списывает попытки', () => {
    const clock = fixedClock(new Date(2026, 11, 2, 10, 0, 0));
    const store = new LimitStore(3, clock.now);

    expect(store.status('Max')).toMatchObject({ limit: 3, used: 0, remaining: 3 });

    expect(store.consume('Max').allowed).toBe(true);
    expect(store.consume('Max').allowed).toBe(true);
    expect(store.status('Max')).toMatchObject({ used: 2, remaining: 1 });

    expect(store.consume('Max').allowed).toBe(true);
    expect(store.consume('Max').allowed).toBe(false);
    expect(store.status('Max')).toMatchObject({ used: 3, remaining: 0 });
  });

  it('ведёт счёт по каждому аккаунту отдельно', () => {
    const store = new LimitStore(1, () => new Date(2026, 11, 2, 10, 0, 0));

    expect(store.consume('Max').allowed).toBe(true);
    expect(store.consume('Max').allowed).toBe(false);
    expect(store.consume('Medium').allowed).toBe(true);
  });

  it('возвращает попытку при технической ошибке', () => {
    const store = new LimitStore(3, () => new Date(2026, 11, 2, 10, 0, 0));

    store.consume('Max');
    store.consume('Max');
    expect(store.status('Max').used).toBe(2);

    store.refund('Max');
    expect(store.status('Max').used).toBe(1);
  });

  it('не уходит ниже нуля при возврате', () => {
    const store = new LimitStore(3, () => new Date(2026, 11, 2, 10, 0, 0));
    store.refund('Max');
    expect(store.status('Max').used).toBe(0);
  });

  it('сбрасывает счётчик на следующий день и отдаёт время сброса', () => {
    const clock = fixedClock(new Date(2026, 11, 2, 23, 30, 0));
    const store = new LimitStore(1, clock.now);

    store.consume('Max');
    expect(store.consume('Max').allowed).toBe(false);

    const status = store.status('Max');
    const reset = new Date(status.resetAt);
    expect(reset.getFullYear()).toBe(2026);
    expect(reset.getMonth()).toBe(11);
    expect(reset.getDate()).toBe(3);
    expect(reset.getHours()).toBe(0);
    expect(reset.getMinutes()).toBe(0);

    clock.set(new Date(2026, 11, 3, 0, 0, 1));
    expect(store.status('Max')).toMatchObject({ used: 0, remaining: 1 });
    expect(store.consume('Max').allowed).toBe(true);
  });

  it('сохраняет счётчики в файл и восстанавливает после рестарта', () => {
    const limitFile = makeTempLimitFile();
    const clock = fixedClock(new Date(2026, 11, 2, 10, 0, 0));

    const first = new LimitStore(3, clock.now, { storagePath: limitFile });
    first.consume('Max');
    first.consume('Max');

    const second = new LimitStore(3, clock.now, { storagePath: limitFile });
    expect(second.status('Max')).toMatchObject({ used: 2, remaining: 1 });

    second.refund('Max');
    const third = new LimitStore(3, clock.now, { storagePath: limitFile });
    expect(third.status('Max')).toMatchObject({ used: 1, remaining: 2 });
  });

  it('после смены дня старый лимит из файла не мешает', () => {
    const limitFile = makeTempLimitFile();
    const clock = fixedClock(new Date(2026, 11, 2, 23, 50, 0));

    const first = new LimitStore(1, clock.now, { storagePath: limitFile });
    first.consume('Max');

    clock.set(new Date(2026, 11, 3, 0, 10, 0));
    const second = new LimitStore(1, clock.now, { storagePath: limitFile });
    expect(second.status('Max')).toMatchObject({ used: 0, remaining: 1 });
    expect(second.consume('Max').allowed).toBe(true);
  });

  it('падает с понятной ошибкой на битом файле счётчиков', () => {
    const limitFile = makeTempLimitFile();
    fs.writeFileSync(limitFile, '{битый json');
    expect(() => new LimitStore(3, undefined, { storagePath: limitFile })).toThrow(
      'Не удалось прочитать JSON-файл',
    );

    fs.writeFileSync(limitFile, '[]');
    expect(() => new LimitStore(3, undefined, { storagePath: limitFile })).toThrow(
      'Ожидался объект счётчиков',
    );
  });
});
