// The USB link, against a stand-in device: checks the page's plumbing (pairing sequence, report
// parsing, the board, route checking, OS-level items), NOT that the real firmware speaks this way.
//   node build.mjs && node tests/e2e/hid.mjs
import assert from 'node:assert/strict';
import { openTrainer, screenName, expected, pressSig, space } from './helpers.mjs';
import { createRequire } from 'node:module';
import { PAGE_URL } from './helpers.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

// A fake keyboard: records what the page sends and lets the test push input reports.
await page.addInitScript(() => {
  const sent = [];
  const listeners = [];
  const device = {
    vendorId: 0x3297, productId: 0x1969, opened: false, productName: 'Fake Moonlander',
    collections: [{ usagePage: 0xff60, usage: 0x61 }],
    async open() { this.opened = true; },
    async close() { this.opened = false; },
    addEventListener(name, fn) { if (name === 'inputreport') listeners.push(fn); },
    removeEventListener() {},
    async sendReport(id, data) {
      const b = Array.from(new Uint8Array(data.buffer ?? data));
      sent.push([id, ...b.slice(0, 6)]);
      if (b[0] === 0x01) { push([0x04, 0xfe]); push([0x05, 0x00, 0xfe]); }
      if (b[0] === 0xfe) push([0xfe, 0x06, 0xfe]);
      if (b[0] === 0x00) push([0x00, ...'XQbmx/rev0'.split('').map((c) => c.charCodeAt(0)), 0xfe]);
    },
  };
  function push(bytes) {
    const buf = new Uint8Array(32);
    buf.set(bytes);
    const ev = { data: new DataView(buf.buffer), timeStamp: performance.now(), device };
    for (const fn of listeners) fn(ev);
  }
  window.__fake = { sent, push, device };
  Object.defineProperty(navigator, 'hid', { configurable: true, value: {
    async getDevices() { return []; },
    async requestDevice() { return [device]; },
    addEventListener() {},
  } });
});

try {
  await page.goto(PAGE_URL);
  await page.waitForSelector('#app .page');
  await page.click('text=Setup');
  await page.click('text=Link the keyboard');
  await page.waitForFunction(() => window.trainer.hid.state.linked);
  const st = await page.evaluate(() => ({ sent: window.__fake.sent, fw: window.trainer.hid.state.firmware, proto: window.trainer.hid.state.protocol }));
  assert.deepEqual(st.sent.map((r) => [r[0], r[1]]), [[0, 0x00], [0, 0x01], [0, 0xfe]], 'report id 0; version, pair, protocol');
  assert.equal(st.fw, 'XQbmx/rev0');
  assert.equal(st.proto, 6);

  // key down / up: column first, then row. (col 4, row 2) is F; (col 2, row 8) is J.
  await page.evaluate(() => { window.__fake.push([0x06, 4, 2, 0xfe]); window.__fake.push([0x06, 2, 8, 0xfe]); });
  let pressed = await page.evaluate(() => [...window.trainer.hid.state.pressed]);
  assert.deepEqual(pressed.sort((a, b) => a - b), [18, 52]);
  await page.evaluate(() => { window.__fake.push([0x07, 4, 2, 0xfe]); window.__fake.push([0x07, 2, 8, 0xfe]); });
  pressed = await page.evaluate(() => [...window.trainer.hid.state.pressed]);
  assert.deepEqual(pressed, []);

  // the layer numbering is learned from the thumb that is down when the layer changes
  await page.evaluate(() => { window.__fake.push([0x06, 0, 5, 0xfe]); window.__fake.push([0x05, 2, 0xfe]); });
  assert.equal(await page.evaluate(() => window.trainer.hid.state.layer), 'NAV', 'Space is down, so layer 2 is NAV on this board');
  await page.evaluate(() => { window.__fake.push([0x07, 0, 5, 0xfe]); window.__fake.push([0x05, 0, 0xfe]); });
  assert.equal(await page.evaluate(() => window.trainer.state.settings.layerMap[2]), 'NAV');

  // the NUM-lock key changes the layer by itself: tapping it inside a Space hold must not teach
  // the page that layer 3 is NAV, and afterwards the page asks the board which layer it is on
  await page.evaluate(() => {
    const f = window.__fake;
    f.push([0x06, 0, 5, 0xfe]); f.push([0x05, 1, 0xfe]);      // Space down: NAV (1) comes on
    f.push([0x06, 6, 1, 0xfe]); f.push([0x07, 6, 1, 0xfe]);   // the NUM-lock key (row 1, col 6)
    f.push([0x05, 3, 0xfe]);                                  // the lock's layer is reported
    f.push([0x07, 0, 5, 0xfe]);
  });
  const learned = await page.evaluate(() => ({ map: window.trainer.hid.state.layerMap, pairs: window.__fake.sent.filter((r) => r[1] === 0x01).length }));
  assert.equal(learned.map[2], 'NAV', 'the earlier lesson stands');
  assert.notEqual(learned.map[1], 'NAV', 'one name is never given to two numbers');
  assert.notEqual(learned.map[3], 'NAV', 'the lock key was touched during the hold: nothing is learned from that report');
  assert.ok(learned.pairs >= 2, 'after the lock key the page pairs again to be told the true layer');
  await page.evaluate(() => window.__fake.push([0x05, 0, 0xfe]));

  // --- an OS-level item (snap left = hold Tab, tap H) is checked by physical key
  await page.click('text=Back');
  const ok = await page.evaluate(() => {
    const def = { id: 'sys:M-ArrowLeft', deck: 'sys', sig: 'M-ArrowLeft', layer: 'SYS', cls: 'layer', weight: 8, prompt: 'snap left', sub: 'Win + ←', needs: 'os', modes: ['rx'] };
    window.trainer.startBlock({ kind: 'react', tag: 'free', title: 'Link test', opts: { defs: [def, def, def], mode: 'plain' } });
    return true;
  });
  assert.ok(ok);
  await space(page);
  await page.waitForFunction(() => document.querySelector('.drill')?.dataset.expect === 'M-ArrowLeft');
  await page.waitForTimeout(200);
  // wrong: H without the Tab thumb
  await page.evaluate(() => { window.__fake.push([0x06, 1, 8, 0xfe]); window.__fake.push([0x07, 1, 8, 0xfe]); });
  await page.waitForTimeout(80);
  assert.match(await page.evaluate(() => document.querySelector('.feedback').textContent), /hold key was not down/);
  // The real order of reports for a hold: Tab thumb down (col 5, row 11), H down (col 1, row 8),
  // H up, then the keyboard says the layer came on (here layer 4), then Tab up and layer 0.
  const hold = () => page.evaluate(() => {
    const f = window.__fake;
    f.push([0x06, 5, 11, 0xfe]); f.push([0x06, 1, 8, 0xfe]); f.push([0x07, 1, 8, 0xfe]);
    f.push([0x05, 4, 0xfe]); f.push([0x07, 5, 11, 0xfe]); f.push([0x05, 0, 0xfe]);
  });
  // A roll: the thumb comes up before the key, so the layer never comes on and nothing is reported.
  const roll = () => page.evaluate(() => {
    const f = window.__fake;
    f.push([0x06, 5, 11, 0xfe]); f.push([0x06, 1, 8, 0xfe]); f.push([0x07, 5, 11, 0xfe]); f.push([0x07, 1, 8, 0xfe]);
  });
  const nextPrompt = async () => {
    await page.waitForFunction(() => document.querySelector('.drill')?.dataset.expect === 'M-ArrowLeft' || document.getElementById('app').dataset.screen !== 'run');
    await page.waitForTimeout(180);
  };
  await hold();                       // finishes the first prompt (already failed)
  await nextPrompt();
  await roll();                       // second prompt: a roll must not pass
  await page.waitForTimeout(200);
  assert.match(await page.evaluate(() => document.querySelector('.feedback').textContent), /never came on/);
  await hold();
  await nextPrompt();
  await hold();                       // third prompt: clean
  await page.waitForFunction(() => document.getElementById('app').dataset.screen === 'result');
  assert.equal(await page.evaluate(() => window.trainer.hid.state.layerMap[4]), 'SYS', 'layer 4 was learned as SYS from the Tab thumb');
  const rec = await page.evaluate(() => window.trainer.state.items['sys:M-ArrowLeft']);
  assert.equal(rec.n, 3);
  assert.deepEqual(rec.win, [0, 0, 1], 'missing hold, then a roll, then right');

  // --- with the link, a right answer from the wrong key is caught: left arrow from the arrow key
  await space(page);
  await page.evaluate(() => {
    const def = { id: 'nav:ArrowLeft', deck: 'nav', sig: 'ArrowLeft', layer: 'NAV', cls: 'layer', weight: 10, prompt: 'left', sub: '←', needs: 'page', modes: ['rx'] };
    window.trainer.startBlock({ kind: 'react', tag: 'free', title: 'Route test', opts: { defs: [def], mode: 'plain' } });
  });
  await space(page);
  await page.waitForFunction(() => document.querySelector('.drill')?.dataset.expect === 'ArrowLeft');
  await page.waitForTimeout(200);
  await page.evaluate(() => window.__fake.push([0x06, 3, 4, 0xfe])); // the dedicated left-arrow key (row 4, col 3)
  await pressSig(page, 'ArrowLeft');
  await page.evaluate(() => window.__fake.push([0x07, 3, 4, 0xfe]));
  await page.waitForTimeout(80);
  assert.match(await page.evaluate(() => document.querySelector('.feedback').textContent), /base-layer key|trained route/);
  assert.equal(await expected(page), 'ArrowLeft', 'asked again by the designed route');
  await page.evaluate(() => { window.__fake.push([0x06, 0, 5, 0xfe]); window.__fake.push([0x06, 1, 8, 0xfe]); }); // Space held, H
  await pressSig(page, 'ArrowLeft');
  await page.evaluate(() => { window.__fake.push([0x07, 1, 8, 0xfe]); window.__fake.push([0x07, 0, 5, 0xfe]); });
  await page.waitForFunction(() => document.getElementById('app').dataset.screen === 'result');
  const summary = await page.evaluate(() => document.querySelector('.result').innerText);
  assert.match(summary, /different key than the trained route/);

  assert.deepEqual(errors, []);
  console.log('OK');
} finally {
  await browser.close();
}
