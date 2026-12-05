import { describe, expect, it } from 'vitest';

import { countWords } from '../src/validation';

describe('countWords', () => {
  it('пустая строка и пробелы дают 0 слов', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('   ')).toBe(0);
    expect(countWords('\n\t  \n')).toBe(0);
  });

  it('считает слова и не ломается на лишних пробелах', () => {
    expect(countWords('привет')).toBe(1);
    expect(countWords('  привет   мир  ')).toBe(2);
    expect(countWords('Встреча\nв 10:00,\nне опаздывай')).toBe(5);
  });

  it('корректно считает ровно 60 и 61 слово', () => {
    const sixty = Array.from({ length: 60 }, () => 'слово').join(' ');
    expect(countWords(sixty)).toBe(60);
    expect(countWords(`${sixty} ещё`)).toBe(61);
  });
});
