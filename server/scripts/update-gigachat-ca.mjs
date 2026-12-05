/**
 * Скачивает публичный корневой сертификат НУЦ Минцифры для TLS-соединения с GigaChat.
 * Запуск: npm run gigachat:ca
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '../certs');
const outFile = path.join(outDir, 'russian_trusted_root_ca.crt');
const url =
  process.env.GIGACHAT_CA_URL?.trim() ||
  'https://gu-st.ru/content/lending/russian_trusted_root_ca_pem.crt';

try {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const pem = await response.text();
  if (!pem.includes('BEGIN CERTIFICATE')) {
    throw new Error('ответ не похож на PEM-сертификат');
  }
  await mkdir(outDir, { recursive: true });
  await writeFile(outFile, pem, 'utf8');
  console.log(`Сертификат сохранён: ${outFile}`);
  console.log('Перезапустите сервер, чтобы он перечитал сертификат.');
} catch (error) {
  console.error(`Не удалось скачать сертификат: ${(error instanceof Error && error.message) || error}`);
  console.error('Скачайте его вручную с https://www.gosuslugi.ru/crt и сохраните как:');
  console.error(`  ${outFile}`);
  process.exitCode = 1;
}
