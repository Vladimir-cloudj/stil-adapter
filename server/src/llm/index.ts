import type { AppConfig } from '../config';

import { GigaChatClient } from './gigachat';
import { MockLlmClient } from './mock';
import { OpenAiCompatibleLlmClient } from './openai';
import type { LlmClient } from './provider';

/**
 * Фабрика LLM-клиента по конфигурации.
 * Ключи читаются только на сервере и никогда не уходят в клиент.
 */
export function createLlmClient(config: AppConfig): LlmClient {
  if (config.llm.provider === 'gigachat') {
    return new GigaChatClient(config.gigachat);
  }
  if (config.llm.provider === 'openai') {
    return new OpenAiCompatibleLlmClient(config.llm);
  }
  return new MockLlmClient(config.llm.mockDelayMs);
}
