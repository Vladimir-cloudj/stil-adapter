import path from 'node:path';

import { createApp } from './app';
import { createUserDirectory } from './auth/users';
import { loadConfig } from './config';
import { LimitStore } from './limit/limitStore';
import { createLlmClient } from './llm';
import { consoleLogger } from './logger';
import { UsageStore } from './usage/usageStore';
import { createVkBot } from './vk/bot';

const config = loadConfig();
const users = createUserDirectory(config.testUsers, { storagePath: config.usersFile });
const limitStore = new LimitStore(config.dailyLimit, undefined, {
  storagePath: config.limitFile || undefined,
});
const usageStore = new UsageStore({
  timeZone: config.vk.timeZone,
  storagePath: config.usageFile || undefined,
});
const llm = createLlmClient(config);
const staticDir = path.resolve(__dirname, '../../client/dist');
// alwaysdata (и другие PaaS) передают конкретный IP через IP/HOST.
// Если переменная не задана, Node слушает все интерфейсы.
const host = process.env.IP ?? process.env.HOST ?? '0.0.0.0';

const app = createApp({
  config,
  users,
  limitStore,
  usageStore,
  llm,
  logger: consoleLogger,
  staticDir,
});

const server = app.listen(config.port, host, () => {
  consoleLogger.info('server_started', {
    port: config.port,
    host: host ?? 'all-interfaces',
    llmProvider: llm.name,
    dailyLimit: config.dailyLimit,
    maxWords: config.maxWords,
    vkBotEnabled: config.vk.enabled,
    staticDir,
  });
});

const vkBot = createVkBot({
  config: config.vk,
  usageStore,
  logger: consoleLogger,
});

vkBot.start();

// Graceful shutdown
let isShuttingDown = false;

async function gracefulShutdown(signal: string) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  consoleLogger.info('graceful_shutdown_started', { signal });

  // Принудительный exit по таймауту
  const forceExit = setTimeout(() => {
    consoleLogger.error('graceful_shutdown_timeout');
    process.exit(1);
  }, 10000);

  try {
    // Остановить VK-бота
    vkBot.stop();

    // Закрыть HTTP-сервер
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });

    clearTimeout(forceExit);
    consoleLogger.info('graceful_shutdown_completed');
    process.exit(0);
  } catch (error) {
    consoleLogger.error('graceful_shutdown_error', {
      error: error instanceof Error ? error.message : 'unknown',
    });
    process.exit(1);
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
