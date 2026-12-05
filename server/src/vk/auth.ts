import { createHash, timingSafeEqual } from 'node:crypto';

import type { VkConfig } from '../config';

export type AuthFailureReason = 'not_admin' | 'no_password' | 'blocked' | 'invalid';

export interface AuthResult {
  ok: boolean;
  reason?: AuthFailureReason;
  /** Сколько ждать до следующей попытки, если пользователь заблокирован. */
  retryAfterMs?: number;
}

interface AttemptState {
  count: number;
  windowStartedAt: number;
  blockedUntil: number;
}

export interface VkAuthOptions {
  adminUserIds: number[];
  adminPassword: string;
  authTtlMinutes: number;
  now?: () => number;
}

export const MAX_AUTH_ATTEMPTS = 5;
export const AUTH_ATTEMPT_WINDOW_MS = 10 * 60_000;
export const AUTH_BLOCK_MS = 10 * 60_000;

function secureEqual(left: string, right: string): boolean {
  const leftHash = createHash('sha256').update(left, 'utf8').digest();
  const rightHash = createHash('sha256').update(right, 'utf8').digest();
  return timingSafeEqual(leftHash, rightHash);
}

/**
 * Авторизация в VK-боте: allowlist администраторов + общий пароль.
 * Пароль хранится только в памяти конфигурации (из server/.env),
 * сравнивается timing-safe способом и никогда не логируется.
 */
export class VkAuth {
  private readonly admins: Set<number>;
  private readonly password: string;
  private readonly ttlMs: number;
  private readonly now: () => number;

  private readonly sessions = new Map<number, number>();
  private readonly attempts = new Map<number, AttemptState>();

  constructor(options: VkAuthOptions) {
    this.admins = new Set(options.adminUserIds);
    this.password = options.adminPassword;
    this.ttlMs = Math.max(1, options.authTtlMinutes) * 60_000;
    this.now = options.now ?? Date.now;
  }

  get hasAdmins(): boolean {
    return this.admins.size > 0;
  }

  get hasPassword(): boolean {
    return this.password.length > 0;
  }

  isAdmin(userId: number): boolean {
    return this.admins.has(userId);
  }

  isAuthorized(userId: number, at: number = this.now()): boolean {
    const expiresAt = this.sessions.get(userId);
    if (!expiresAt) return false;
    if (expiresAt <= at) {
      this.sessions.delete(userId);
      return false;
    }
    return true;
  }

  authenticate(userId: number, password: string, at: number = this.now()): AuthResult {
    if (!this.isAdmin(userId)) {
      return { ok: false, reason: 'not_admin' };
    }
    if (!this.password) {
      return { ok: false, reason: 'no_password' };
    }

    const state = this.attempts.get(userId);
    if (state && state.blockedUntil > at) {
      return { ok: false, reason: 'blocked', retryAfterMs: state.blockedUntil - at };
    }

    if (secureEqual(password, this.password)) {
      this.attempts.delete(userId);
      this.sessions.set(userId, at + this.ttlMs);
      return { ok: true };
    }

    const current =
      !state || at - state.windowStartedAt > AUTH_ATTEMPT_WINDOW_MS
        ? { count: 0, windowStartedAt: at, blockedUntil: 0 }
        : state;
    current.count += 1;

    if (current.count >= MAX_AUTH_ATTEMPTS) {
      current.blockedUntil = at + AUTH_BLOCK_MS;
    }

    this.attempts.set(userId, current);
    return current.blockedUntil > at
      ? { ok: false, reason: 'blocked', retryAfterMs: current.blockedUntil - at }
      : { ok: false, reason: 'invalid' };
  }

  logout(userId: number): void {
    this.sessions.delete(userId);
  }

  get ttlMinutes(): number {
    return Math.round(this.ttlMs / 60_000);
  }
}

export function createVkAuth(config: VkConfig, now?: () => number): VkAuth {
  return new VkAuth({
    adminUserIds: config.adminUserIds,
    adminPassword: config.adminPassword,
    authTtlMinutes: config.authTtlMinutes,
    now,
  });
}
