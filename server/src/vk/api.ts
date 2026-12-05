import { randomInt } from 'node:crypto';

import type { VkConfig } from '../config';

export interface LongPollServer {
  server: string;
  key: string;
  ts: string;
}

export interface VkMessage {
  id?: number;
  from_id: number;
  peer_id: number;
  text: string;
  date?: number;
}

export interface VkUpdate {
  type: string;
  object?: unknown;
}

/** Ошибка VK API. В сообщении только метод и код — без токена и URL. */
export class VkApiError extends Error {
  constructor(
    public readonly method: string,
    public readonly code: number,
  ) {
    super(`VK API ${method} failed: ${code}`);
    this.name = 'VkApiError';
  }
}

export interface VkApi {
  getLongPollServer(): Promise<LongPollServer>;
  sendMessage(peerId: number, text: string): Promise<void>;
}

export interface VkApiDeps {
  fetchImpl?: typeof fetch;
}

const VK_API_BASE = 'https://api.vk.com/method';
const API_TIMEOUT_MS = 15_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

/**
 * Минимальный клиент VK API на fetch.
 *
 * Токен передаётся в теле POST-запроса, а не в URL, чтобы он реже попадал
 * в промежуточные логи. Сам токен и тело запроса нигде не логируются.
 */
export function createVkApi(config: VkConfig, deps: VkApiDeps = {}): VkApi {
  const fetchImpl = deps.fetchImpl ?? fetch;

  async function call<T>(method: string, params: Record<string, string>): Promise<T> {
    const body = new URLSearchParams({
      ...params,
      access_token: config.token,
      v: config.apiVersion,
    });

    let response: Response;
    try {
      response = await fetchImpl(`${VK_API_BASE}/${method}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: body.toString(),
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
    } catch {
      throw new VkApiError(method, -1);
    }

    if (!response.ok) {
      throw new VkApiError(method, response.status);
    }

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new VkApiError(method, -2);
    }

    const record = asRecord(data);
    if (!record) throw new VkApiError(method, -3);

    const error = asRecord(record.error);
    if (error) {
      const code = typeof error.error_code === 'number' ? error.error_code : -4;
      throw new VkApiError(method, code);
    }

    if (!('response' in record)) {
      throw new VkApiError(method, -5);
    }

    return record.response as T;
  }

  return {
    async getLongPollServer(): Promise<LongPollServer> {
      const response = await call<unknown>('groups.getLongPollServer', {
        group_id: String(config.groupId),
      });
      const record = asRecord(response);
      if (
        !record ||
        typeof record.server !== 'string' ||
        typeof record.key !== 'string' ||
        (typeof record.ts !== 'string' && typeof record.ts !== 'number')
      ) {
        throw new VkApiError('groups.getLongPollServer', -6);
      }
      return {
        server: record.server,
        key: record.key,
        ts: String(record.ts),
      };
    },

    async sendMessage(peerId: number, text: string): Promise<void> {
      await call<unknown>('messages.send', {
        peer_id: String(peerId),
        message: text,
        random_id: String(randomInt(0, 2_147_483_647)),
        dont_parse_links: '1',
      });
    },
  };
}
