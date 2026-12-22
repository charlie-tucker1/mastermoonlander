// Shared helpers for the browser tests: open the built page and press keys the way the
// keyboard's firmware would send them.
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

// Playwright may be installed in this folder (npm install --no-save playwright) or machine-wide;
// createRequire finds either.
const { chromium, firefox } = createRequire(import.meta.url)('playwright');

// The browser: Chromium, or with BROWSER=firefox the Firefox that is installed on the machine
// (Playwright's 'moz-firefox' channel drives stock Firefox; FIREFOX_PATH names the program when
// it is not where Playwright looks).
export const BROWSER = process.env.BROWSER === 'firefox' ? 'firefox' : 'chromium';
export function launch() {
  if (BROWSER !== 'firefox') return chromium.launch();
  return firefox.launch({ channel: 'moz-firefox', ...(process.env.FIREFOX_PATH ? { executablePath: process.env.FIREFOX_PATH } : {}) });
}

const here = path.dirname(fileURLToPath(import.meta.url));
export const PAGE_URL = pathToFileURL(path.resolve(here, '../../dist/trainer.html')).href;

export async function openTrainer({ width = 1400, height = 900 } = {}) {
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(PAGE_URL);
  await page.waitForSelector('#app .page');
  return { browser, page, errors };
}

const MODS = { C: 'Control', A: 'Alt', S: 'Shift', M: 'Meta' };

/** Press a signature ('{', 'C-S-ArrowLeft', 'A') as one chord. */
export async function pressSig(page, sig) {
  const mods = [];
  let rest = sig;
  while (rest.length > 2 && rest[1] === '-' && MODS[rest[0]]) { mods.push(MODS[rest[0]]); rest = rest.slice(2); }
  const key = rest === 'Space' ? ' ' : rest;
  for (const m of mods) await page.keyboard.down(m);
  await page.keyboard.press(key);
  for (const m of mods.reverse()) await page.keyboard.up(m);
}

/**
 * Tap Space the way a person does: the result screen ignores a key in its first 0.8 s (so the
 * tail of a drill's last key cannot skip it), so wait that out first.
 */
export async function space(page) {
  await page.waitForFunction(() => document.getElementById('app').dataset.screen !== 'result'
    || performance.now() - (window.trainer.resultShownAt ?? 0) > 850);
  await page.keyboard.press(' ');
}

/** What the running drill is waiting for, or null. */
export const expected = (page) => page.evaluate(() => document.querySelector('.drill')?.dataset.expect ?? null);
export const screenName = (page) => page.evaluate(() => document.getElementById('app').dataset.screen);

/**
 * Answer a recall drill until it ends. `wrongEvery`: give a wrong key first on every n-th prompt.
 * Returns the number of prompts answered.
 */
export async function playRecall(page, { wrongEvery = 0, wrongKey = 'q', delay = 130, max = 400 } = {}) {
  await space(page); // start
  let n = 0;
  while (n < max && (await screenName(page)) === 'run') {
    const want = await expected(page);
    if (!want) { await page.waitForTimeout(40); continue; }
    const trial = await page.evaluate(() => document.querySelector('.drill')?.dataset.trial ?? null);
    await page.waitForTimeout(delay);
    if (wrongEvery && n % wrongEvery === wrongEvery - 1 && want !== wrongKey) {
      await pressSig(page, wrongKey);
      await page.waitForTimeout(60);
    }
    await pressSig(page, want);
    n++;
    await page.waitForFunction(([w, tr]) => {
      const d = document.querySelector('.drill');
      return !d || d.dataset.expect !== w || d.dataset.trial !== tr || document.getElementById('app').dataset.screen !== 'run';
    }, [want, trial], { timeout: 3000 }).catch(() => {});
  }
  return n;
}
