import type { VkConfig } from '../config';
import type {
  DayUsageSummary,
  LatencySummary,
  UsageEvent,
  UserUsageSummary,
} from '../domain/usage';
import type { UsageStore } from '../usage/usageStore';

import type { VkAuth } from './auth';

export interface CommandContext {
  userId: number;
  peerId: number;
  text: string;
  now?: Date;
}

export interface CommandHandlerDeps {
  config: VkConfig;
  usageStore: UsageStore;
  auth: VkAuth;
}

export interface ParsedCommand {
  name: string;
  args: string;
}

const MAX_MESSAGE_LENGTH = 4000;
const MAX_LAST_LIMIT = 50;

const HELP = [
  'Стиль-Адаптер — статистика запросов.',
  '',
  '/auth <пароль> — открыть доступ на N минут',
  '/stats — сводка за сегодня',
  '/last [N] — последние N запросов (до 50)',
  '/user <логин> — сводка по пользователю',
  '/logout — закрыть доступ',
  '/help — эта справка',
  '',
  'Показываю только логин, время, токены и задержку ответа.',
].join('\n');

const COMMAND_ALIASES: Record<string, string> = {
  help: 'help',
  помощь: 'help',
  start: 'help',
  начать: 'help',
  auth: 'auth',
  login: 'auth',
  вход: 'auth',
  авторизация: 'auth',
  logout: 'logout',
  выход: 'logout',
  stats: 'stats',
  stat: 'stats',
  статистика: 'stats',
  last: 'last',
  последние: 'last',
  user: 'user',
  пользователь: 'user',
};

function clip(text: string): string {
  if (text.length <= MAX_MESSAGE_LENGTH) return text;
  return `${text.slice(0, MAX_MESSAGE_LENGTH - 1)}…`;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('ru-RU').format(value);
}

function pluralRequests(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'запрос';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'запроса';
  return 'запросов';
}

function formatDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

function formatTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(iso));
}

function formatShortTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

function formatMinutes(ms: number): string {
  return String(Math.max(1, Math.ceil(ms / 60_000)));
}

export function parseCommand(text: string): ParsedCommand | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const match = trimmed.match(/^[/!]?([^\s]+)\s*([\s\S]*)$/u);
  if (!match) return null;

  // В группах VK иногда присылает /stats@club123 — отбрасываем суффикс.
  const rawName = match[1].split('@')[0].toLowerCase();
  const name = COMMAND_ALIASES[rawName] ?? 'unknown';
  return { name, args: match[2].trim() };
}

/** Безопасное имя команды для логов: без аргументов, где может быть пароль. */
export function commandNameForLog(text: string): string {
  const parsed = parseCommand(text);
  return parsed ? parsed.name : 'empty';
}

function formatLatency(latency: LatencySummary | null): string {
  if (!latency) return 'Задержка ответа: нет данных';
  return `Задержка ответа: p95 ${latency.p95Ms} мс, медиана ${latency.p50Ms} мс, максимум ${latency.maxMs} мс`;
}

function formatStats(
  summary: DayUsageSummary,
  latency: LatencySummary | null,
  now: Date,
  timeZone: string,
): string {
  const header = `Статистика за ${formatDay(now, timeZone)} (${timeZone})`;
  if (summary.requests === 0) {
    return `${header}\nЗа сегодня запросов ещё не было.`;
  }

  const lines = summary.users.map((user) => {
    const last = user.lastAt ? formatShortTime(user.lastAt, timeZone) : '—';
    return `${user.username} — ${user.requests} ${pluralRequests(user.requests)}, ${formatNumber(
      user.totalTokens,
    )} токенов, последний в ${last}`;
  });

  return clip(
    [
      header,
      `Всего: ${summary.requests} ${pluralRequests(summary.requests)}, ${formatNumber(
        summary.totalTokens,
      )} токенов`,
      formatLatency(latency),
      '',
      ...lines,
    ].join('\n'),
  );
}

function formatLast(events: UsageEvent[], timeZone: string): string {
  if (events.length === 0) {
    return 'За всё время запросов ещё не было.';
  }

  const lines = events.map((event, index) => {
    const estimated = event.estimated ? ' (оценка)' : '';
    return `${index + 1}. ${formatTime(event.at, timeZone)} — ${event.username}, ${formatNumber(
      event.totalTokens,
    )} токенов${estimated}`;
  });

  return clip([`Последние ${events.length} ${pluralRequests(events.length)}:`, ...lines].join('\n'));
}

function formatUser(user: UserUsageSummary, now: Date, timeZone: string): string {
  return [
    `Пользователь ${user.username} за ${formatDay(now, timeZone)}:`,
    `Запросов: ${user.requests}`,
    `Токенов: ${formatNumber(user.totalTokens)}`,
    `Последний запрос: ${user.lastAt ? formatTime(user.lastAt, timeZone) : '—'}`,
  ].join('\n');
}

function denyAdmin(userId: number): string {
  return [
    'Доступ только для администраторов.',
    `Ваш VK ID: ${userId}.`,
    'Добавьте его в VK_ADMIN_USER_IDS в server/.env и перезапустите сервер.',
  ].join('\n');
}

/**
 * Обработчик команд VK-бота.
 * Возвращает текст ответа или null, если сообщение нужно игнорировать.
 */
export function createCommandHandler(
  deps: CommandHandlerDeps,
): (context: CommandContext) => string | null {
  const { config, usageStore, auth } = deps;
  const timeZone = config.timeZone;

  return function handle(context: CommandContext): string | null {
    const parsed = parseCommand(context.text);
    if (!parsed) return null;

    const now = context.now ?? new Date();
    const { userId } = context;

    if (parsed.name === 'help') {
      return auth.isAdmin(userId)
        ? HELP
        : [
            HELP,
            '',
            'Доступ к статистике есть только у администраторов.',
            `Ваш VK ID: ${userId}. Добавьте его в VK_ADMIN_USER_IDS в server/.env.`,
          ].join('\n');
    }

    if (parsed.name === 'auth') {
      if (!auth.hasAdmins) {
        return [
          'Список администраторов пуст.',
          `Ваш VK ID: ${userId}.`,
          'Добавьте его в VK_ADMIN_USER_IDS в server/.env и перезапустите сервер.',
        ].join('\n');
      }
      if (!auth.isAdmin(userId)) return denyAdmin(userId);
      if (!auth.hasPassword) {
        return 'Пароль для бота не настроен на сервере. Добавьте VK_ADMIN_PASSWORD в server/.env.';
      }
      if (!parsed.args) {
        return 'Укажите пароль: /auth <пароль>';
      }

      const result = auth.authenticate(userId, parsed.args);
      if (result.ok) {
        return [
          `Доступ открыт на ${auth.ttlMinutes} мин.`,
          'Команды: /stats, /last, /user, /logout.',
        ].join('\n');
      }
      if (result.reason === 'blocked') {
        return `Слишком много неверных попыток. Повторите через ${formatMinutes(
          result.retryAfterMs ?? 0,
        )} мин.`;
      }
      if (result.reason === 'no_password') {
        return 'Пароль для бота не настроен на сервере. Добавьте VK_ADMIN_PASSWORD в server/.env.';
      }
      if (result.reason === 'not_admin') return denyAdmin(userId);
      return 'Неверный пароль.';
    }

    if (parsed.name === 'logout') {
      if (!auth.isAdmin(userId)) return denyAdmin(userId);
      auth.logout(userId);
      return 'Доступ закрыт.';
    }

    if (parsed.name === 'stats' || parsed.name === 'last' || parsed.name === 'user') {
      if (!auth.hasAdmins) {
        return [
          'Список администраторов пуст.',
          `Ваш VK ID: ${userId}.`,
          'Добавьте его в VK_ADMIN_USER_IDS в server/.env и перезапустите сервер.',
        ].join('\n');
      }
      if (!auth.isAdmin(userId)) return denyAdmin(userId);
      if (!auth.isAuthorized(userId)) {
        return 'Требуется авторизация. Отправьте /auth <пароль>.';
      }

      if (parsed.name === 'stats') {
        return formatStats(usageStore.today(), usageStore.latencyForDay(), now, timeZone);
      }

      if (parsed.name === 'last') {
        const requested = Number.parseInt(parsed.args, 10);
        const limit = Number.isFinite(requested)
          ? Math.min(MAX_LAST_LIMIT, Math.max(1, requested))
          : 10;
        return formatLast(usageStore.recent(limit), timeZone);
      }

      if (!parsed.args) {
        return 'Укажите логин: /user Max';
      }
      const user = usageStore.userSummary(parsed.args);
      return user
        ? formatUser(user, now, timeZone)
        : `За сегодня по пользователю ${parsed.args} запросов нет.`;
    }

    return 'Неизвестная команда. Отправьте /help.';
  };
}
