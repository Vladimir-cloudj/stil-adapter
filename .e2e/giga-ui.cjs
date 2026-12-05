const puppeteer = require('puppeteer-core');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = 'http://localhost:3000';
const OUT = 'C:\\Users\\User\\Documents\\Coda-project';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    args: ['--no-sandbox'],
    defaultViewport: { width: 1280, height: 1000, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  const report = {};

  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await page.evaluate(() => {
    localStorage.setItem('style-adapter:theme', 'light');
    document.documentElement.dataset.theme = 'light';
  });
  await page.type('#login-username', 'Medium');
  await page.type('#login-password', 'Medium12345');
  await page.click('button[type="submit"]');
  await page.waitForSelector('.presets', { timeout: 10000 });

  report.demoNoteVisible = await page.$$eval('.demo-note', (n) => n.length > 0);

  const presets = await page.$$('.preset');
  await presets[1].click();
  await page.click('.actions .btn--primary');
  await page.waitForSelector('#source-text');
  await page.type('#source-text', 'Привет! Встреча с Анной переносится на 15:00, бюджет 500 ₽. Не опаздывай.');

  const started = Date.now();
  await page.click('.actions .btn--primary');
  await page.waitForSelector('.variant', { timeout: 60000 });
  report.realLatencyMs = Date.now() - started;
  await sleep(500);

  report.variants = await page.$$eval('.variant__text', (nodes) => nodes.map((n) => n.textContent.trim()));
  report.badges = await page.$$eval('.badge', (nodes) => nodes.map((n) => n.textContent.trim()));
  report.missingBadges = await page.$$eval('.badge--missing', (nodes) => nodes.map((n) => n.textContent.trim()));
  report.warning = await page.$$eval('.result-warning', (nodes) => nodes.map((n) => n.textContent.replace(/\s+/g, ' ').trim()));
  report.headerLimit = await page.$eval('.header__limit', (n) => n.textContent.replace(/\s+/g, ' ').trim());

  await page.screenshot({ path: `${OUT}\\giga-ui-desktop.png` });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await sleep(300);
  await page.screenshot({ path: `${OUT}\\giga-ui-mobile.png` });
  report.mobileOverflow = await page.evaluate(() => {
    const d = document.documentElement;
    return { ok: d.scrollWidth <= d.clientWidth + 1, scrollWidth: d.scrollWidth, clientWidth: d.clientWidth };
  });

  report.errors = errors;
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
})().catch((error) => {
  console.error('UI CHECK FAILED:', error);
  process.exit(1);
});
