import type { Express } from 'express';
import request from 'supertest';

import { createApp } from '../src/app';
import { createUserDirectory } from '../src/auth/users';
import type { AppConfig } from '../src/config';
import type { GenerationInput } from '../src/domain/types';
import { LimitStore } from '../src/limit/limitStore';
import type { LlmClient, LlmGenerationResult } from '../src/llm/provider';
import { createMemoryLogger, type Logger } from '../src/logger';
import { UsageStore } from '../src/usage/usageStore';

export interface TestContext {
  app: Express;
  logger: Logger & { events: Array<{ level: string; event: string; meta?: Record<string, unknown> }> };
  limitStore: LimitStore;
  usageStore: UsageStore;
  config: AppConfig;
}

export function makeConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 0,
    isProduction: false,
    jwtSecret: 'test-secret',
    jwtExpiresIn: '1h',
    dailyLimit: 3,
    guestDailyLimit: 5,
    maxWords: 60,
    usersFile: '',
    limitFile: '',
    usageFile: '',
    registrationEnabled: true,
    registrationInviteCode: '',
    llm: {
      provider: 'mock',
      baseUrl: 'http://localhost',
      apiKey: '',
      model: 'test-model',
      timeoutMs: 1000,
      temperature: 0.8,
      jsonMode: true,
      mockDelayMs: 0,
    },
    gigachat: {
      authKey: 'test-auth-key',
      scope: 'GIGACHAT_API_PERS',
      oauthUrl: 'https://oauth.test/api/v2/oauth',
      apiBaseUrl: 'https://api.test/v1',
      model: 'GigaChat-2',
      timeoutMs: 1000,
      queueWaitMs: 5000,
      temperature: 0.8,
      maxTokens: 700,
      jsonMode: false,
      caCertPath: undefined,
      userAgent: 'style-adapter-test/1.0',
    },
    vk: {
      enabled: false,
      groupId: 0,
      token: '',
      adminUserIds: [],
      adminPassword: '',
      authTtlMinutes: 30,
      apiVersion: '5.199',
      longPollWaitSec: 25,
      timeZone: 'Europe/Moscow',
    },
    testUsers: [{ username: 'Max', password: 'Max12345' }],
    disableRateLimit: true, // Отключаем rate limit в тестах
    ...overrides,
  };
}

export function buildTestApp(options: {
  llm: LlmClient;
  dailyLimit?: number;
  now?: () => Date;
  usersFile?: string;
  limitFile?: string;
  usageFile?: string;
  registrationEnabled?: boolean;
  registrationInviteCode?: string;
  isProduction?: boolean;
}): TestContext {
  const config = makeConfig({
    dailyLimit: options.dailyLimit ?? 3,
    ...(options.isProduction !== undefined ? { isProduction: options.isProduction } : {}),
    ...(options.registrationEnabled !== undefined
      ? { registrationEnabled: options.registrationEnabled }
      : {}),
    ...(options.registrationInviteCode !== undefined
      ? { registrationInviteCode: options.registrationInviteCode }
      : {}),
  });
  const logger = createMemoryLogger();
  const limitStore = new LimitStore(config.dailyLimit, options.now, {
    storagePath: options.limitFile,
  });
  const usageStore = new UsageStore({
    timeZone: config.vk.timeZone,
    now: options.now,
    storagePath: options.usageFile,
  });
  const app = createApp({
    config,
    users: createUserDirectory(config.testUsers, {
      rounds: 4,
      storagePath: options.usersFile,
    }),
    limitStore,
    usageStore,
    llm: options.llm,
    logger,
  });
  return { app, logger, limitStore, usageStore, config };
}

export async function login(app: Express, username = 'Max', password = 'Max12345'): Promise<string> {
  const response = await request(app).post('/api/auth/login').send({ username, password });
  if (response.status !== 200) {
    throw new Error(`login failed: ${response.status}`);
  }
  return response.body.token as string;
}

export function transformPayload(overrides: Partial<GenerationInput> = {}) {
  return {
    text: 'Встреча с Анной в 15:00, не опаздывай.',
    preset: 'friends',
    tone: 'friendly',
    lengthMode: 'same',
    formality: 40,
    factsMode: 'preserve',
    ...overrides,
  };
}

/** Простой детерминированный LLM-клиент для интеграционных тестов. */
export class FakeLlm implements LlmClient {
  readonly name = 'fake';
  calls = 0;

  constructor(private readonly behavior: (input: GenerationInput) => string[] | Promise<string[]>) {}

  async generate(input: GenerationInput): Promise<LlmGenerationResult> {
    this.calls += 1;
    const variants = await this.behavior(input);
    return {
      variants,
      usage: {
        promptTokens: 10,
        completionTokens: 20,
        totalTokens: 30,
        estimated: true,
      },
    };
  }
}
