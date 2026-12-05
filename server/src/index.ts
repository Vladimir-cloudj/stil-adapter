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
const limitStore = new LimitStore(config.dailyLimit);
const usageStore = new UsageStore({ timeZone: config.vk.timeZone });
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

app.listen(config.port, host, () => {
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
