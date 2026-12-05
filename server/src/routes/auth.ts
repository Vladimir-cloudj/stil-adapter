import { Router } from 'express';
import { z } from 'zod';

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
});

export function createAuthRouter({ config, users, limitStore }: AuthRouterDeps): Router {
  const router = Router();

  router.post('/register', async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'validation',
        message: parsed.error.issues[0]?.message ?? 'Проверьте логин и пароль',
      });
      return;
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

  router.post('/login', async (req, res) => {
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
    res.json({
      user: { username },
      limit: limitStore.status(username),
    });
  });

  return router;
}
