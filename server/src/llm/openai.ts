import type { LlmConfig } from '../config';
import type { GenerationInput } from '../domain/types';

import { LlmProviderError, LlmTimeoutError } from './errors';
import { parseVariants } from './parse';
import { buildPrompt } from './prompt';
import type { LlmClient, LlmGenerationResult } from './provider';
import { estimateUsage, extractUsage } from './usage';

export { parseVariants } from './parse';

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: unknown } }>;
  usage?: unknown;
}

/** OpenAI-совместимый провайдер: OpenAI, OpenRouter, локальные шлюзы и т.п. */
export class OpenAiCompatibleLlmClient implements LlmClient {
  readonly name: string;

  constructor(private readonly config: LlmConfig) {
    this.name = `openai-compatible:${config.model}`;
  }

  async generate(input: GenerationInput): Promise<LlmGenerationResult> {
    const { system, user } = buildPrompt(input);
    const promptText = `${system}\n${user}`;
    const endpoint = `${this.config.baseUrl.replace(/\/+$/u, '')}/chat/completions`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify({
          model: this.config.model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          temperature: this.config.temperature,
          max_tokens: 700,
          ...(this.config.jsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: controller.signal,
      });
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw new LlmTimeoutError();
      throw new LlmProviderError('network');
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw new LlmProviderError(`http_${response.status}`);
    }

    let data: ChatCompletionResponse;
    try {
      data = (await response.json()) as ChatCompletionResponse;
    } catch {
      throw new LlmProviderError('invalid_json');
    }

    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new LlmProviderError('empty_response');
    }

    const variants = parseVariants(content);
    if (variants.length < 2) {
      throw new LlmProviderError('invalid_format');
    }

    const usage = extractUsage(data.usage) ?? estimateUsage(promptText, content);
    return { variants: variants.slice(0, 2), usage };
  }
}
