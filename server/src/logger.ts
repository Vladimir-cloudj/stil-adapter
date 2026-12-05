/**
 * Минималистичный логгер.
 * ВАЖНО: сюда никогда не передаётся текст пользователя — только метаданные
 * (длина, пресет, длительность, результат). Это часть требования приватности.
 */
export interface Logger {
  info(event: string, meta?: Record<string, unknown>): void;
  warn(event: string, meta?: Record<string, unknown>): void;
  error(event: string, meta?: Record<string, unknown>): void;
}

function write(level: 'info' | 'warn' | 'error', event: string, meta?: Record<string, unknown>): void {
  const line = { time: new Date().toISOString(), level, event, ...meta };
  const target = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  target(JSON.stringify(line));
}

export const consoleLogger: Logger = {
  info: (event, meta) => write('info', event, meta),
  warn: (event, meta) => write('warn', event, meta),
  error: (event, meta) => write('error', event, meta),
};

/** Логгер для тестов: собирает события, ничего не печатает. */
export function createMemoryLogger(): Logger & { events: Array<{ level: string; event: string; meta?: Record<string, unknown> }> } {
  const events: Array<{ level: string; event: string; meta?: Record<string, unknown> }> = [];
  return {
    events,
    info: (event, meta) => events.push({ level: 'info', event, meta }),
    warn: (event, meta) => events.push({ level: 'warn', event, meta }),
    error: (event, meta) => events.push({ level: 'error', event, meta }),
  };
}
