// A key the browser never delivers must not hang a drill: after a wait the drill offers a way
// out, and the item is then left out in this browser.   node build.mjs && node tests/e2e/unseen.mjs
import assert from 'node:assert/strict';
import { openTrainer, screenName, expected, space, BROWSER } from './helpers.mjs';

const { browser, page, errors } = await openTrainer();
try {
  // Shorten the wait: the page's timers are real, so speed up setTimeout for delays of 9 s.
  await page.evaluate(() => {
    const real = window.setTimeout;
    window.setTimeout = (fn, ms, ...rest) => real(fn, ms >= 9000 ? 300 : ms, ...rest);
  });
  const startKept = () => page.evaluate(() => {
    const d = window.trainer.decks.find((x) => x.id === 'sys');
    const defs = [d.items.find((i) => i.sig === 'M-1'), d.items.find((i) => i.sig === 'M-2')];
    window.trainer.startBlock({ kind: 'react', tag: 'free', title: 'Kept keys', opts: { defs, mode: 'plain' } });
  });
  // OS-level items are offered only where the page could see them: fullscreen with key lock.
  const canLock = await page.evaluate(() => window.trainer.ctx.caps().canLock);
  assert.equal(canLock, BROWSER !== 'firefox', 'Chromium has the key lock; Firefox does not have that one');
  if (!canLock) {
    // A browser without key lock (Firefox): such items are never asked, so none can hang.
    await startKept();
    await space(page);
    await page.waitForFunction(() => document.getElementById('app').dataset.screen === 'result', null, { timeout: 4000 });
    const none = await page.evaluate(() => ({ unseen: window.trainer.state.settings.unseen ?? {}, m1: window.trainer.state.items['sys:M-1'] ?? null, m2: window.trainer.state.items['sys:M-2'] ?? null }));
    assert.deepEqual(none, { unseen: {}, m1: null, m2: null }, 'nothing was asked and nothing was recorded');
    assert.deepEqual(errors, []);
    console.log('OK (no key lock in this browser: OS-level items are not asked)');
    process.exitCode = 0;
    await browser.close();
    process.exit(0);
  }
  await page.click('text=Setup');
  await page.click('text=Go fullscreen');
  await page.waitForFunction(() => window.trainer.ctx.caps().keyboardLock);
  await page.click('text=Back');
  await startKept();
  await space(page);
  await page.waitForFunction(() => document.querySelector('.drill')?.dataset.expect === 'M-1');
  await page.waitForFunction(() => /Nothing has arrived/.test(document.querySelector('.feedback')?.textContent ?? ''), null, { timeout: 4000 });
  await space(page);           // take the way out
  await page.waitForFunction(() => document.querySelector('.drill')?.dataset.expect === 'M-2');
  // the second one does arrive (as if key lock were on): it is answered normally
  await page.waitForTimeout(200);
  await page.keyboard.down('Meta'); await page.keyboard.press('2'); await page.keyboard.up('Meta');
  await page.waitForFunction(() => document.getElementById('app').dataset.screen === 'result');
  const out = await page.evaluate(() => ({
    unseen: window.trainer.state.settings.unseen,
    m1: window.trainer.state.items['sys:M-1'] ?? null,
    m2: window.trainer.state.items['sys:M-2']?.n,
    text: document.querySelector('.result').innerText,
  }));
  assert.ok(out.unseen['M-1'], 'the key is remembered as kept by this browser');
  assert.equal(out.m1, null, 'nothing was recorded against the learner for it');
  assert.equal(out.m2, 1);
  assert.match(out.text, /Left out/);
  await space(page);
  assert.equal(await screenName(page), 'home');
  const usable = await page.evaluate(() => window.trainer.ctx.caps().unseen['M-1']);
  assert.ok(usable);
  await page.click('text=Setup');
  await page.click('text=Try them again');
  assert.deepEqual(await page.evaluate(() => window.trainer.state.settings.unseen), {});
  assert.deepEqual(errors, []);
  console.log('OK');
} finally {
  await browser.close();
}
