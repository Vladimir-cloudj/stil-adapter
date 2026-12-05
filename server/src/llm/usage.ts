import type { TokenUsage } from '../domain/usage';

interface RawUsage {
  prompt_tokens?: unknown;
  completion_tokens?: unknown;
  total_tokens?: unknown;
}

function toNonNegativeInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

/**
 * Грубая оценка токенов, если провайдер не вернул usage.
 * Для русского текста примерно 3 символа на токен. Значение всегда
 * помечается estimated: true, чтобы бот не выдавал его за точное.
 */
export function estimateTokens(text: string): number {
  const normalized = text.trim();
  if (!normalized) return 0;
  return Math.max(1, Math.ceil(normalized.length / 3));
}

export function estimateUsage(promptText: string, completionText: string): TokenUsage {
  const promptTokens = estimateTokens(promptText);
  const completionTokens = estimateTokens(completionText);
  return {
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    estimated: true,
  };
}

/** Достаёт usage из ответа OpenAI-совместимого API или GigaChat. */
export function extractUsage(raw: unknown): TokenUsage | null {
  if (!raw || typeof raw !== 'object') return null;

  const usage = raw as RawUsage;
  const prompt = toNonNegativeInt(usage.prompt_tokens);
  const completion = toNonNegativeInt(usage.completion_tokens);
  const total = toNonNegativeInt(usage.total_tokens);

  if (prompt === null && completion === null && total === null) return null;

  const promptTokens = prompt ?? 0;
  const completionTokens = completion ?? 0;
  const totalTokens = total ?? promptTokens + completionTokens;

  if (promptTokens === 0 && completionTokens === 0 && totalTokens === 0) return null;

  return {
    promptTokens,
    completionTokens,
    totalTokens,
    estimated: false,
  };
}
