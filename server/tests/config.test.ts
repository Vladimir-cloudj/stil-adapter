import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { loadConfig } from '../src/config';
import { loadCaBundle } from '../src/llm/gigachat';

function env(overrides: Record<string, string>): NodeJS.ProcessEnv {
  return { ...overrides } as NodeJS.ProcessEnv;
}

describe('loadConfig — провайдеры', () => {
  it('по умолчанию включает mock и не требует ключей', () => {
    const config = loadConfig(env({}));
    expect(config.llm.provider).toBe('mock');
    expect(config.gigachat.authKey).toBe('');
  });

  it('production без JWT_SECRET выбрасывает ошибку', () => {
    expect(() => loadConfig(env({ NODE_ENV: 'production' }))).toThrow('JWT_SECRET не задан');
  });

  it('production с пустым JWT_SECRET выбрасывает ошибку', () => {
    expect(() => loadConfig(env({ NODE_ENV: 'production', JWT_SECRET: '   ' }))).toThrow(
      'JWT_SECRET не задан',
    );
  });

  it('production с JWT_SECRET работает', () => {
    const config = loadConfig(env({ NODE_ENV: 'production', JWT_SECRET: 'test-secret-12345' }));
    expect(config.jwtSecret).toBe('test-secret-12345');
    expect(config.isProduction).toBe(true);
    expect(loadConfig(env({})).isProduction).toBe(false);
  });

  it('dev без JWT_SECRET генерирует случайный секрет', () => {
    const config1 = loadConfig(env({ NODE_ENV: 'development' }));
    const config2 = loadConfig(env({ NODE_ENV: 'development' }));
    expect(config1.jwtSecret).toBeTruthy();
    expect(config1.jwtSecret).not.toBe(config2.jwtSecret); // разные случайные секреты
  });

  it('пользовательский JWT по умолчанию живёт 1 час и настраивается JWT_EXPIRES_IN', () => {
    expect(loadConfig(env({})).jwtExpiresIn).toBe('1h');
    expect(loadConfig(env({ JWT_EXPIRES_IN: ' 2h ' })).jwtExpiresIn).toBe('2h');
  });

  it('регистрация по умолчанию закрыта, включается REGISTRATION_ENABLED=true', () => {
    expect(loadConfig(env({})).registrationEnabled).toBe(false);
    expect(loadConfig(env({ REGISTRATION_ENABLED: 'false' })).registrationEnabled).toBe(false);
    expect(loadConfig(env({ REGISTRATION_ENABLED: 'true' })).registrationEnabled).toBe(true);
    expect(loadConfig(env({ REGISTRATION_ENABLED: 'TRUE' })).registrationEnabled).toBe(true);
  });

  it('пути к файлам состояния читаются из env и указывают в server/data по умолчанию', () => {
    const defaults = loadConfig(env({}));
    expect(defaults.usersFile).toMatch(/server[\\/]data[\\/]users\.json$/u);
    expect(defaults.limitFile).toMatch(/server[\\/]data[\\/]limits\.json$/u);
    expect(defaults.usageFile).toMatch(/server[\\/]data[\\/]usage\.json$/u);

    const custom = loadConfig(
      env({
        USERS_FILE: 'var/users.json',
        LIMIT_FILE: 'var/limits.json',
        USAGE_FILE: 'var/usage.json',
      }),
    );
    expect(path.isAbsolute(custom.usersFile)).toBe(true);
    expect(custom.usersFile).toMatch(/var[\\/]users\.json$/u);
    expect(custom.limitFile).toMatch(/var[\\/]limits\.json$/u);
    expect(custom.usageFile).toMatch(/var[\\/]usage\.json$/u);
  });

  it('инвайт-код регистрации читается из REGISTRATION_INVITE_CODE', () => {
    expect(loadConfig(env({})).registrationInviteCode).toBe('');
    expect(loadConfig(env({ REGISTRATION_INVITE_CODE: ' secret ' })).registrationInviteCode).toBe(
      'secret',
    );
  });

  it('гостевой лимит по умолчанию 5 и настраивается через GUEST_DAILY_LIMIT', () => {
    expect(loadConfig(env({})).guestDailyLimit).toBe(5);
    expect(loadConfig(env({ GUEST_DAILY_LIMIT: '7' })).guestDailyLimit).toBe(7);
    expect(loadConfig(env({ GUEST_DAILY_LIMIT: '0' })).guestDailyLimit).toBe(1);
  });

  it('dev с NODE_ENV из process.env не считается production', () => {
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const config = loadConfig(env({ NODE_ENV: 'development' }));
      expect(config.jwtSecret).toBeTruthy();
    } finally {
      process.env.NODE_ENV = originalEnv;
    }
  });

  it('автоматически включает GigaChat, если ключ задан, а провайдер не указан', () => {
    const config = loadConfig(env({ GIGACHAT_AUTH_KEY: 'test-key' }));
    expect(config.llm.provider).toBe('gigachat');
    expect(config.gigachat.authKey).toBe('test-key');
  });

  it('собирает ключ авторизации из Client ID и Client Secret', () => {
    const config = loadConfig(
      env({ GIGACHAT_CLIENT_ID: 'my-id', GIGACHAT_CLIENT_SECRET: 'my-secret' }),
    );
    expect(config.llm.provider).toBe('gigachat');
    expect(config.gigachat.authKey).toBe(
      Buffer.from('my-id:my-secret', 'utf8').toString('base64'),
    );
  });

  it('готовый GIGACHAT_AUTH_KEY имеет приоритет над парой ID/Secret', () => {
    const config = loadConfig(
      env({
        GIGACHAT_AUTH_KEY: 'ready-key',
        GIGACHAT_CLIENT_ID: 'my-id',
        GIGACHAT_CLIENT_SECRET: 'my-secret',
      }),
    );
    expect(config.gigachat.authKey).toBe('ready-key');
  });

  it('явный LLM_PROVIDER=mock имеет приоритет над наличием ключа', () => {
    const config = loadConfig(env({ LLM_PROVIDER: 'mock', GIGACHAT_AUTH_KEY: 'test-key' }));
    expect(config.llm.provider).toBe('mock');
  });

  it('включает GigaChat и читает его настройки', () => {
    const config = loadConfig(
      env({
        LLM_PROVIDER: 'gigachat',
        GIGACHAT_AUTH_KEY: 'test-key',
        GIGACHAT_SCOPE: 'GIGACHAT_API_PERS',
        GIGACHAT_MODEL: 'GigaChat-2-Pro',
        GIGACHAT_TIMEOUT_MS: '9000',
        GIGACHAT_MAX_TOKENS: '900',
      }),
    );

    expect(config.llm.provider).toBe('gigachat');
    expect(config.gigachat.authKey).toBe('test-key');
    expect(config.gigachat.model).toBe('GigaChat-2-Pro');
    expect(config.gigachat.timeoutMs).toBe(9000);
    expect(config.gigachat.maxTokens).toBe(900);
    expect(config.gigachat.oauthUrl).toContain('ngw.devices.sberbank.ru');
    expect(config.gigachat.apiBaseUrl).toBe('https://api.giga.chat/v1');
    expect(config.gigachat.scope).toBe('GIGACHAT_API_PERS');
  });

  it('по умолчанию указывает на встроенный сертификат Минцифры', () => {
    const config = loadConfig(env({ LLM_PROVIDER: 'gigachat' }));
    expect(config.gigachat.caCertPath).toMatch(/russian_trusted_root_ca\.crt$/u);
  });

  it('не подставляет ключ GigaChat в конфиг OpenAI', () => {
    const config = loadConfig(env({ LLM_PROVIDER: 'openai', LLM_API_KEY: 'openai-key' }));
    expect(config.llm.provider).toBe('openai');
    expect(config.llm.apiKey).toBe('openai-key');
    expect(config.gigachat.authKey).toBe('');
  });
});

describe('loadConfig — VK-бот', () => {
  it('выключен без токена и ID сообщества', () => {
    const config = loadConfig(env({}));
    expect(config.vk.enabled).toBe(false);
    expect(config.vk.groupId).toBe(0);
    expect(config.vk.adminUserIds).toEqual([]);
  });

  it('включается при наличии токена и ID, читает админов и часовой пояс', () => {
    const config = loadConfig(
      env({
        VK_GROUP_TOKEN: 'community-token',
        VK_GROUP_ID: '-123456789',
        VK_ADMIN_USER_IDS: '111, id222, 333, 111',
        VK_ADMIN_PASSWORD: 'test-password',
        VK_TIMEZONE: 'UTC',
        VK_LONGPOLL_WAIT: '60',
      }),
    );

    expect(config.vk.enabled).toBe(true);
    expect(config.vk.groupId).toBe(123456789);
    expect(config.vk.token).toBe('community-token');
    expect(config.vk.adminUserIds).toEqual([111, 222, 333]);
    expect(config.vk.adminPassword).toBe('test-password');
    expect(config.vk.timeZone).toBe('UTC');
    expect(config.vk.longPollWaitSec).toBe(60);
  });

  it('VK_BOT_ENABLED=false выключает бота даже при заданных ключах', () => {
    const config = loadConfig(
      env({
        VK_BOT_ENABLED: 'false',
        VK_GROUP_TOKEN: 'community-token',
        VK_GROUP_ID: '123',
      }),
    );
    expect(config.vk.enabled).toBe(false);
  });

  it('некорректный часовой пояс заменяется на Europe/Moscow', () => {
    const config = loadConfig(
      env({ VK_GROUP_TOKEN: 'token', VK_GROUP_ID: '123', VK_TIMEZONE: 'Mars/Base' }),
    );
    expect(config.vk.timeZone).toBe('Europe/Moscow');
  });
});

describe('loadCaBundle', () => {
  it('загружает стандартные корни Node.js вместе с сертификатом Минцифры', () => {
    const bundle = loadCaBundle(path.resolve(process.cwd(), 'certs/russian_trusted_root_ca.crt'));
    expect(bundle).toBeDefined();
    expect(bundle?.length ?? 0).toBeGreaterThan(1);
    expect(bundle?.some((cert) => cert.includes('BEGIN CERTIFICATE'))).toBe(true);
  });

  it('возвращает undefined, если файла нет', () => {
    expect(loadCaBundle(path.resolve(process.cwd(), 'certs/does-not-exist.crt'))).toBeUndefined();
  });

  it('возвращает undefined без пути', () => {
    expect(loadCaBundle(undefined)).toBeUndefined();
  });
});
