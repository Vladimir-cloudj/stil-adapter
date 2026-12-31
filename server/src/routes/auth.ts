import { createHash, timingSafeEqual } from 'node:crypto';

import { Router, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';

import { createGuestToken, isGuestUsername } from '../auth/guest';
import { createAuthMiddleware } from '../auth/middleware';
import { signToken } from '../auth/jwt';
import { UsernameTakenError, type UserDirectory } from '../auth/users';
import type { AppConfig } from '../config';
import type { LimitStore } from '../limit/limitStore';

export interface AuthRouterDeps {
  config: AppConfig;
  users: UserDirectory;
  limitStore: LimitStore;
}

const loginSchema = z.object({
  username: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(128),
});

const registerSchema = z.object({
  username: z
    .string({ required_error: 'Введите логин', invalid_type_error: 'Введите логин' })
    .trim()
    .min(3, 'Логин должен быть не короче 3 символов')
    .max(32, 'Логин должен быть не длиннее 32 символов')
    .regex(
      /^(?=.*[\p{L}\p{N}])[\p{L}\p{N}_.-]+$/u,
      'Логин может содержать буквы, цифры, точку, дефис и подчёркивание',
    ),
  password: z
    .string({ required_error: 'Введите пароль', invalid_type_error: 'Введите пароль' })
    .min(6, 'Пароль должен быть не короче 6 символов')
    .max(128, 'Пароль слишком длинный'),
  inviteCode: z.string().max(128).optional(),
});

/** Сравнение инвайт-кода за постоянное время (хэши уравнивают длину). */
function inviteMatches(provided: string, expected: string): boolean {
  const providedHash = createHash('sha256').update(provided).digest();
  const expectedHash = createHash('sha256').update(expected).digest();
  return timingSafeEqual(providedHash, expectedHash);
}

export function createAuthRouter({ config, users, limitStore }: AuthRouterDeps): Router {
  const router = Router();

  // Rate limiters для защиты от перебора (отключаются в тестах)
  const bypassLimiter = (_req: Request, _res: Response, next: NextFunction) => next();

  const loginLimiter = config.disableRateLimit
    ? bypassLimiter
    : rateLimit({
        windowMs: 15 * 60 * 1000, // 15 минут
        max: 10,
        message: { error: 'too_many_requests', message: 'Слишком много попыток входа. Попробуйте позже.' },
        skipSuccessfulRequests: true, // успешные логины не считаются
        standardHeaders: true,
        legacyHeaders: false,
      });

  const registerLimiter = config.disableRateLimit
    ? bypassLimiter
    : rateLimit({
        windowMs: 60 * 60 * 1000, // 1 час
        max: 5,
        message: { error: 'too_many_requests', message: 'Слишком много попыток регистрации. Попробуйте позже.' },
        standardHeaders: true,
        legacyHeaders: false,
      });

  // Гостевые сессии: ограничиваем выдачу токенов с одного IP.
  const guestLimiter = config.disableRateLimit
    ? bypassLimiter
    : rateLimit({
        windowMs: 60 * 60 * 1000, // 1 час
        max: 10,
        message: { error: 'too_many_requests', message: 'Слишком много гостевых сессий. Попробуйте позже.' },
        standardHeaders: true,
        legacyHeaders: false,
      });

  router.post('/guest', guestLimiter, (_req, res) => {
    const { token, username } = createGuestToken(config.jwtSecret);
    res.json({
      token,
      user: { username: 'Гость' },
      limit: limitStore.status(username, config.guestDailyLimit),
    });
  });

  router.post('/register', registerLimiter, async (req, res) => {
    if (!config.registrationEnabled) {
      res.status(403).json({
        error: 'registration_disabled',
        message: 'Самостоятельная регистрация закрыта',
      });
      return;
    }

    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'validation',
        message: parsed.error.issues[0]?.message ?? 'Проверьте логин и пароль',
      });
      return;
    }

    if (config.registrationInviteCode) {
      const provided = parsed.data.inviteCode?.trim() ?? '';
      if (!provided) {
        res.status(403).json({ error: 'invite_required', message: 'Требуется инвайт-код' });
        return;
      }
      if (!inviteMatches(provided, config.registrationInviteCode)) {
        res.status(403).json({ error: 'invalid_invite', message: 'Неверный инвайт-код' });
        return;
      }
    }

    try {
      const user = await users.register(parsed.data.username, parsed.data.password);
      res.status(201).json({ user: { username: user.username } });
    } catch (error) {
      if (error instanceof UsernameTakenError) {
        res.status(409).json({ error: 'username_taken', message: 'Этот логин уже занят' });
        return;
      }
      throw error;
    }
  });

  router.post('/login', loginLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'validation', message: 'Введите логин и пароль' });
      return;
    }

    const user = await users.verify(parsed.data.username, parsed.data.password);
    if (!user) {
      res.status(401).json({ error: 'invalid_credentials', message: 'Неверный логин или пароль' });
      return;
    }

    const token = signToken(user.username, config.jwtSecret, config.jwtExpiresIn);
    res.json({
      token,
      user: { username: user.username },
      limit: limitStore.status(user.username),
    });
  });

  const requireAuth = createAuthMiddleware(config.jwtSecret);

  router.get('/me', requireAuth, (req, res) => {
    const username = req.user as string;
    const guest = isGuestUsername(username);
    res.json({
      user: { username: guest ? 'Гость' : username },
      limit: guest
        ? limitStore.status(username, config.guestDailyLimit)
        : limitStore.status(username),
    });
  });

  return router;
}
