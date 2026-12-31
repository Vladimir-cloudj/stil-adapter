import type { LimitStatus } from '../domain/types';
import { readJsonFile, writeJsonFile } from '../storage/jsonFile';

interface UsageEntry {
  dayKey: string;
  count: number;
}

export interface LimitStoreOptions {
  /** JSON-файл для счётчиков. Без пути данные живут только в памяти. */
  storagePath?: string;
}

/**
 * Счётчик лимита преобразований по аккаунту.
 *
 * Хранит только логин (в нижнем регистре), дату и число попыток; тексты
 * пользователей не сохраняются. Если задан storagePath, счётчики переживают
 * рестарт процесса.
 */
export class LimitStore {
  private readonly usage = new Map<string, UsageEntry>();
  private readonly storagePath?: string;

  constructor(
    private readonly dailyLimit: number,
    private readonly now: () => Date = () => new Date(),
    options: LimitStoreOptions = {},
  ) {
    this.storagePath = options.storagePath;
    if (this.storagePath) this.load();
  }

  private load(): void {
    if (!this.storagePath) return;

    const parsed = readJsonFile(this.storagePath);
    if (parsed === undefined) return;

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Ожидался объект счётчиков в файле: ${this.storagePath}`);
    }

    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const entry = value as Partial<UsageEntry> | null;
      if (
        typeof entry !== 'object' ||
        entry === null ||
        typeof entry.dayKey !== 'string' ||
        !entry.dayKey ||
        typeof entry.count !== 'number' ||
        !Number.isFinite(entry.count) ||
        entry.count < 0
      ) {
        throw new Error(`Некорректная запись счётчика «${key}» в файле: ${this.storagePath}`);
      }
      this.usage.set(key.toLowerCase(), {
        dayKey: entry.dayKey,
        count: Math.floor(entry.count),
      });
    }
  }

  private save(): void {
    if (!this.storagePath) return;

    try {
      writeJsonFile(this.storagePath, Object.fromEntries(this.usage));
    } catch (error) {
      // Сбой записи не должен ронять обработку запроса: в памяти счётчик уже актуален.
      console.error(
        '[limit] Не удалось сохранить счётчики:',
        error instanceof Error ? error.message : error,
      );
    }
  }

  private dayKey(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private nextReset(date: Date): string {
    const reset = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 0, 0, 0, 0);
    return reset.toISOString();
  }

  private entryFor(username: string, date: Date): UsageEntry {
    const key = username.toLowerCase();
    const dayKey = this.dayKey(date);
    const existing = this.usage.get(key);
    if (!existing || existing.dayKey !== dayKey) {
      const fresh: UsageEntry = { dayKey, count: 0 };
      this.usage.set(key, fresh);
      return fresh;
    }
    return existing;
  }

  /**
   * Статус лимита пользователя. Для гостей можно передать отдельный лимит
   * (по умолчанию используется общий dailyLimit из конструктора).
   */
  status(username: string, dailyLimit: number = this.dailyLimit): LimitStatus {
    const date = this.now();
    const entry = this.entryFor(username, date);
    const used = Math.min(entry.count, dailyLimit);
    return {
      limit: dailyLimit,
      used,
      remaining: Math.max(0, dailyLimit - used),
      resetAt: this.nextReset(date),
    };
  }

  /**
   * Атомарно (в рамках одного event loop) списывает одну попытку.
   * Возвращает false, если лимит уже исчерпан.
   */
  consume(
    username: string,
    dailyLimit: number = this.dailyLimit,
  ): { allowed: boolean; status: LimitStatus } {
    const date = this.now();
    const entry = this.entryFor(username, date);
    if (entry.count >= dailyLimit) {
      return { allowed: false, status: this.status(username, dailyLimit) };
    }
    entry.count += 1;
    this.save();
    return { allowed: true, status: this.status(username, dailyLimit) };
  }

  /**
   * Возврат попытки при технической ошибке (таймаут/сбой провайдера).
   * По ТЗ п. 12.2 такая попытка не должна списываться из лимита.
   */
  refund(username: string): void {
    const date = this.now();
    const entry = this.entryFor(username, date);
    if (entry.count > 0) {
      entry.count -= 1;
      this.save();
    }
  }

  /** Только для тестов и отладки. */
  reset(): void {
    this.usage.clear();
    this.save();
  }
}
