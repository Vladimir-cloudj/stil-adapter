import { Router } from 'express';
import { z } from 'zod';

import { isGuestUsername } from '../auth/guest';
import { createAuthMiddleware } from '../auth/middleware';
import type { AppConfig } from '../config';
import type { GenerationInput } from '../domain/types';
import { extractEntities } from '../entities/extract';
import { checkPreservation } from '../entities/preservation';
import { LimitStore } from '../limit/limitStore';
import { LlmProviderError, LlmTimeoutError } from '../llm/errors';
import { createLlmClient } from '../llm';
import { isVariantWithinLimit } from '../llm/limits';
import type { LlmClient } from '../llm/provider';
import type { Logger } from '../logger';
import type { UsageStore } from '../usage/usageStore';
import { countWords } from '../validation';

export interface TransformRouterDeps {
  config: AppConfig;
  limitStore: LimitStore;
  usageStore: UsageStore;
  llm: LlmClient;
  logger: Logger;
}

const transformSchema = z.object({
  text: z.string().max(5000),
  preset: z.enum(['friends', 'boss', 'social', 'diary']),
  tone: z.enum(['friendly', 'neutral', 'strict']),
  lengthMode: z.enum(['shorter', 'same', 'longer']),
  formality: z.number().int().min(0).max(100),
  factsMode: z.enum(['preserve', 'reformat']),
});

export function createTransformRouter({ config, limitStore, usageStore, llm, logger }: TransformRouterDeps): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config.jwtSecret);
  // Гость всегда обслуживается mock-провайдером; клиент создаём один раз.
  const mockLlm = createLlmClient({ ...config, llm: { ...config.llm, provider: 'mock' } });

  router.get('/limit', requireAuth, (req, res) => {
    const username = req.user as string;
    res.json({
      limit: isGuestUsername(username)
        ? limitStore.status(username, config.guestDailyLimit)
        : limitStore.status(username),
    });
  });

  router.post('/transform', requireAuth, async (req, res) => {
    const username = req.user as string;
    const startedAt = Date.now();
    const isGuest = isGuestUsername(username);
    // undefined означает общий dailyLimit, заданный при создании LimitStore.
    const dailyLimit = isGuest ? config.guestDailyLimit : undefined;

    const parsed = transformSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'validation', message: 'Проверьте параметры запроса' });
      return;
    }

    const { text, preset, tone, lengthMode, formality, factsMode } = parsed.data;
    const words = countWords(text);

    if (words === 0) {
      res.status(400).json({ error: 'empty_input', message: 'Введите хотя бы одно слово' });
      return;
    }
    if (words > config.maxWords) {
      res.status(400).json({
        error: 'too_long',
        message: `Сократите текст до ${config.maxWords} слов`,
        maxWords: config.maxWords,
      });
      return;
    }

    // Списываем попытку до вызова LLM; при ошибке провайдера вернём её в catch.
    const consumed = limitStore.consume(username, dailyLimit);
    if (!consumed.allowed) {
      res.status(429).json({
        error: 'limit_exceeded',
        message: isGuest
          ? 'Гостевой лимит на сегодня исчерпан'
          : 'Лимит преобразований на сегодня исчерпан',
        limit: consumed.status,
      });
      return;
    }

    const entities = extractEntities(text);
    const input: GenerationInput = {
      text,
      preset,
      tone,
      lengthMode,
      formality,
      factsMode,
      entities,
    };

    try {
      const result = isGuest ? await mockLlm.generate(input) : await llm.generate(input);
      const rawVariants = result.variants;
      if (rawVariants.length < 2) {
        throw new LlmProviderError('not_enough_variants');
      }
      if (!rawVariants.slice(0, 2).every(isVariantWithinLimit)) {
        throw new LlmProviderError('response_too_long');
      }

      const variants = rawVariants.slice(0, 2).map((variantText, index) => ({
        id: index + 1,
        text: variantText,
        entities: checkPreservation(entities, variantText),
      }));

      const missing = variants.reduce(
        (total, variant) => total + variant.entities.filter((entity) => !entity.preserved).length,
        0,
      );

      const limit = limitStore.status(username, dailyLimit);
      usageStore.record({
        username,
        at: new Date(startedAt),
        usage: result.usage,
        provider: isGuest ? mockLlm.name : llm.name,
        preset,
        durationMs: Date.now() - startedAt,
      });

      // Логируем только метаданные — без текста пользователя.
      logger.info('transform_success', {
        words,
        preset,
        tone,
        lengthMode,
        formality,
        factsMode,
        durationMs: Date.now() - startedAt,
        variants: variants.length,
        entities: entities.length,
        missingEntities: missing,
        usageTokens: result.usage.totalTokens,
        usageEstimated: result.usage.estimated,
      });

      res.json({ variants, limit });
    } catch (error) {
      // Техническая ошибка не должна списывать попытку (ТЗ п. 12.2).
      limitStore.refund(username);
      const limit = limitStore.status(username, dailyLimit);

      if (error instanceof LlmTimeoutError) {
        logger.warn('transform_timeout', { durationMs: Date.now() - startedAt, preset });
        res.status(504).json({
          error: 'timeout',
          message: 'Превышено время ожидания ответа',
          limit,
        });
        return;
      }

      logger.error('transform_provider_error', {
        durationMs: Date.now() - startedAt,
        preset,
        reason: error instanceof LlmProviderError ? error.reason : 'unknown',
      });
      res.status(502).json({
        error: 'provider_error',
        message: 'Сервис генерации временно недоступен',
        limit,
      });
    }
  });

  return router;
}
