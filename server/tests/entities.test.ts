import { describe, expect, it } from 'vitest';

import { extractEntities, normalizeForCompare } from '../src/entities/extract';
import { isEntityPreserved } from '../src/entities/preservation';

describe('extractEntities', () => {
  it('находит время, числа, деньги и проценты', () => {
    const entities = extractEntities('Встреча в 15:00, бюджет 500 ₽, скидка 10%.');
    const numbers = entities.filter((entity) => entity.type === 'number').map((entity) => entity.value);

    expect(numbers).toContain('15:00');
    expect(numbers).toContain('500 ₽');
    expect(numbers).toContain('10%');
  });

  it('не дублирует вложенные числа (15 и 00 внутри 15:00)', () => {
    const numbers = extractEntities('Созвон в 15:00')
      .filter((entity) => entity.type === 'number')
      .map((entity) => entity.value);

    expect(numbers).toEqual(['15:00']);
  });

  it('находит имена из словаря и по заглавной букве', () => {
    const names = extractEntities('Анна и Сергей придут, а потом позвоню Марии')
      .filter((entity) => entity.type === 'name')
      .map((entity) => entity.value.toLowerCase());

    expect(names).toContain('анна');
    expect(names).toContain('сергей');
    expect(names).toContain('марии');
  });

  it('не считает именем заглавное слово в начале предложения', () => {
    const names = extractEntities('Привет, как дела? Хорошо, что написал.')
      .filter((entity) => entity.type === 'name')
      .map((entity) => entity.value);

    expect(names).toHaveLength(0);
  });

  it('выделяет факты по событийным словам', () => {
    const facts = extractEntities('Напоминаю: встреча в 15:00, не опаздывай.')
      .filter((entity) => entity.type === 'fact')
      .map((entity) => entity.value);

    expect(facts.length).toBeGreaterThan(0);
    expect(facts[0]).toContain('встреча');
    expect(facts[0]).toContain('15:00');
  });

  it('не находит сущностей в нейтральном тексте без чисел и событий', () => {
    expect(extractEntities('Мне нравится этот фильм')).toEqual([]);
  });
});

describe('isEntityPreserved', () => {
  it('имя сохраняется при вхождении', () => {
    const entity = { type: 'name' as const, value: 'Анна' };
    expect(isEntityPreserved(entity, 'Привет, Анна!')).toBe(true);
    expect(isEntityPreserved(entity, 'Привет, Мария!')).toBe(false);
  });

  it('число сохраняется, если все цифровые группы на месте', () => {
    const entity = { type: 'number' as const, value: '15:00' };
    expect(isEntityPreserved(entity, 'Созвон в 15:00')).toBe(true);
    expect(isEntityPreserved(entity, 'Созвон в 16:00')).toBe(false);
  });

  it('факт требует сохранения значимых слов и цифр', () => {
    const entity = { type: 'fact' as const, value: 'встреча в 15:00' };
    expect(isEntityPreserved(entity, 'Встреча в 15:00, не опаздывай')).toBe(true);
    expect(isEntityPreserved(entity, 'Созвон завтра')).toBe(false);
  });

  it('стилистическая замена синонимом не считается потерей факта', () => {
    const entity = {
      type: 'fact' as const,
      value: 'Встреча с Анной переносится на 15:00, бюджет 500 ₽',
    };
    // «бюджет» заменён на «сумма» — смысл сохранён, все цифры на месте.
    const variant = 'Добрый день! Перенос встречи с Анной на 15:00, сумма — 500 рублей.';
    expect(isEntityPreserved(entity, variant)).toBe(true);
  });

  it('потеря цифры в факте — всегда потеря', () => {
    const entity = { type: 'fact' as const, value: 'встреча с Анной в 15:00' };
    expect(isEntityPreserved(entity, 'Встреча с Анной завтра')).toBe(false);
  });

  it('выброшенная половина факта считается потерей', () => {
    const entity = {
      type: 'fact' as const,
      value: 'встреча с Анной в 15:00, бюджет 500 ₽',
    };
    // Осталось только «встреча» из трёх значимых слов — факт искажён.
    expect(isEntityPreserved(entity, 'Встреча в 15:00')).toBe(false);
  });

  it('нормализация игнорирует регистр, ё и пунктуацию', () => {
    expect(normalizeForCompare('Пётр, привет!')).toBe('петр привет');
  });
});
