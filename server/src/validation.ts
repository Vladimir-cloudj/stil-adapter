/**
 * Подсчёт слов для валидации 1–60.
 * Пустая строка и строка из пробелов дают 0.
 */
export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/u).filter(Boolean).length;
}
