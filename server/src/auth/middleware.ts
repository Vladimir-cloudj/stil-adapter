import type { NextFunction, Request, Response } from 'express';

import { verifyToken } from './jwt';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: string;
      requestId?: string;
    }
  }
}

/** Проверка Bearer-токена. Текст запроса здесь не читается и не логируется. */
export function createAuthMiddleware(secret: string) {
  return function requireAuth(req: Request, res: Response, next: NextFunction): void {
    const header = req.header('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) {
      res.status(401).json({ error: 'unauthorized', message: 'Требуется авторизация' });
      return;
    }

    // Гостевой токен — обычный подписанный JWT с именем guest:<uuid>.
    const payload = verifyToken(token, secret);
    if (!payload) {
      res.status(401).json({ error: 'unauthorized', message: 'Сессия истекла, войдите снова' });
      return;
    }
    req.user = payload.sub;
    next();
  };
}
