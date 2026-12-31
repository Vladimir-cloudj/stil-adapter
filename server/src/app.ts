import express, { type ErrorRequestHandler, type Express } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import rateLimit from 'express-rate-limit';

import type { UserDirectory } from './auth/users';
import type { AppConfig } from './config';
import type { LimitStore } from './limit/limitStore';
import type { LlmClient } from './llm/provider';
import type { Logger } from './logger';
import { createAuthRouter } from './routes/auth';
import { createTransformRouter } from './routes/transform';
import type { UsageStore } from './usage/usageStore';

export interface AppDeps {
  config: AppConfig;
  users: UserDirectory;
  limitStore: LimitStore;
  usageStore: UsageStore;
  llm: LlmClient;
  logger: Logger;
  /** Каталог собранного клиента (в проде сервер отдаёт статику сам). */
  staticDir?: string;
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Request-ID для каждого запроса
  app.use((req, res, next) => {
    const requestId = randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    next();
  });

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    // Шрифты грузятся с Google Fonts; inline-стили нужны слайдеру и Vite dev.
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data:",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join('; '),
    );
    if (deps.config.isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // Общий rate limit для всех API-запросов
  if (!deps.config.disableRateLimit) {
    const apiLimiter = rateLimit({
      windowMs: 15 * 60 * 1000, // 15 минут
      max: 100,
      message: { error: 'too_many_requests', message: 'Слишком много запросов' },
      standardHeaders: true,
      legacyHeaders: false,
    });
    app.use('/api', apiLimiter);
  }

  // Небольшой лимит тела: тексты короткие (до 60 слов).
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      provider: deps.llm.name,
      mock: deps.llm.name === 'mock',
      limits: { dailyLimit: deps.config.dailyLimit, maxWords: deps.config.maxWords },
      registration: {
        enabled: deps.config.registrationEnabled,
        requiresInvite: Boolean(deps.config.registrationInviteCode),
      },
    });
  });

  app.use('/api/auth', createAuthRouter(deps));
  app.use('/api', createTransformRouter(deps));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'not_found', message: 'Метод не найден' });
  });

  if (deps.staticDir && fs.existsSync(deps.staticDir)) {
    app.use(express.static(deps.staticDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET') {
        next();
        return;
      }
      res.sendFile(path.join(deps.staticDir as string, 'index.html'));
    });
  }

  const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
    // Не логируем тело запроса: там может быть текст пользователя.
    deps.logger.error('unhandled_error', {
      requestId: req.requestId,
      reason: error instanceof Error ? error.name : 'unknown',
      status: (error as { status?: number }).status ?? 500,
    });

    if (res.headersSent) return;
    const status = (error as { status?: number }).status;
    // express.json() помечает битый JSON как SyntaxError со статусом 400,
    // а превышение лимита тела — как ошибку type: 'entity.too.large' (413).
    if (status === 413 || (error as { type?: string }).type === 'entity.too.large') {
      res.status(413).json({ error: 'payload_too_large', message: 'Слишком длинный запрос' });
      return;
    }
    if (status === 400) {
      res.status(400).json({ error: 'invalid_json', message: 'Некорректный запрос' });
      return;
    }
    res.status(500).json({ error: 'internal', message: 'Внутренняя ошибка сервера' });
  };
  app.use(errorHandler);

  return app;
}
