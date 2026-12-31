import { randomBytes } from 'node:crypto';
import path from 'node:path';

import dotenv from 'dotenv';

// Явно читаем server/.env независимо от того, из какой папки запущен процесс.
dotenv.config({ path: path.resolve(__dirname, '../.env') });

export type LlmProviderName = 'mock' | 'openai' | 'gigachat';

export interface LlmConfig {
  provider: LlmProviderName;
  /** Базовый URL OpenAI-совместимого API (OpenAI, OpenRouter и т.п.). */
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Таймаут запроса к LLM. По ТЗ целевое время ответа — 5–10 секунд. */
  timeoutMs: number;
  temperature: number;
  /** Просить у провайдера JSON-ответ (response_format=json_object). */
  jsonMode: boolean;
  /** Искусственная задержка mock-провайдера, чтобы был виден спиннер. */
  mockDelayMs: number;
}

export interface GigaChatConfig {
  /** Ключ авторизации из личного кабинета Studio (Base64 от Client ID:Client Secret). */
  authKey: string;
  scope: string;
  oauthUrl: string;
  apiBaseUrl: string;
  model: string;
  timeoutMs: number;
  /** Сколько ждать в очереди, пока предыдущий запрос к GigaChat завершится. */
  queueWaitMs: number;
  temperature: number;
  maxTokens: number;
  /** Структурированный ответ. По умолчанию выключен: промпт и так требует JSON. */
  jsonMode: boolean;
  /** Путь к корневому сертификату НУЦ Минцифры. */
  caCertPath?: string;
  userAgent: string;
}

export interface TestUserConfig {
  username: string;
  password: string;
}

export interface VkConfig {
  /** Бот включён и настроен (есть токен и ID сообщества). */
  enabled: boolean;
  groupId: number;
  /** Ключ доступа сообщества. Никогда не логируется. */
  token: string;
  /** VK ID администраторов, которым доступна статистика. */
  adminUserIds: number[];
  /** Общий пароль для /auth. Никогда не логируется. */
  adminPassword: string;
  /** Время жизни сессии после /auth. */
  authTtlMinutes: number;
  apiVersion: string;
  longPollWaitSec: number;
  timeZone: string;
}

export interface AppConfig {
  port: number;
  /** NODE_ENV === 'production'; включает HSTS и другие прод-настройки. */
  isProduction: boolean;
  jwtSecret: string;
  jwtExpiresIn: string;
  dailyLimit: number;
  /** Суточный лимит преобразований для гостя (у каждого гостя свой счётчик). */
  guestDailyLimit: number;
  maxWords: number;
  /** JSON-файл с зарегистрированными пользователями. */
  usersFile: string;
  /** JSON-файл со счётчиками дневного лимита. */
  limitFile: string;
  /** JSON-файл со статистикой запросов и токенов. */
  usageFile: string;
  /** Разрешена ли самостоятельная регистрация (по умолчанию выключена). */
  registrationEnabled: boolean;
  /** Если задан — при регистрации обязателен совпадающий инвайт-код. */
  registrationInviteCode: string;
  llm: LlmConfig;
  gigachat: GigaChatConfig;
  vk: VkConfig;
  testUsers: TestUserConfig[];
  /** Отключить rate limiting (только для тестов). */
  disableRateLimit?: boolean;
}

function readInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function readFloat(value: string | undefined, fallback: number): number {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** ID сообщества: принимаем 123, -123, club123, public123. */
function readGroupId(value: string | undefined): number {
  const match = (value ?? '').trim().match(/\d+/u);
  const parsed = match ? Number.parseInt(match[0], 10) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/** Список VK ID через запятую, точку с запятой или пробел. */
function readIdList(value: string | undefined): number[] {
  const parts = (value ?? '').split(/[,;\s]+/u).filter(Boolean);
  const ids = parts
    .map((part) => Number.parseInt(part.replace(/^id/iu, ''), 10))
    .filter((id) => Number.isFinite(id) && id > 0);
  return [...new Set(ids)];
}

function readTimeZone(value: string | undefined): string {
  const candidate = value?.trim() || 'Europe/Moscow';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    console.warn('[config] VK_TIMEZONE содержит неизвестный часовой пояс, используется Europe/Moscow');
    return 'Europe/Moscow';
  }
}

function readProvider(env: NodeJS.ProcessEnv): LlmProviderName {
  const value = env.LLM_PROVIDER?.trim().toLowerCase();
  if (value === 'openai') return 'openai';
  if (value === 'gigachat') return 'gigachat';
  if (value === 'mock') return 'mock';
  // Удобство: если провайдер не указан, но ключ GigaChat есть — включаем GigaChat.
  if (!value && hasGigaChatCredentials(env)) return 'gigachat';
  return 'mock';
}

function hasGigaChatCredentials(env: NodeJS.ProcessEnv): boolean {
  if (env.GIGACHAT_AUTH_KEY?.trim()) return true;
  return Boolean(env.GIGACHAT_CLIENT_ID?.trim() && env.GIGACHAT_CLIENT_SECRET?.trim());
}

/**
 * Ключ авторизации GigaChat — это Base64 от `Client ID:Client Secret`.
 * Принимаем и готовый ключ, и пару Client ID / Client Secret:
 * во втором случае собираем Base64 сами, чтобы не требовать ручного кодирования.
 */
function resolveGigaChatAuthKey(env: NodeJS.ProcessEnv): string {
  const direct = env.GIGACHAT_AUTH_KEY?.trim();
  if (direct) return direct;

  const clientId = env.GIGACHAT_CLIENT_ID?.trim();
  const clientSecret = env.GIGACHAT_CLIENT_SECRET?.trim();
  if (clientId && clientSecret) {
    return Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');
  }
  return '';
}

/** Путь к сертификату по умолчанию: server/certs/... (работает и в src, и в dist). */
function defaultCaCertPath(): string {
  return path.resolve(__dirname, '../certs/russian_trusted_root_ca.crt');
}

/** Файл состояния: server/data/<name> (работает и в src, и в dist). */
function defaultDataFile(name: string): string {
  return path.resolve(__dirname, '../data', name);
}

/** Абсолютный путь из env или путь по умолчанию в server/data. */
function readFilePath(value: string | undefined, defaultName: string): string {
  const trimmed = value?.trim();
  return trimmed ? path.resolve(trimmed) : defaultDataFile(defaultName);
}

/**
 * Конфигурация приложения из переменных окружения.
 * Секреты (JWT_SECRET, LLM_API_KEY, GIGACHAT_AUTH_KEY) никогда не попадают в клиентский код.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const provider = readProvider(env);
  const isProduction = env.NODE_ENV === 'production';

  // Fail-fast: в production JWT_SECRET обязателен.
  const envSecret = env.JWT_SECRET?.trim();
  if (isProduction && !envSecret) {
    throw new Error(
      'JWT_SECRET не задан. В production это обязательная переменная окружения. ' +
        'Сгенерируйте секрет: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"',
    );
  }

  // В dev без JWT_SECRET генерируем случайный секрет: сессии живут до рестарта.
  const jwtSecret = envSecret ?? randomBytes(32).toString('hex');
  if (!envSecret) {
    console.warn(
      '[config] JWT_SECRET не задан — сгенерирован случайный секрет. Сессии сбросятся после рестарта.',
    );
  }

  if (provider === 'openai' && !env.LLM_API_KEY?.trim()) {
    // Не бросаем исключение: приложение запускается, а ошибку видно в UI и логах.
    console.warn('[config] LLM_PROVIDER=openai, но LLM_API_KEY не задан');
  }
  if (provider === 'gigachat' && !hasGigaChatCredentials(env)) {
    console.warn(
      '[config] LLM_PROVIDER=gigachat, но ключ не задан. ' +
        'Добавьте GIGACHAT_AUTH_KEY или пару GIGACHAT_CLIENT_ID + GIGACHAT_CLIENT_SECRET ' +
        'в server/.env (в чат и в код их вставлять не нужно).',
    );
  }
  const vkToken = env.VK_GROUP_TOKEN?.trim() ?? '';
  const vkGroupId = readGroupId(env.VK_GROUP_ID);
  const vkAdminUserIds = readIdList(env.VK_ADMIN_USER_IDS);
  const vkAdminPassword = env.VK_ADMIN_PASSWORD?.trim() ?? '';
  const vkEnabledByFlag = env.VK_BOT_ENABLED?.trim().toLowerCase() !== 'false';
  const vkEnabled = vkEnabledByFlag && Boolean(vkToken && vkGroupId);

  if (vkEnabledByFlag && vkToken && !vkGroupId) {
    console.warn('[config] VK_GROUP_TOKEN задан, но VK_GROUP_ID не указан — VK-бот выключен');
  }
  if (vkEnabledByFlag && vkGroupId && !vkToken) {
    console.warn('[config] VK_GROUP_ID задан, но VK_GROUP_TOKEN не указан — VK-бот выключен');
  }
  if (vkEnabled && !vkAdminPassword) {
    console.warn(
      '[config] VK_ADMIN_PASSWORD не задан — статистика в боте недоступна. ' +
        'Добавьте пароль в server/.env (в чат и в код его вставлять не нужно).',
    );
  }
  if (vkEnabled && vkAdminUserIds.length === 0) {
    console.warn(
      '[config] VK_ADMIN_USER_IDS пуст — бот только подскажет VK ID отправителя. ' +
        'Добавьте ID в server/.env.',
    );
  }

  return {
    port: readInt(env.PORT, 3000),
    isProduction,
    jwtSecret,
    // Короткий TTL ограничивает время жизни украденного из localStorage токена.
    jwtExpiresIn: env.JWT_EXPIRES_IN?.trim() || '1h',
    dailyLimit: readInt(env.DAILY_LIMIT, 50),
    guestDailyLimit: Math.max(1, readInt(env.GUEST_DAILY_LIMIT, 5)),
    maxWords: readInt(env.MAX_WORDS, 60),
    usersFile: readFilePath(env.USERS_FILE, 'users.json'),
    limitFile: readFilePath(env.LIMIT_FILE, 'limits.json'),
    usageFile: readFilePath(env.USAGE_FILE, 'usage.json'),
    registrationEnabled: env.REGISTRATION_ENABLED?.trim().toLowerCase() === 'true',
    registrationInviteCode: env.REGISTRATION_INVITE_CODE?.trim() ?? '',
    llm: {
      provider,
      baseUrl: env.LLM_BASE_URL?.trim() || 'https://api.openai.com/v1',
      apiKey: env.LLM_API_KEY?.trim() || '',
      model: env.LLM_MODEL?.trim() || 'gpt-4o-mini',
      timeoutMs: readInt(env.LLM_TIMEOUT_MS, 8000),
      temperature: readFloat(env.LLM_TEMPERATURE, 0.8),
      jsonMode: env.LLM_JSON_MODE !== 'false',
      mockDelayMs: readInt(env.MOCK_DELAY_MS, 700),
    },
    gigachat: {
      authKey: resolveGigaChatAuthKey(env),
      scope: env.GIGACHAT_SCOPE?.trim() || 'GIGACHAT_API_PERS',
      oauthUrl:
        env.GIGACHAT_OAUTH_URL?.trim() || 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth',
      apiBaseUrl: env.GIGACHAT_API_BASE_URL?.trim() || 'https://api.giga.chat/v1',
      model: env.GIGACHAT_MODEL?.trim() || 'GigaChat-2',
      timeoutMs: readInt(env.GIGACHAT_TIMEOUT_MS, readInt(env.LLM_TIMEOUT_MS, 8000)),
      queueWaitMs: readInt(env.GIGACHAT_QUEUE_WAIT_MS, 15000),
      temperature: readFloat(env.GIGACHAT_TEMPERATURE, readFloat(env.LLM_TEMPERATURE, 0.8)),
      maxTokens: readInt(env.GIGACHAT_MAX_TOKENS, 900),
      jsonMode: env.GIGACHAT_JSON_MODE === 'true',
      caCertPath: env.GIGACHAT_CA_CERT?.trim() || defaultCaCertPath(),
      userAgent: env.GIGACHAT_USER_AGENT?.trim() || 'style-adapter/1.0',
    },
    vk: {
      enabled: vkEnabled,
      groupId: vkGroupId,
      token: vkToken,
      adminUserIds: vkAdminUserIds,
      adminPassword: vkAdminPassword,
      authTtlMinutes: Math.max(1, readInt(env.VK_AUTH_TTL_MINUTES, 30)),
      apiVersion: env.VK_API_VERSION?.trim() || '5.199',
      longPollWaitSec: Math.min(90, Math.max(1, readInt(env.VK_LONGPOLL_WAIT, 25))),
      timeZone: readTimeZone(env.VK_TIMEZONE),
    },
    testUsers: [
      { username: 'Max', password: env.USER_MAX_PASSWORD?.trim() || 'Max12345' },
      { username: 'Medium', password: env.USER_MEDIUM_PASSWORD?.trim() || 'Medium12345' },
      { username: 'Hard', password: env.USER_HARD_PASSWORD?.trim() || 'Hard12345' },
    ],
  };
}
