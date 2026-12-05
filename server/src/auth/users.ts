import fs from 'node:fs';
import path from 'node:path';

import bcrypt from 'bcryptjs';

import type { TestUserConfig } from '../config';

export interface UserRecord {
  username: string;
  passwordHash: string;
}

interface StoredUser extends UserRecord {
  createdAt: string;
}

export interface UserDirectoryOptions {
  /** Количество раундов bcrypt. В тестах можно уменьшить. */
  rounds?: number;
  /** JSON-файл для зарегистрированных пользователей. Без пути данные живут только в памяти. */
  storagePath?: string;
}

/** Логин уже занят (без учёта регистра). */
export class UsernameTakenError extends Error {
  constructor(username: string) {
    super(`Логин «${username}» уже занят`);
    this.name = 'UsernameTakenError';
  }
}

export interface UserDirectory {
  /** Поиск пользователя без учёта регистра логина. */
  find(username: string): UserRecord | undefined;
  /** Проверка пары логин/пароль. Возвращает запись при успехе. */
  verify(username: string, password: string): Promise<UserRecord | undefined>;
  /** Регистрирует пользователя и сохраняет его в файл, если путь задан. */
  register(username: string, password: string): Promise<UserRecord>;
}

function loadRegisteredUsers(filePath: string): StoredUser[] {
  if (!fs.existsSync(filePath)) return [];

  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Не удалось прочитать файл пользователей: ${filePath}`);
  }

  if (!Array.isArray(parsed)) {
    throw new Error(`Ожидался массив пользователей в файле: ${filePath}`);
  }

  return parsed.map((entry, index) => {
    const candidate = entry as Partial<StoredUser> | null;
    if (
      typeof candidate !== 'object' ||
      candidate === null ||
      typeof candidate.username !== 'string' ||
      !candidate.username.trim() ||
      typeof candidate.passwordHash !== 'string' ||
      !candidate.passwordHash
    ) {
      throw new Error(`Некорректная запись №${index + 1} в файле пользователей: ${filePath}`);
    }

    return {
      username: candidate.username.trim(),
      passwordHash: candidate.passwordHash,
      createdAt: typeof candidate.createdAt === 'string' ? candidate.createdAt : '',
    };
  });
}

function saveRegisteredUsers(filePath: string, users: StoredUser[]): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  // Пишем во временный файл и переименовываем, чтобы не оставить полузаписанный JSON.
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(users, null, 2)}\n`, 'utf8');
  fs.renameSync(tempPath, filePath);
}

/**
 * Пользователи приложения.
 *
 * Тестовые пользователи Max / Medium / Hard приходят из конфигурации и создаются
 * при каждом старте. Пользователи, зарегистрированные через интерфейс, хранятся
 * в JSON-файле (по умолчанию `server/data/users.json`) в виде bcrypt-хешей.
 * Открытые пароли не сохраняются ни в памяти, ни на диске.
 */
export function createUserDirectory(
  users: TestUserConfig[],
  options: UserDirectoryOptions = {},
): UserDirectory {
  const rounds = options.rounds ?? 10;
  const storagePath = options.storagePath;
  const byLogin = new Map<string, UserRecord>();
  const registered: StoredUser[] = [];
  const pending = new Set<string>();

  for (const user of users) {
    const username = user.username.trim();
    byLogin.set(username.toLowerCase(), {
      username,
      passwordHash: bcrypt.hashSync(user.password, rounds),
    });
  }

  if (storagePath) {
    for (const user of loadRegisteredUsers(storagePath)) {
      const key = user.username.toLowerCase();
      // Логины из конфигурации имеют приоритет и не дублируются в файл.
      if (byLogin.has(key)) continue;
      byLogin.set(key, { username: user.username, passwordHash: user.passwordHash });
      registered.push(user);
    }
  }

  return {
    find(username: string) {
      return byLogin.get(username.trim().toLowerCase());
    },

    async verify(username: string, password: string) {
      const record = byLogin.get(username.trim().toLowerCase());
      if (!record) {
        // Сравниваем с фиктивным хешем, чтобы время ответа не выдавало существование логина.
        await bcrypt.compare(password, '$2b$10$CwTycUXWue0Thq9StjUM0uJ8Lh9r0v8x0oQ0z0h7V0j1oQ8q9K9Qe');
        return undefined;
      }
      const ok = await bcrypt.compare(password, record.passwordHash);
      return ok ? record : undefined;
    },

    async register(username: string, password: string) {
      const displayName = username.trim();
      const key = displayName.toLowerCase();

      if (byLogin.has(key) || pending.has(key)) {
        throw new UsernameTakenError(displayName);
      }

      // Резервируем логин до асинхронного хеширования, чтобы два параллельных
      // запроса с одинаковым логином не оба прошли проверку.
      pending.add(key);
      try {
        const passwordHash = await bcrypt.hash(password, rounds);
        const record: StoredUser = {
          username: displayName,
          passwordHash,
          createdAt: new Date().toISOString(),
        };

        byLogin.set(key, { username: displayName, passwordHash });
        registered.push(record);

        if (storagePath) {
          try {
            saveRegisteredUsers(storagePath, registered);
          } catch (error) {
            byLogin.delete(key);
            registered.pop();
            throw error;
          }
        }

        return { username: displayName, passwordHash };
      } finally {
        pending.delete(key);
      }
    },
  };
}
