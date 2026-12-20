// Regenerates the README's screenshots from the built page.   node build.mjs && node tools/screenshots.mjs
// Needs Playwright (npm install --no-save playwright && npx playwright install chromium).
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = (name) => path.join(root, 'docs', 'img', name);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 2 });
await page.goto(pathToFileURL(path.join(root, 'dist', 'trainer.html')).href);
await page.waitForSelector('#app .page');

// 1. a recall prompt for a new symbol, with its route lit on the board
await page.evaluate(() => {
  const sym = window.trainer.decks.find((d) => d.id === 'sym');
  window.trainer.startBlock({ kind: 'react', tag: 'free', title: 'Symbols', opts: { defs: sym.items.slice(0, 6), mode: 'learn', length: 12 } });
});
await page.keyboard.press(' ');
await page.waitForFunction(() => document.querySelector('.drill')?.dataset.expect);
await page.waitForTimeout(250);
await page.screenshot({ path: out('recall.png') });

// 2. typing code, with a slip named and the route shown
await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
await page.waitForFunction(() => document.getElementById('app').dataset.screen === 'result');
await page.waitForTimeout(900);
await page.keyboard.press(' ');
await page.evaluate(() => window.trainer.startBlock({ kind: 'text', tag: 'free', title: 'Type code', opts: { corpus: 'code', minutes: 3 } }));
await page.keyboard.press(' ');
await page.waitForFunction(() => document.querySelector('.drill')?.dataset.expect);
for (let i = 0; i < 400; i++) {
  const want = await page.evaluate(() => document.querySelector('.drill')?.dataset.expect);
  if (!want || want === 'Enter') break;
  if (i > 8 && /^[([{:="]$/.test(want)) { await page.keyboard.press('u'); break; } // the base letter: the layer was not held
  await page.keyboard.press(want === 'Space' ? ' ' : want);
  await page.waitForTimeout(210); // a human pace, so the speed shown in the picture is a plausible one
}
await page.waitForTimeout(250);
await page.screenshot({ path: out('code.png') });

// 3. the home screen after some practice
await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
await page.waitForFunction(() => document.getElementById('app').dataset.screen === 'result');
await page.waitForTimeout(900);
await page.keyboard.press(' ');
await page.waitForSelector('.home');
await page.screenshot({ path: out('home.png') });
await browser.close();
console.log('docs/img: recall.png, code.png, home.png');
