import type {
  DayUsageSummary,
  TokenCost,
  TokenUsage,
  UsageEvent,
  UserUsageSummary,
} from '../domain/usage';
import type { Preset } from '../domain/types';

export interface RecordUsageInput {
  username: string;
  /** Время начала запроса. По умолчанию — текущее время. */
  at?: Date;
  usage: TokenUsage;
  provider: string;
  preset: Preset;
  durationMs: number;
}

interface DailyUser {
  username: string;
  requests: number;
  totalTokens: number;
  totalCost: number;
  lastAt: string;
}

export interface UsageStoreOptions {
  /** Часовой пояс для границы суток и отображения. */
  timeZone?: string;
  now?: () => Date;
  /** Сколько последних событий держать в памяти. */
  maxEvents?: number;
}

const DEFAULT_TIME_ZONE = 'Europe/Moscow';
const DEFAULT_MAX_EVENTS = 1000;

/** Цены на токены в рублях (December 2026). */
const TOKEN_PRICES_RUB = {
  // GigaChat (физлицо, тариф 500₽/мес за 2M токенов ≈ 0.25₽/1K токенов)
  gigachat: {
    prompt: 0.00025, // 0.25₽ за 1000 токенов
    completion: 0.00025,
  },
  // OpenAI gpt-4o-mini (~$0.15/1M input, $0.60/1M output ≈ 14₽/1M)
  openai: {
    prompt: 0.000014, // 0.014₽ за 1000 токенов
    completion: 0.000056, // 0.056₽ за 1000 токенов
  },
  // Mock — бесплатно
  mock: {
    prompt: 0,
    completion: 0,
  },
} as const;

/** Рассчитать стоимость токенов в рублях. */
export function calculateTokenCost(
  usage: TokenUsage,
  provider: string,
): TokenCost {
  const prices = TOKEN_PRICES_RUB[provider as keyof typeof TOKEN_PRICES_RUB] ?? TOKEN_PRICES_RUB.mock;
  const promptRub = usage.promptTokens * prices.prompt;
  const completionRub = usage.completionTokens * prices.completion;
  return {
    promptRub: Math.round(promptRub * 100) / 100, // округление до копеек
    completionRub: Math.round(completionRub * 100) / 100,
    totalRub: Math.round((promptRub + completionRub) * 100) / 100,
    currency: 'RUB',
  };
}

/**
 * Статистика запросов приложения.
 *
 * Хранит только метаданные: логин, время, токены. Текст пользователя,
 * промпт и сущности сюда не передаются. История живёт в памяти процесса,
 * как и счётчик лимита, и обнуляется при рестарте.
 */
export class UsageStore {
  private readonly timeZone: string;
  private readonly now: () => Date;
  private readonly maxEvents: number;

  private readonly events: UsageEvent[] = [];
  private readonly daily = new Map<string, Map<string, DailyUser>>();
  private nextId = 0;

  constructor(options: UsageStoreOptions = {}) {
    this.timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
    this.now = options.now ?? (() => new Date());
    this.maxEvents = Math.max(1, options.maxEvents ?? DEFAULT_MAX_EVENTS);
  }

  /** Ключ дня в формате YYYY-MM-DD с учётом часового пояса. */
  dayKey(date: Date = this.now()): string {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: this.timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(date);
      const values = new Map(parts.map((part) => [part.type, part.value]));
      return `${values.get('year')}-${values.get('month')}-${values.get('day')}`;
    } catch {
      // Некорректный timeZone не должен ронять сервер.
      return date.toISOString().slice(0, 10);
    }
  }

  record(input: RecordUsageInput): UsageEvent {
    const at = input.at ?? this.now();
    const atIso = at.toISOString();
    const day = this.dayKey(at);
    const key = input.username.toLowerCase();

    let users = this.daily.get(day);
    if (!users) {
      users = new Map<string, DailyUser>();
      this.daily.set(day, users);
    }

    const existing = users.get(key);
    const cost = calculateTokenCost(input.usage, input.provider);
    
    if (existing) {
      existing.username = input.username;
      existing.requests += 1;
      existing.totalTokens += input.usage.totalTokens;
      existing.totalCost += cost.totalRub;
      existing.lastAt = atIso;
    } else {
      users.set(key, {
        username: input.username,
        requests: 1,
        totalTokens: input.usage.totalTokens,
        totalCost: cost.totalRub,
        lastAt: atIso,
      });
    }

    const event: UsageEvent = {
      id: (this.nextId += 1),
      username: input.username,
      at: atIso,
      promptTokens: input.usage.promptTokens,
      completionTokens: input.usage.completionTokens,
      totalTokens: input.usage.totalTokens,
      estimated: input.usage.estimated,
      provider: input.provider,
      preset: input.preset,
      durationMs: input.durationMs,
      cost,
    };

    this.events.push(event);
    if (this.events.length > this.maxEvents) {
      this.events.splice(0, this.events.length - this.maxEvents);
    }

    return event;
  }

  /** Последние события, сначала новые. */
  recent(limit = 10): UsageEvent[] {
    const safeLimit = Math.max(1, Math.min(limit, this.maxEvents));
    return this.events.slice(-safeLimit).reverse();
  }

  /** Сводка за день. По умолчанию — сегодня. */
  summaryForDay(day: string = this.dayKey()): DayUsageSummary {
    const users = this.daily.get(day);
    const list: UserUsageSummary[] = users
      ? [...users.values()].map((entry) => ({
          username: entry.username,
          requests: entry.requests,
          totalTokens: entry.totalTokens,
          totalCost: Math.round(entry.totalCost * 100) / 100,
          lastAt: entry.lastAt,
        }))
      : [];

    list.sort(
      (a, b) => b.totalTokens - a.totalTokens || a.username.localeCompare(b.username, 'ru'),
    );

    return {
      dayKey: day,
      requests: list.reduce((total, entry) => total + entry.requests, 0),
      totalTokens: list.reduce((total, entry) => total + entry.totalTokens, 0),
      totalCost: Math.round(list.reduce((total, entry) => total + entry.totalCost, 0) * 100) / 100,
      users: list,
    };
  }

  today(): DayUsageSummary {
    return this.summaryForDay(this.dayKey());
  }

  userSummary(username: string, day: string = this.dayKey()): UserUsageSummary | null {
    const users = this.daily.get(day);
    if (!users) return null;
    const entry = users.get(username.toLowerCase());
    if (!entry) return null;
    return {
      username: entry.username,
      requests: entry.requests,
      totalTokens: entry.totalTokens,
      totalCost: Math.round(entry.totalCost * 100) / 100,
      lastAt: entry.lastAt,
    };
  }

  /** Только для тестов и отладки. */
  clear(): void {
    this.events.length = 0;
    this.daily.clear();
    this.nextId = 0;
  }
}
