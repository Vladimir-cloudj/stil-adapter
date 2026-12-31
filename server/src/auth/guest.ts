import { randomUUID } from 'node:crypto';

import { signToken } from './jwt';

/** Префикс имени гостевого пользователя. Не пересекается с логинами регистрации (там нет ':'). */
export const GUEST_PREFIX = 'guest:';

/** Гостевой токен живёт сутки: за это время действует суточный лимит. */
export const GUEST_TOKEN_TTL = '24h';

export function isGuestUsername(username: string): boolean {
  return username.startsWith(GUEST_PREFIX);
}

/**
 * Создаёт уникальную гостевую личность и подписанный токен.
 * У каждого гостя свой id, поэтому лимиты гостей не смешиваются.
 */
export function createGuestToken(secret: string): { token: string; username: string } {
  const username = `${GUEST_PREFIX}${randomUUID()}`;
  return { token: signToken(username, secret, GUEST_TOKEN_TTL), username };
}
