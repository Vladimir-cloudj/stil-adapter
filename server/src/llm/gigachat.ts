import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import tls from 'node:tls';

import type { GenerationInput } from '../domain/types';

import { LlmProviderError, LlmTimeoutError } from './errors';
import { parseVariants } from './parse';
import { buildPrompt } from './prompt';
import type { LlmClient, LlmGenerationResult } from './provider';
import { estimateUsage, extractUsage } from './usage';

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: unknown }; finish_reason?: string }>;
  usage?: unknown;
}

export interface HttpRequestOptions {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  /** Дополнительные корневые сертификаты (например, НУЦ Минцифры). */
  ca?: string[];
  timeoutMs: number;
}

export interface HttpResponse {
  status: number;
  body: string;
}

/**
 * Минимальный HTTPS-клиент на node:https.
 * Нужен вместо fetch, чтобы передать свой CA-сертификат и не отключать проверку TLS.
 */
export function httpsRequest(options: HttpRequestOptions): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      action();
    };

    let url: URL;
    try {
      url = new URL(options.url);
    } catch {
      reject(new LlmProviderError('invalid_url'));
      return;
    }

    const request = https.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || 443,
        path: `${url.pathname}${url.search}`,
        method: options.method,
        headers: options.headers,
        ca: options.ca,
        servername: url.hostname,
        timeout: options.timeoutMs,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
          finish(() =>
            resolve({
              status: response.statusCode ?? 0,
              body: Buffer.concat(chunks).toString('utf8'),
            }),
          );
        });
        response.on('error', (error) => finish(() => reject(error)));
      },
    );

    request.on('timeout', () => {
      request.destroy(new LlmTimeoutError());
    });
    request.on('error', (error) => finish(() => reject(error)));

    if (options.body !== undefined) request.write(options.body);
    request.end();
  });
}

function wrapNetworkError(error: unknown): Error {
  if (error instanceof LlmTimeoutError || error instanceof LlmProviderError) return error;
  const code = (error as NodeJS.ErrnoException)?.code ?? '';
  if (/CERT|SSL|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/i.test(code)) {
    return new LlmProviderError('tls_certificate');
  }
  return new LlmProviderError('network');
}

interface GigaChatTokenResponse {
  access_token?: unknown;
  expires_at?: unknown;
}

export interface GigaChatConfigLike {
  authKey: string;
  scope: string;
  oauthUrl: string;
  apiBaseUrl: string;
  model: string;
  timeoutMs: number;
  queueWaitMs: number;
  temperature: number;
  maxTokens: number;
  jsonMode: boolean;
  caCertPath?: string;
  userAgent: string;
}

export interface GigaChatClientDeps {
  request?: (options: HttpRequestOptions) => Promise<HttpResponse>;
  now?: () => number;
}

/**
 * Клиент GigaChat.
 *
 * Схема по документации:
 * 1) ключ авторизации → токен доступа (живёт 30 минут), кэшируем и обновляем заранее;
 * 2) токен → POST /chat/completions с обязательным User-Agent;
 * 3) физлицам доступен один поток, поэтому запросы сериализуются.
 */
export class GigaChatClient implements LlmClient {
  readonly name: string;

  private readonly request: (options: HttpRequestOptions) => Promise<HttpResponse>;
  private readonly now: () => number;
  private readonly ca?: string[];

  private token: string | null = null;
  private tokenExpiresAt = 0;
  private tokenPromise: Promise<string> | null = null;

  /** Очередь: одновременно выполняется только один запрос к GigaChat. */
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly config: GigaChatConfigLike,
    deps: GigaChatClientDeps = {},
  ) {
    this.name = `gigachat:${config.model}`;
    this.request = deps.request ?? httpsRequest;
    this.now = deps.now ?? Date.now;
    this.ca = loadCaBundle(config.caCertPath);
  }

  async generate(input: GenerationInput): Promise<LlmGenerationResult> {
    const startedAt = this.now();

    // Занимаем место в очереди и ждём своей очереди не дольше queueWaitMs.
    let release!: () => void;
    const myTurn = new Promise<void>((resolve) => {
      release = resolve;
    });
    const previous = this.chain;
    this.chain = previous.then(() => myTurn);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const waitTimeout = new Promise<never>((_, reject) => {
      const remaining = Math.max(0, this.config.queueWaitMs - (this.now() - startedAt));
      timer = setTimeout(() => reject(new LlmTimeoutError()), remaining);
    });

    try {
      await Promise.race([previous, waitTimeout]);
    } catch (error) {
      release();
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
    }

    try {
      return await this.doGenerate(input);
    } finally {
      release();
    }
  }

  private async doGenerate(input: GenerationInput): Promise<LlmGenerationResult> {
    const { system, user } = buildPrompt(input);
    const promptText = `${system}\n${user}`;
    const body = JSON.stringify({
      model: this.config.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature: this.config.temperature,
      max_tokens: this.config.maxTokens,
      ...(this.config.jsonMode ? { response_format: { type: 'json_object' } } : {}),
    });

    let token = await this.getToken();
    let response = await this.sendChat(token, body);

    // Токен мог истечь между запросами — один раз обновляем и повторяем.
    if (response.status === 401) {
      this.invalidateToken();
      token = await this.getToken();
      response = await this.sendChat(token, body);
    }

    if (response.status === 402) throw new LlmProviderError('payment_required');
    if (response.status === 403) throw new LlmProviderError('forbidden');
    if (response.status === 413) throw new LlmProviderError('payload_too_large');
    if (response.status === 422) throw new LlmProviderError('invalid_params');
    if (response.status === 429) throw new LlmProviderError('rate_limited');
    if (response.status < 200 || response.status >= 300) {
      throw new LlmProviderError(`http_${response.status}`);
    }

    let data: ChatCompletionResponse;
    try {
      data = JSON.parse(response.body) as ChatCompletionResponse;
    } catch {
      throw new LlmProviderError('invalid_json');
    }

    const choice = data.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new LlmProviderError('empty_response');
    }
    if (choice?.finish_reason === 'blacklist') {
      throw new LlmProviderError('blacklist');
    }

    const variants = parseVariants(content);
    if (variants.length < 2) {
      throw new LlmProviderError(
        choice?.finish_reason === 'length' ? 'truncated_response' : 'invalid_format',
      );
    }

    const usage = extractUsage(data.usage) ?? estimateUsage(promptText, content);
    return { variants: variants.slice(0, 2), usage };
  }

  private async sendChat(token: string, body: string): Promise<HttpResponse> {
    try {
      return await this.request({
        url: `${this.config.apiBaseUrl.replace(/\/+$/u, '')}/chat/completions`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          // Без User-Agent api.giga.chat отвечает 403.
          'User-Agent': this.config.userAgent,
          'Content-Length': String(Buffer.byteLength(body)),
        },
        body,
        ca: this.ca,
        timeoutMs: this.config.timeoutMs,
      });
    } catch (error) {
      throw wrapNetworkError(error);
    }
  }

  private async getToken(): Promise<string> {
    // Запас 60 секунд: не используем токен, который вот-вот истечёт.
    if (this.token && this.now() < this.tokenExpiresAt - 60_000) {
      return this.token;
    }
    if (this.tokenPromise) return this.tokenPromise;

    this.tokenPromise = this.fetchToken().finally(() => {
      this.tokenPromise = null;
    });
    return this.tokenPromise;
  }

  private invalidateToken(): void {
    this.token = null;
    this.tokenExpiresAt = 0;
  }

  private async fetchToken(): Promise<string> {
    const body = new URLSearchParams({ scope: this.config.scope }).toString();

    let response: HttpResponse;
    try {
      response = await this.request({
        url: this.config.oauthUrl,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          // Уникальный идентификатор запроса в формате uuid4, новый на каждый запрос.
          RqUID: crypto.randomUUID(),
          Authorization: `Basic ${this.config.authKey}`,
          'User-Agent': this.config.userAgent,
          'Content-Length': String(Buffer.byteLength(body)),
        },
        body,
        ca: this.ca,
        timeoutMs: this.config.timeoutMs,
      });
    } catch (error) {
      throw wrapNetworkError(error);
    }

    if (response.status !== 200) {
      throw new LlmProviderError(`oauth_${response.status}`);
    }

    let data: GigaChatTokenResponse;
    try {
      data = JSON.parse(response.body) as GigaChatTokenResponse;
    } catch {
      throw new LlmProviderError('oauth_invalid_response');
    }

    const token = typeof data.access_token === 'string' ? data.access_token : '';
    if (!token) throw new LlmProviderError('oauth_invalid_response');

    const expiresAt =
      typeof data.expires_at === 'number' ? data.expires_at : this.now() + 30 * 60_000;

    this.token = token;
    this.tokenExpiresAt = expiresAt;
    return token;
  }
}

/** Собирает CA: стандартные корни Node.js + сертификат НУЦ Минцифры. */
export function loadCaBundle(certPath?: string): string[] | undefined {
  if (!certPath) return undefined;
  try {
    const pem = fs.readFileSync(certPath, 'utf8');
    if (!pem.includes('BEGIN CERTIFICATE')) return undefined;
    return [...tls.rootCertificates, pem];
  } catch {
    return undefined;
  }
}
