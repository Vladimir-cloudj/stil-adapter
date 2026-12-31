import type {
  DayUsageSummary,
  LatencySummary,
  TokenCost,
  TokenUsage,
  UsageEvent,
  UserUsageSummary,
} from '../domain/usage';
import type { Preset } from '../domain/types';
import { readJsonFile, writeJsonFile } from '../storage/jsonFile';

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
  /** Сколько последних событий хранить (и в памяти, и в файле). */
  maxEvents?: number;
  /** JSON-файл для статистики. Без пути данные живут только в памяти. */
  storagePath?: string;
}

interface PersistedUsage {
  version: 1;
  nextId: number;
  events: UsageEvent[];
  daily: Record<string, Record<string, DailyUser>>;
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

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Ближайший ранг (nearest-rank) для отсортированного массива. */
function percentile(sorted: number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return Math.round(sorted[index]);
}

/** Сводка задержек: медиана, p95 и максимум. Пустой список — null. */
export function summarizeLatency(durations: number[]): LatencySummary | null {
  const sorted = durations
    .filter((value) => Number.isFinite(value) && value >= 0)
    .sort((a, b) => a - b);
  if (sorted.length === 0) return null;

  return {
    samples: sorted.length,
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    maxMs: Math.round(sorted[sorted.length - 1]),
  };
}

function parseEvent(value: unknown, index: number, filePath: string): UsageEvent {
  const event = value as Partial<UsageEvent> | null;
  if (
    typeof event !== 'object' ||
    event === null ||
    !isFiniteNumber(event.id) ||
    typeof event.username !== 'string' ||
    typeof event.at !== 'string' ||
    !isFiniteNumber(event.promptTokens) ||
    !isFiniteNumber(event.completionTokens) ||
    !isFiniteNumber(event.totalTokens) ||
    typeof event.estimated !== 'boolean' ||
    typeof event.provider !== 'string' ||
    typeof event.preset !== 'string' ||
    !isFiniteNumber(event.durationMs)
  ) {
    throw new Error(`Некорректное событие №${index + 1} в файле статистики: ${filePath}`);
  }

  const result: UsageEvent = {
    id: event.id,
    username: event.username,
    at: event.at,
    promptTokens: event.promptTokens,
    completionTokens: event.completionTokens,
    totalTokens: event.totalTokens,
    estimated: event.estimated,
    provider: event.provider,
    preset: event.preset as Preset,
    durationMs: event.durationMs,
  };

  if (event.cost !== undefined) {
    const cost = event.cost as Partial<TokenCost> | null;
    if (
      typeof cost !== 'object' ||
      cost === null ||
      !isFiniteNumber(cost.promptRub) ||
      !isFiniteNumber(cost.completionRub) ||
      !isFiniteNumber(cost.totalRub) ||
      cost.currency !== 'RUB'
    ) {
      throw new Error(`Некорректная стоимость события №${index + 1} в файле статистики: ${filePath}`);
    }
    result.cost = {
      promptRub: cost.promptRub,
      completionRub: cost.completionRub,
      totalRub: cost.totalRub,
      currency: cost.currency,
    };
  }

  return result;
}

function parseDailyUser(
  value: unknown,
  day: string,
  key: string,
  filePath: string,
): DailyUser {
  const entry = value as Partial<DailyUser> | null;
  if (
    typeof entry !== 'object' ||
    entry === null ||
    typeof entry.username !== 'string' ||
    !isFiniteNumber(entry.requests) ||
    !isFiniteNumber(entry.totalTokens) ||
    !isFiniteNumber(entry.totalCost) ||
    typeof entry.lastAt !== 'string'
  ) {
    throw new Error(
      `Некорректная запись «${day}/${key}» в файле статистики: ${filePath}`,
    );
  }
  return {
    username: entry.username,
    requests: entry.requests,
    totalTokens: entry.totalTokens,
    totalCost: entry.totalCost,
    lastAt: entry.lastAt,
  };
}

/**
 * Статистика запросов приложения.
 *
 * Хранит только метаданные: логин, время, токены. Текст пользователя,
 * промпт и сущности сюда не передаются. Если задан storagePath, история
 * переживает рестарт процесса.
 */
export class UsageStore {
  private readonly timeZone: string;
  private readonly now: () => Date;
  private readonly maxEvents: number;
  private readonly storagePath?: string;

  private readonly events: UsageEvent[] = [];
  private readonly daily = new Map<string, Map<string, DailyUser>>();
  private nextId = 0;

  constructor(options: UsageStoreOptions = {}) {
    this.timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
    this.now = options.now ?? (() => new Date());
    this.maxEvents = Math.max(1, options.maxEvents ?? DEFAULT_MAX_EVENTS);
    this.storagePath = options.storagePath;
    if (this.storagePath) this.load();
  }

  private load(): void {
    if (!this.storagePath) return;

    const parsed = readJsonFile(this.storagePath);
    if (parsed === undefined) return;

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Ожидался объект статистики в файле: ${this.storagePath}`);
    }

    const data = parsed as Partial<PersistedUsage>;
    if (typeof data.nextId !== 'number' || !Number.isInteger(data.nextId) || data.nextId < 0) {
      throw new Error(`Некорректный nextId в файле статистики: ${this.storagePath}`);
    }
    if (!Array.isArray(data.events)) {
      throw new Error(`Ожидался массив events в файле статистики: ${this.storagePath}`);
    }
    if (!data.daily || typeof data.daily !== 'object' || Array.isArray(data.daily)) {
      throw new Error(`Ожидался объект daily в файле статистики: ${this.storagePath}`);
    }

    for (const [index, value] of data.events.entries()) {
      const event = parseEvent(value, index, this.storagePath);
      this.events.push(event);
      this.nextId = Math.max(this.nextId, event.id);
    }
    if (this.events.length > this.maxEvents) {
      this.events.splice(0, this.events.length - this.maxEvents);
    }
    this.nextId = Math.max(this.nextId, data.nextId);

    for (const [day, users] of Object.entries(data.daily)) {
      if (!users || typeof users !== 'object' || Array.isArray(users)) {
        throw new Error(`Некорректный день «${day}» в файле статистики: ${this.storagePath}`);
      }
      const restored = new Map<string, DailyUser>();
      for (const [key, value] of Object.entries(users)) {
        restored.set(key.toLowerCase(), parseDailyUser(value, day, key, this.storagePath));
      }
      this.daily.set(day, restored);
    }
  }

  private save(): void {
    if (!this.storagePath) return;

    const daily: Record<string, Record<string, DailyUser>> = {};
    for (const [day, users] of this.daily) {
      daily[day] = Object.fromEntries(users);
    }

    try {
      writeJsonFile(this.storagePath, {
        version: 1,
        nextId: this.nextId,
        events: this.events,
        daily,
      } satisfies PersistedUsage);
    } catch (error) {
      // Сбой записи не должен ронять обработку запроса: в памяти данные уже есть.
      console.error(
        '[usage] Не удалось сохранить статистику:',
        error instanceof Error ? error.message : error,
      );
    }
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

    this.save();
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

  /**
   * Задержки ответов LLM за день (по событиям, которые ещё хранятся).
   * Нужны для p95 в /stats VK-бота; отдельно в файл не пишутся.
   */
  latencyForDay(day: string = this.dayKey()): LatencySummary | null {
    return summarizeLatency(
      this.events
        .filter((event) => this.dayKey(new Date(event.at)) === day)
        .map((event) => event.durationMs),
    );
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
    this.save();
  }
}
