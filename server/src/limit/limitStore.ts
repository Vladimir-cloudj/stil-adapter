import type { LimitStatus } from '../domain/types';

interface UsageEntry {
  dayKey: string;
  count: number;
}

/**
 * Счётчик лимита преобразований по аккаунту.
 *
 * Хранение — в памяти процесса: тексты пользователей не сохраняются, а счётчик
 * теряется при рестарте. Для MVP и учебного проекта этого достаточно; в проде
 * заменяется на Redis/БД (см. DECISIONS.md).
 */
export class LimitStore {
  private readonly usage = new Map<string, UsageEntry>();

  constructor(
    private readonly dailyLimit: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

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
    return { allowed: true, status: this.status(username, dailyLimit) };
  }

  /**
   * Возврат попытки при технической ошибке (таймаут/сбой провайдера).
   * По ТЗ п. 12.2 такая попытка не должна списываться из лимита.
   */
  refund(username: string): void {
    const date = this.now();
    const entry = this.entryFor(username, date);
    if (entry.count > 0) entry.count -= 1;
  }

  /** Только для тестов и отладки. */
  reset(): void {
    this.usage.clear();
  }
}
