import fs from 'node:fs';
import path from 'node:path';

/**
 * Читает JSON-файл. Если файла нет или он пуст — возвращает undefined.
 * Битый JSON — ошибка: лучше явно упасть, чем молча потерять данные.
 */
export function readJsonFile(filePath: string): unknown {
  if (!fs.existsSync(filePath)) return undefined;

  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) return undefined;

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new Error(`Не удалось прочитать JSON-файл: ${filePath}`);
  }
}

/**
 * Атомарно записывает JSON: сначала временный файл, затем переименование,
 * чтобы при сбое не оставить полузаписанный файл.
 */
export function writeJsonFile(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  fs.renameSync(tempPath, filePath);
}
