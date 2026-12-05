import type { VkConfig } from '../config';
import type { Logger } from '../logger';
import type { UsageStore } from '../usage/usageStore';

import {
  createVkApi,
  VkApiError,
  type VkApi,
  type VkMessage,
  type VkUpdate,
} from './api';
import { createVkAuth } from './auth';
import {
  commandNameForLog,
  createCommandHandler,
  type CommandContext,
} from './commands';
import { runLongPoll } from './longPoll';

export interface VkBotDeps {
  config: VkConfig;
  usageStore: UsageStore;
  logger: Logger;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
}

export interface VkBot {
  start(): void;
  stop(): void;
}

export interface HandleUpdateDeps {
  handler: (context: CommandContext) => string | null;
  api: VkApi;
  logger: Logger;
  now?: () => Date;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function toInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : null;
}

function extractMessage(object: unknown): VkMessage | null {
  const record = asRecord(object);
  if (!record) return null;

  // API >= 5.103: object.message. Старые версии: сам object.
  const message = asRecord(record.message) ?? record;
  const fromId = toInt(message.from_id);
  const peerId = toInt(message.peer_id) ?? fromId;
  if (fromId === null || peerId === null || fromId <= 0) return null;

  return {
    id: toInt(message.id) ?? undefined,
    from_id: fromId,
    peer_id: peerId,
    text: typeof message.text === 'string' ? message.text : '',
    date: toInt(message.date) ?? undefined,
  };
}

/**
 * Обрабатывает одно событие Long Poll.
 * Отвечает только в личных сообщениях: статистика не должна утекать в беседы.
 */
export async function handleVkUpdate(
  update: VkUpdate,
  deps: HandleUpdateDeps,
): Promise<void> {
  if (update.type !== 'message_new') return;

  const message = extractMessage(update.object);
  if (!message) return;

  // В личном диалоге peer_id совпадает с from_id. Беседы игнорируем.
  if (message.peer_id !== message.from_id) return;

  const reply = deps.handler({
    userId: message.from_id,
    peerId: message.peer_id,
    text: message.text,
    now: deps.now?.() ?? new Date(),
  });
  if (!reply) return;

  try {
    await deps.api.sendMessage(message.peer_id, reply);
    // В лог попадает только имя команды, без аргументов и текста сообщения.
    deps.logger.info('vk_command_handled', {
      fromId: message.from_id,
      command: commandNameForLog(message.text),
    });
  } catch (error) {
    deps.logger.warn('vk_send_error', {
      reason: error instanceof VkApiError ? `api_${error.code}` : 'network',
    });
  }
}

export function createVkBot(deps: VkBotDeps): VkBot {
  const { config, logger, usageStore } = deps;
  let controller: AbortController | null = null;
  let started = false;

  return {
    start(): void {
      if (started) return;
      if (!config.enabled) {
        logger.info('vk_bot_disabled', { reason: 'not_configured' });
        return;
      }

      started = true;
      const api = createVkApi(config, { fetchImpl: deps.fetchImpl });
      const auth = createVkAuth(config);
      const handler = createCommandHandler({ config, usageStore, auth });

      logger.info('vk_bot_started', {
        groupId: config.groupId,
        admins: config.adminUserIds.length,
        passwordConfigured: auth.hasPassword,
      });

      controller = new AbortController();
      void runLongPoll({
        api,
        logger,
        waitSec: config.longPollWaitSec,
        fetchImpl: deps.fetchImpl,
        sleep: deps.sleep,
        signal: controller.signal,
        onUpdate: (update) =>
          handleVkUpdate(update, {
            handler,
            api,
            logger,
            now: deps.now,
          }),
      }).catch((error: unknown) => {
        logger.error('vk_bot_stopped', {
          reason: error instanceof Error ? error.name : 'unknown',
        });
      });
    },

    stop(): void {
      controller?.abort();
      controller = null;
      started = false;
    },
  };
}
