/** Метаданные расхода токенов LLM и статистики запросов приложения. */

import type { Preset } from './types';

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** true, если провайдер не вернул usage и число посчитано приблизительно. */
  estimated: boolean;
}

/** Стоимость токенов в рублях (цены GigaChat и OpenAI на декабрь 2026). */
export interface TokenCost {
  promptRub: number;
  completionRub: number;
  totalRub: number;
  currency: 'RUB';
}

/** Один запрос к LLM. Текст пользователя сюда не попадает. */
export interface UsageEvent {
  id: number;
  username: string;
  /** ISO-время начала запроса. */
  at: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimated: boolean;
  provider: string;
  preset: Preset;
  durationMs: number;
  /** Оценка стоимости в рублях (опционально). */
  cost?: TokenCost;
}

export interface UserUsageSummary {
  username: string;
  requests: number;
  totalTokens: number;
  /** Общая стоимость в рублях. */
  totalCost: number;
  /** ISO-время последнего запроса за день или null. */
  lastAt: string | null;
}

export interface DayUsageSummary {
  dayKey: string;
  requests: number;
  totalTokens: number;
  /** Общая стоимость за день в рублях. */
  totalCost: number;
  users: UserUsageSummary[];
}

/** Распределение задержек ответа LLM (в миллисекундах). */
export interface LatencySummary {
  samples: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}
