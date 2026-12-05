/** Метаданные расхода токенов LLM и статистики запросов приложения. */

import type { Preset } from './types';

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** true, если провайдер не вернул usage и число посчитано приблизительно. */
  estimated: boolean;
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
}

export interface UserUsageSummary {
  username: string;
  requests: number;
  totalTokens: number;
  /** ISO-время последнего запроса за день или null. */
  lastAt: string | null;
}

export interface DayUsageSummary {
  dayKey: string;
  requests: number;
  totalTokens: number;
  users: UserUsageSummary[];
}
