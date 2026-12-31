import jwt from 'jsonwebtoken';

export interface TokenPayload {
  sub: string;
}

/** JWT выбран вместо серверных сессий: не нужен store сессий, токен живёт 1 час (JWT_EXPIRES_IN). */
export function signToken(username: string, secret: string, expiresIn: string): string {
  return jwt.sign({ sub: username } satisfies TokenPayload, secret, {
    expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function verifyToken(token: string, secret: string): TokenPayload | null {
  try {
    const payload = jwt.verify(token, secret);
    if (typeof payload === 'object' && payload !== null && typeof payload.sub === 'string') {
      return { sub: payload.sub };
    }
    return null;
  } catch {
    return null;
  }
}
