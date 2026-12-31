/**
 * Разбор ответа LLM: JSON (возможно, в markdown-обёртке или с текстом вокруг)
 * либо текст с разделителем между вариантами.
 */

import { isVariantWithinLimit, MAX_RAW_RESPONSE_CHARS } from './limits';

interface VariantItem {
  text?: unknown;
}

function fromParsed(parsed: unknown): string[] {
  if (!parsed || typeof parsed !== 'object') return [];
  const field = (parsed as { variants?: unknown }).variants;
  if (!Array.isArray(field)) return [];
  return field
    .map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object' && typeof (item as VariantItem).text === 'string') {
        return (item as { text: string }).text;
      }
      return '';
    })
    .map((text) => text.trim())
    .filter(isVariantWithinLimit);
}

/**
 * Пытается вытащить JSON-объект, даже если модель добавила текст до или после.
 * Перебирает позиции открывающей скобки — это дешевле полноценного JSON-парсера
 * с восстановлением и покрывает типичные ответы моделей.
 */
function extractJsonObject(raw: string): string[] {
  const start = raw.indexOf('{');
  if (start === -1) return [];

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < raw.length; i += 1) {
    const char = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        const candidate = raw.slice(start, i + 1);
        try {
          const variants = fromParsed(JSON.parse(candidate));
          if (variants.length >= 2) return variants;
        } catch {
          return [];
        }
        return [];
      }
    }
  }
  return [];
}

/**
 * Возвращает список вариантов. Пустой список означает, что ответ невалиден:
 * одного «варианта» недостаточно, приложение всегда ждёт два.
 */
export function parseVariants(raw: string): string[] {
  if (raw.length > MAX_RAW_RESPONSE_CHARS) return [];

  const withoutFence = raw
    .trim()
    .replace(/^```(?:json)?\s*/iu, '')
    .replace(/\s*```$/u, '')
    .trim();

  try {
    const direct = fromParsed(JSON.parse(withoutFence));
    if (direct.length >= 2) return direct;
  } catch {
    // Дальше пробуем более мягкие способы.
  }

  // JSON с текстом вокруг или внутри markdown-блока.
  const extracted = extractJsonObject(withoutFence);
  if (extracted.length >= 2) return extracted;

  // Текстовый формат с разделителем «--- ВАРИАНТ 2 ---».
  const parts = withoutFence
    .split(/---+\s*(?:вариант|variant)\s*\d*\s*---+/iu)
    .map((part) => part.trim())
    .filter(Boolean);

  return parts.length >= 2 ? parts : [];
}

/** Сколько вариантов удалось распознать — для диагностики без раскрытия текста. */
export function countParsedVariants(raw: string): number {
  return parseVariants(raw).length;
}
