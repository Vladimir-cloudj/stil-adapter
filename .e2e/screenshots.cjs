/**
 * Скриншоты ключевых состояний приложения: ввод → обработка → сохранение.
 *
 * Использует локальный Chrome через puppeteer-core (тот же путь, что и giga-ui.cjs).
 * Запускать при поднятых Vite (:5173) и API (:3000): npm run dev
 */
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = 'http://localhost:5173';
const OUT_DIR = path.resolve(__dirname, '..', 'screenshots');

// Вымышленные данные: реальные персональные сведения в скриншоты не попадают.
const DEMO_TEXT = 'Привет! Встреча с Анной в 15:00, бюджет 500 ₽.';
const CHECKS_SOURCE = path.resolve(__dirname, 'checks.txt');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shot(page, file) {
  await page.screenshot({ path: path.join(OUT_DIR, file) });
  console.log('saved', file);
}

/** Терминальная страница с реальным выводом проверок — для скриншота. */
function buildChecksHtml(raw) {
  const text = raw.replace(/\r/g, '');
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 28px; background: #0b0e14; font: 13px/1.6 "Cascadia Mono", Consolas, monospace; }
    .win { max-width: 1180px; margin: 0 auto; border-radius: 10px; overflow: hidden;
           box-shadow: 0 24px 70px rgba(0,0,0,.6); border: 1px solid #2a3140; background: #11151f; }
    .bar { display: flex; align-items: center; gap: 8px; padding: 11px 14px; background: #171d29; border-bottom: 1px solid #2a3140; }
    .dot { width: 12px; height: 12px; border-radius: 50%; }
    .title { margin-left: 8px; color: #8b95a7; font-size: 12px; }
    pre { margin: 0; padding: 18px 20px 22px; color: #cdd6e4; white-space: pre-wrap; word-break: break-word; }
    .cmd { color: #7fd1ff; }
    .ok { color: #6ee7a8; font-weight: 700; }
    .dim { color: #7c8798; }
  </style></head><body><div class="win">
    <div class="bar">
      <span class="dot" style="background:#ff5f57"></span>
      <span class="dot" style="background:#febc2e"></span>
      <span class="dot" style="background:#28c840"></span>
      <span class="title">style-adapter — typecheck · test · build</span>
    </div>
    <pre>${colourise(text)}</pre>
  </div></body></html>`;
}

/** Подсвечивает команды, статусы vitest/tsc и итоги без изменения самого текста. */
function colourise(text) {
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  return esc(text)
    .split('\n')
    .map((line) => {
      if (/^\$ /.test(line)) return `<span class="cmd">${line}</span>`;
      if (/passed|built in|Test Files|\bok\b/i.test(line)) return `<span class="ok">${line}</span>`;
      if (/^\[(config|security)\]/.test(line)) return `<span class="dim">${line}</span>`;
      return line;
    })
    .join('\n');
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
  try {
    // Разрешаем запись в буфер обмена: кнопка «Копировать» должна сработать по-настоящему.
    await browser.defaultBrowserContext().overridePermissions(BASE, ['clipboard-read', 'clipboard-write']);

    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });
    await page.evaluateOnNewDocument(() => localStorage.setItem('style-adapter:theme', 'light'));

    // ── Экран 1: ввод ───────────────────────────────────────────────
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#login-username', { timeout: 10_000 });
    await page.type('#login-username', 'Max');
    await page.type('#login-password', 'Max12345');
    await Promise.all([
      page.waitForSelector('.presets .preset', { timeout: 10_000 }),
      page.click('form button[type=submit]'),
    ]);
    await page.click('.presets .preset');
    await Promise.all([page.waitForSelector('#source-text', { timeout: 10_000 }), page.click('.actions .btn--primary')]);
    await page.type('#source-text', DEMO_TEXT);
    await sleep(450);
    await shot(page, 'input.png');

    // ── Экран 2: обработка ──────────────────────────────────────────
    await page.click('.actions .btn--primary');
    await page.waitForSelector('.spinner', { timeout: 10_000 });
    await sleep(700);
    await shot(page, 'processing.png');

    // ── Экран 3: сохранение ─────────────────────────────────────────
    await page.waitForSelector('.variant', { timeout: 30_000 });
    await sleep(600);
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('.variant .btn')]
        .find((b) => b.textContent.trim() === 'Копировать');
      if (!btn) throw new Error('кнопка копирования не найдена');
      btn.click();
    });
    await page.waitForFunction(
      () => [...document.querySelectorAll('.variant .btn')].some((b) => /Скопировано/.test(b.textContent)),
      { timeout: 10_000 },
    );
    await sleep(350);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    console.log('clipboard len:', clip.length);
    await shot(page, 'save.png');

    // ── Скриншот результатов проверок ───────────────────────────────
    const checksPage = await browser.newPage();
    await checksPage.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });
    const raw = fs.readFileSync(CHECKS_SOURCE, 'utf8');
    await checksPage.setContent(buildChecksHtml(raw), { waitUntil: 'load' });
    await sleep(300);
    await checksPage.screenshot({ path: path.join(OUT_DIR, 'checks-passed.png'), fullPage: true });
    console.log('saved', 'checks-passed.png');
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error('FAILED:', err.message);
  process.exit(1);
});
