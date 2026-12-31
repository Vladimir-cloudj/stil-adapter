import { describe, expect, it } from 'vitest';
import { countWords, cx, formatReset } from '../utils';

describe('countWords', () => {
  it('возвращает 0 для пустой строки', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('   ')).toBe(0);
  });

  it('считает слова правильно', () => {
    expect(countWords('привет')).toBe(1);
    expect(countWords('привет мир')).toBe(2);
    expect(countWords('  привет   мир  ')).toBe(2);
  });

  it('обрабатывает знаки препинания', () => {
    expect(countWords('привет, мир!')).toBe(2);
    expect(countWords('раз-два-три')).toBe(1);
  });
});

describe('cx', () => {
  it('объединяет классы через пробел', () => {
    expect(cx('a', 'b')).toBe('a b');
    expect(cx('a', false, 'b')).toBe('a b');
    expect(cx('a', null, 'b')).toBe('a b');
  });

  it('игнорирует falsy значения', () => {
    expect(cx('a', false, null, undefined, 'b')).toBe('a b');
  });
});

describe('formatReset', () => {
  it('возвращает "завтра в 00:00" для невалидной даты', () => {
    expect(formatReset('invalid')).toBe('завтра в 00:00');
  });

  it('форматирует дату на завтра', () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(15, 30, 0, 0);

    const result = formatReset(tomorrow.toISOString());
    expect(result).toContain('завтра в');
    expect(result).toContain('15:30');
  });
});