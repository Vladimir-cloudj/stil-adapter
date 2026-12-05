import type { GenerationInput, Preset } from '../domain/types';

import type { LlmClient, LlmGenerationResult } from './provider';
import { estimateUsage } from './usage';

/**
 * Mock-провайдер для локального запуска и демонстрации без ключа LLM.
 * Сеть не используется, но проходит весь остальной путь: лимит, сущности, варианты.
 * Текст исходника сохраняется дословно, поэтому бейджи всегда «сохранены».
 *
 * Важно: два варианта всегда различаются — это проверяется тестом-матрицей
 * по всем пресетам, тонам и режимам длины.
 */
export class MockLlmClient implements LlmClient {
  readonly name = 'mock';

  constructor(private readonly delayMs: number) {}

  async generate(input: GenerationInput): Promise<LlmGenerationResult> {
    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }
    const variants = mockVariants(input);
    return {
      variants,
      // Mock не обращается к модели, поэтому токены — только оценка.
      usage: estimateUsage(input.text, variants.join('\n')),
    };
  }
}

function trimSentence(text: string): string {
  return text.trim().replace(/[.!?…]+$/u, '');
}

function withPeriod(text: string): string {
  return /[.!?…]$/u.test(text) ? text : `${text}.`;
}

/** Текст уже начинается с приветствия — не добавляем второе. */
function startsWithGreeting(text: string): boolean {
  // \b в JS не работает для кириллицы, поэтому границу проверяем явно.
  return /^(?:привет|здравствуй\p{L}*|добрый\s+день|доброе\s+утро|добрый\s+вечер|хай)(?![\p{L}\p{N}])/iu.test(
    text.trim(),
  );
}

function join(prefix: string, core: string): string {
  return prefix ? `${prefix} ${core}` : core;
}

interface VariantParts {
  first: string;
  second: string;
}

function buildParts(input: GenerationInput): VariantParts {
  const core = trimSentence(input.text);
  const hasGreeting = startsWithGreeting(core);
  const informal = input.formality <= 40;
  const strict = input.tone === 'strict';
  const friendly = input.tone === 'friendly';
  const shorter = input.lengthMode === 'shorter';
  const longer = input.lengthMode === 'longer';

  const preset: Preset = input.preset;

  if (preset === 'friends') {
    if (shorter) {
      return { first: withPeriod(core), second: `${withPeriod(core)} Как ты?` };
    }
    const greeting = hasGreeting ? '' : informal ? 'Привет!' : 'Здравствуй!';
    const tail = strict ? 'Дай знать, когда сможешь.' : friendly ? 'Как тебе такой вариант?' : 'Дай знать.';
    const extra = longer ? ' Если что — я на связи.' : '';
    return {
      first: `${join(greeting, withPeriod(core))}${extra}`,
      second: `${withPeriod(core)} ${tail}${longer ? ' Расскажи, что думаешь.' : ''}`,
    };
  }

  if (preset === 'boss') {
    if (shorter) {
      return { first: withPeriod(core), second: `${withPeriod(core)} Прошу подтвердить.` };
    }
    const greeting = hasGreeting ? '' : 'Добрый день!';
    const firstTail = strict ? 'Прошу учесть это в планах.' : 'Заранее спасибо.';
    const secondTail = strict ? 'Прошу подтвердить.' : 'Буду признателен за ответ.';
    const extra = longer ? ' Если нужны уточнения, готов обсудить.' : '';
    return {
      first: `${join(greeting, withPeriod(core))} ${firstTail}${extra}`,
      second: `Коллеги, добрый день. ${withPeriod(core)} ${secondTail}`,
    };
  }

  if (preset === 'social') {
    if (shorter) {
      return {
        first: `${withPeriod(core)}${strict ? '' : ' 🔥'}`,
        second: strict ? `${withPeriod(core)} Важно.` : `${withPeriod(core)} Вот так!`,
      };
    }
    const emoji = strict ? '' : ' ✨';
    const extra = longer ? ' Подробнее расскажу в комментариях.' : '';
    return {
      first: `${withPeriod(core)}${emoji}${extra}`,
      second: `${withPeriod(core)}.\n\n${strict ? 'Как у вас?' : 'А как у вас? 👀'}`,
    };
  }

  // diary
  if (shorter) {
    return { first: withPeriod(core), second: `${withPeriod(core)} Запомню.` };
  }
  const extra = longer ? ' Надо это обдумать.' : '';
  return {
    first: `Сегодня: ${withPeriod(core)}${extra}`,
    second: `${withPeriod(core)} ${strict ? 'Запомню.' : 'Надо это запомнить.'}`,
  };
}

function tidy(text: string): string {
  return text
    .replace(/[ \t]+/gu, ' ')
    .replace(/\s+([.,!?;:])/gu, '$1')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

/** Экспорт для тестов: две различающиеся формулировки. */
export function mockVariants(input: GenerationInput): [string, string] {
  const parts = buildParts(input);
  return [tidy(parts.first), tidy(parts.second)];
}
