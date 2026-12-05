import type { Logger } from '../logger';

import { VkApiError, type LongPollServer, type VkApi, type VkUpdate } from './api';

export interface LongPollRunnerDeps {
  api: VkApi;
  logger: Logger;
  waitSec: number;
  onUpdate: (update: VkUpdate) => Promise<void> | void;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
}

interface LongPollResponse {
  ts?: string;
  updates: VkUpdate[];
  failed?: number;
}

const MIN_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 60_000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function toTs(value: unknown): string | undefined {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

function describeError(error: unknown): string {
  if (error instanceof VkApiError) return `api_${error.code}`;
  if (error instanceof Error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') return 'timeout';
    return 'network';
  }
  return 'unknown';
}

function parseLongPollResponse(raw: unknown): LongPollResponse | null {
  const record = asRecord(raw);
  if (!record) return null;

  const updates: VkUpdate[] = [];
  if (Array.isArray(record.updates)) {
    for (const item of record.updates) {
      const update = asRecord(item);
      if (update && typeof update.type === 'string') {
        updates.push({ type: update.type, object: update.object });
      }
    }
  }

  const failed = typeof record.failed === 'number' ? record.failed : undefined;
  return { ts: toTs(record.ts), updates, failed };
}

async function pollOnce(
  fetchImpl: typeof fetch,
  session: LongPollServer,
  waitSec: number,
  signal?: AbortSignal,
): Promise<LongPollResponse | null> {
  // Ключ Long Poll — секрет, поэтому URL не логируется и не попадает в ошибки.
  const url = new URL(session.server);
  url.searchParams.set('act', 'a_check');
  url.searchParams.set('key', session.key);
  url.searchParams.set('ts', session.ts);
  url.searchParams.set('wait', String(waitSec));

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), (waitSec + 10) * 1000);

  try {
    const response = await fetchImpl(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new VkApiError('longpoll', response.status);
    }
    return parseLongPollResponse(await response.json());
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Бесконечный цикл Bots Long Poll API.
 *
 * Ошибки не роняют сервер: цикл логирует только код/причину и уходит
 * в backoff. Ключ и URL Long Poll никогда не попадают в логи.
 */
export async function runLongPoll(deps: LongPollRunnerDeps): Promise<void> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleep =
    deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let session: LongPollServer | null = null;
  let backoff = MIN_BACKOFF_MS;

  while (!deps.signal?.aborted) {
    try {
      if (!session) {
        session = await deps.api.getLongPollServer();
      }

      const response = await pollOnce(fetchImpl, session, deps.waitSec, deps.signal);
      if (deps.signal?.aborted) break;

      if (!response) {
        throw new VkApiError('longpoll', -1);
      }

      if (typeof response.failed === 'number') {
        if (response.failed === 1 && response.ts) {
          session.ts = response.ts;
          continue;
        }

        deps.logger.warn('vk_longpoll_failed', { code: response.failed });
        session = null;
        if (response.failed === 2 || response.failed === 3) {
          continue;
        }
        await sleep(backoff);
        backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
        continue;
      }

      if (response.ts) session.ts = response.ts;

      for (const update of response.updates) {
        if (deps.signal?.aborted) break;
        try {
          await deps.onUpdate(update);
        } catch (error) {
          // Не логируем текст сообщения: в нём может быть пароль.
          deps.logger.warn('vk_update_error', {
            type: update.type,
            reason: describeError(error),
          });
        }
      }

      backoff = MIN_BACKOFF_MS;
    } catch (error) {
      if (deps.signal?.aborted) break;
      deps.logger.warn('vk_longpoll_error', { reason: describeError(error) });
      // После сетевой ошибки или истёкшего ключа запрашиваем сессию заново.
      session = null;
      await sleep(backoff);
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
    }
  }
}
