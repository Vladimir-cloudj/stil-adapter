import type { GenerationInput } from '../domain/types';
import type { TokenUsage } from '../domain/usage';

export interface LlmGenerationResult {
  /** Ровно два варианта текста. */
  variants: string[];
  usage: TokenUsage;
}

/**
 * Адаптер внешнего LLM-провайдера.
 * Возвращает два варианта текста и расход токенов (или бросает
 * LlmTimeoutError/LlmProviderError).
 */
export interface LlmClient {
  /** Человекочитаемое имя провайдера для /api/health. */
  readonly name: string;
  generate(input: GenerationInput): Promise<LlmGenerationResult>;
}
