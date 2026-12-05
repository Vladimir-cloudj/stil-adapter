/** Ошибки LLM-адаптера: различаем таймаут и сбой провайдера. */

export class LlmTimeoutError extends Error {
  constructor() {
    super('LLM request timed out');
    this.name = 'LlmTimeoutError';
  }
}

export class LlmProviderError extends Error {
  constructor(public readonly reason: string) {
    super(`LLM provider error: ${reason}`);
    this.name = 'LlmProviderError';
  }
}
