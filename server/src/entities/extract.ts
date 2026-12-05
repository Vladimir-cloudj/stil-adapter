import type { Entity } from '../domain/types';

/**
 * Извлечение сущностей из исходного текста: имена, числа, факты.
 *
 * Это эвристика без внешних NLP-библиотек — осознанный компромисс для MVP.
 * Числа/даты/время/деньги ищутся регулярками, имена — заглавными буквами
 * (словарём частых имён + эвристикой «не в начале предложения»),
 * факты — клаузами с событийными словами («встреча», «созвон», «дедлайн»…).
 * Ограничения описаны в ASSUMPTIONS.md.
 */

interface TextMatch {
  type: Entity['type'];
  value: string;
  start: number;
  end: number;
}

const WORD_START = '(?<![\\p{L}\\p{N}])';
const WORD_END = '(?![\\p{L}\\p{N}])';

const NUMBER_PATTERNS: RegExp[] = [
  // Время: 10:00
  new RegExp(`${WORD_START}(?:[01]?\\d|2[0-3]):[0-5]\\d${WORD_END}`, 'gu'),
  // Числовая дата: 15.05, 15/05/2024
  new RegExp(`${WORD_START}\\d{1,2}[./]\\d{1,2}(?:[./]\\d{2,4})?${WORD_END}`, 'gu'),
  // Деньги, проценты, количества: 500 ₽, 15%, 3 тыс.
  new RegExp(
    `${WORD_START}\\d+(?:[.,]\\d+)?\\s*(?:%|₽|руб(?:\\.|лей|ля)?|р\\.|тыс\\.?|млн|млрд|\\$|€|долл\\p{L}*|евро)${WORD_END}`,
    'giu',
  ),
  // Обычные числа: 15, 2,5
  new RegExp(`${WORD_START}\\d+(?:[.,]\\d+)?${WORD_END}`, 'gu'),
];

const NAME_PATTERN = new RegExp(`${WORD_START}[А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?${WORD_END}`, 'gu');

const EVENT_PATTERN = new RegExp(
  `${WORD_START}(?:встреч\\p{L}*|созвон\\p{L}*|звонок|звонк\\p{L}*|дедлайн\\p{L}*|отпуск\\p{L}*|` +
    `день\\s+рождения|совещан\\p{L}*|презентац\\p{L}*|собес\\p{L}*|экзамен\\p{L}*|` +
    `платеж\\p{L}*|платёж\\p{L}*|заказ\\p{L}*|доставк\\p{L}*|поездк\\p{L}*|командировк\\p{L}*|` +
    `врач\\p{L}*|тренировк\\p{L}*|урок\\p{L}*|семинар\\p{L}*|конференц\\p{L}*|митинг\\p{L}*|` +
    `оплат\\p{L}*|счет|счёт|бронь|бронирован\\p{L}*|свадьб\\p{L}*|свидан\\p{L}*)${WORD_END}`,
  'giu',
);

/** Частые русские имена: принимаем даже в начале предложения. */
const NAME_LEXICON = new Set([
  'анна', 'иван', 'мария', 'сергей', 'алексей', 'дмитрий', 'ольга', 'екатерина', 'наталья',
  'павел', 'михаил', 'андрей', 'никита', 'артём', 'артем', 'кирилл', 'роман', 'денис',
  'максим', 'евгений', 'владимир', 'татьяна', 'ирина', 'светлана', 'юлия', 'дарья', 'алиса',
  'софия', 'вера', 'любовь', 'александр', 'николай', 'пётр', 'петр', 'василий', 'анастасия',
  'ксения', 'полина', 'маргарита', 'виктория', 'галина', 'валентина', 'степан', 'григорий',
]);

/** Заглавные слова, которые не являются именами. */
const CAPITALIZED_STOPWORDS = new Set([
  'привет', 'здравствуйте', 'добрый', 'доброе', 'добрый', 'спасибо', 'пожалуйста', 'извините',
  'сегодня', 'завтра', 'вчера', 'послезавтра', 'коллеги', 'друзья', 'уважаемые', 'прошу',
  'напоминаю', 'отправляю', 'срочно', 'важно', 'встреча', 'созвон', 'понедельник', 'вторник',
  'среда', 'четверг', 'пятница', 'суббота', 'воскресенье', 'январь', 'февраль', 'март',
  'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
  'кстати', 'ладно', 'хорошо', 'спасибо', 'извини', 'слушай', 'смотри', 'напиши', 'скажи',
]);

function isSentenceStart(text: string, start: number): boolean {
  for (let i = start - 1; i >= 0; i -= 1) {
    const char = text[i];
    if (/\s/.test(char)) continue;
    return /[.!?…\n]/.test(char);
  }
  return true;
}

function collectNumberMatches(text: string): TextMatch[] {
  const found: TextMatch[] = [];
  for (const pattern of NUMBER_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      if (match.index === undefined) continue;
      found.push({
        type: 'number',
        value: match[0].trim(),
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }

  // Убираем вложенные совпадения (например, «10» и «00» внутри «10:00»).
  found.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const result: TextMatch[] = [];
  for (const candidate of found) {
    const overlaps = result.some((kept) => candidate.start < kept.end && candidate.end > kept.start);
    if (!overlaps) result.push(candidate);
  }
  return result;
}

function collectNameMatches(text: string): TextMatch[] {
  const result: TextMatch[] = [];
  NAME_PATTERN.lastIndex = 0;
  for (const match of text.matchAll(NAME_PATTERN)) {
    if (match.index === undefined) continue;
    const value = match[0];
    const lower = value.toLowerCase();
    const fromLexicon = NAME_LEXICON.has(lower);
    if (!fromLexicon) {
      if (isSentenceStart(text, match.index)) continue;
      if (CAPITALIZED_STOPWORDS.has(lower)) continue;
    }
    result.push({ type: 'name', value, start: match.index, end: match.index + value.length });
  }
  return result;
}

function clauseAround(text: string, start: number, end: number): string {
  let left = start;
  while (left > 0 && !/[.!?;\n]/.test(text[left - 1])) left -= 1;
  let right = end;
  while (right < text.length && !/[.!?;\n]/.test(text[right])) right += 1;
  let clause = text.slice(left, right).trim();
  if (clause.length > 100) {
    // Длинную клаузу обрезаем вокруг события, чтобы бейдж оставался читаемым.
    const relative = start - left;
    const from = Math.max(0, relative - 40);
    clause = clause.slice(from, from + 100).trim();
  }
  return clause;
}

function collectFactMatches(text: string): TextMatch[] {
  const result: TextMatch[] = [];
  EVENT_PATTERN.lastIndex = 0;
  for (const match of text.matchAll(EVENT_PATTERN)) {
    if (match.index === undefined) continue;
    const clause = clauseAround(text, match.index, match.index + match[0].length);
    if (!clause) continue;
    result.push({ type: 'fact', value: clause, start: match.index, end: match.index + match[0].length });
  }
  return result;
}

/** Нормализация для сравнения: регистр, ё→е, пунктуация → пробел. */
export function normalizeForCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function dedupe(entities: Entity[]): Entity[] {
  const seen = new Set<string>();
  const result: Entity[] = [];
  for (const entity of entities) {
    const key = `${entity.type}:${normalizeForCompare(entity.value)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(entity);
  }
  return result;
}

export function extractEntities(text: string): Entity[] {
  const entities: Entity[] = [
    ...collectNumberMatches(text),
    ...collectNameMatches(text),
    ...collectFactMatches(text),
  ].map(({ type, value }) => ({ type, value }));

  return dedupe(entities);
}
