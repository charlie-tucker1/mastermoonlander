// End-to-end check in a real browser: a whole first session, played by a script.
//   node build.mjs && node tests/e2e/run.mjs [screenshot-dir]
import assert from 'node:assert/strict';
import { openTrainer, playRecall, screenName, pressSig, space } from './helpers.mjs';

const shots = process.argv[2] ?? null;
const { browser, page, errors } = await openTrainer();
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const log = (...a) => console.log(...a);

try {
  await shot('01-home');
  assert.equal(await screenName(page), 'home');

  // --- today's session: baseline, then stage 1
  await page.click('text=Start today');
  assert.equal(await screenName(page), 'run');
  await shot('02-baseline-start');
  let n = await playRecall(page);
  log('baseline prompts:', n);
  assert.equal(await screenName(page), 'result');
  await shot('03-baseline-result');
  const base = await page.evaluate(() => window.trainer.state.base);
  assert.ok(base.rxN >= 10, 'baseline recorded');

  await space(page);
  assert.equal(await screenName(page), 'run');
  await space(page);
  await page.waitForTimeout(400);
  await shot('04-learn-new-item');
  // answer with a deliberate slip on every 4th prompt
  n = await playRecall(page, { wrongEvery: 4, wrongKey: 'h' });
  log('learn prompts:', n);
  assert.equal(await screenName(page), 'result');
  await shot('05-learn-result');
  const summary = await page.evaluate(() => document.querySelector('.result').innerText);
  log(summary.split('\n').slice(0, 14).join(' | '));

  // continue through whatever blocks remain
  for (let i = 0; i < 6 && (await screenName(page)) === 'result'; i++) {
    await space(page);
    await page.waitForTimeout(150);
    if ((await screenName(page)) === 'run') {
      const kind = await page.evaluate(() => document.querySelector('.drill')?.className ?? '');
      log('block:', kind);
      if (kind.includes('react')) await playRecall(page);
      else { await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); }
    }
  }
  assert.equal(await screenName(page), 'home');
  await shot('06-home-after');

  const st = await page.evaluate(() => ({
    items: Object.keys(window.trainer.state.items).length,
    trials: window.trainer.state.trials.length,
    nav: Object.entries(window.trainer.state.items).filter(([k]) => k.startsWith('nav:')).map(([k, v]) => [k, v.n, v.win.join('')]),
    stored: Boolean(localStorage.getItem('moonlander-trainer/v1')),
  }));
  log('items', st.items, 'trials', st.trials, 'stored', st.stored);
  log(st.nav.slice(0, 6));
  assert.ok(st.nav.length >= 4, 'navigation items were practised');
  assert.ok(st.nav.some(([, , win]) => win.includes('0')), 'a slip was recorded as a miss');
  assert.ok(st.stored, 'progress was saved');

  // --- stats and setup render
  await page.click('text=Stats');
  await page.waitForSelector('.stats table');
  await shot('07-stats');
  await page.click('text=Back');
  await page.click('text=Setup');
  await page.click('text=Start the key test');
  await pressSig(page, 'C-S-ArrowLeft');
  await pressSig(page, '{');
  const logText = await page.evaluate(() => document.querySelector('pre.log').textContent);
  assert.match(logText, /C-S-ArrowLeft/);
  assert.match(logText, /→ {2}\{/);
  await shot('08-setup');

  // --- progress survives a reload
  await page.reload();
  await page.waitForSelector('#app .page');
  const after = await page.evaluate(() => window.trainer.state.trials.length);
  assert.equal(after, st.trials);

  assert.deepEqual(errors, [], 'no page errors');
  log('OK');
} finally {
  await browser.close();
}
