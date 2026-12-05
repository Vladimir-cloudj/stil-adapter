import type { Entity } from '../domain/types';

import { normalizeForCompare } from './extract';

/**
 * Порог сохранности факта: доля значимых слов, которая должна остаться в варианте.
 * 0.6 — компромисс: стилистическая замена синонимом («бюджет» → «сумма») не считается
 * потерей, а реальное выбрасывание половины факта — считается.
 * Все цифры при этом обязательны независимо от порога.
 */
export const FACT_WORD_THRESHOLD = 0.6;

function tokensOf(text: string): string[] {
  const normalized = normalizeForCompare(text);
  return normalized ? normalized.split(' ') : [];
}

/** Совпадение токена с учётом простого стемминга (первые 5 символов). */
function tokenPresent(token: string, variantTokens: string[]): boolean {
  if (/^\d+$/.test(token)) return variantTokens.includes(token);
  const stem = token.slice(0, Math.min(5, token.length));
  return variantTokens.some((candidate) => candidate.startsWith(stem));
}

/**
 * Проверяет, сохранена ли сущность в варианте результата.
 *
 * - числа: должны присутствовать все цифровые группы;
 * - имена: должны встречаться (нормализованно);
 * - факты: все цифры + не меньше FACT_WORD_THRESHOLD значимых слов.
 */
export function isEntityPreserved(entity: Entity, variantText: string): boolean {
  const variantTokens = tokensOf(variantText);
  const variantNormalized = variantTokens.join(' ');

  if (entity.type === 'number') {
    const groups = entity.value.match(/\d+/g) ?? [];
    if (groups.length === 0) return true;
    return groups.every((group) => variantTokens.includes(group));
  }

  if (entity.type === 'name') {
    return variantNormalized.includes(normalizeForCompare(entity.value));
  }

  const significant = tokensOf(entity.value).filter(
    (token) => token.length >= 4 || /^\d+$/.test(token),
  );
  if (significant.length === 0) return true;

  // Цифры в факте критичны: даты, время и суммы нельзя терять.
  const digits = significant.filter((token) => /^\d+$/.test(token));
  const digitsKept = digits.every((token) => variantTokens.includes(token));
  if (!digitsKept) return false;

  const words = significant.filter((token) => !/^\d+$/.test(token));
  if (words.length === 0) return true;

  const kept = words.filter((token) => tokenPresent(token, variantTokens)).length;
  return kept / words.length >= FACT_WORD_THRESHOLD;
}

/** Возвращает исходные сущности с флагом сохранения для конкретного варианта. */
export function checkPreservation(entities: Entity[], variantText: string) {
  return entities.map((entity) => ({
    ...entity,
    preserved: isEntityPreserved(entity, variantText),
  }));
}
