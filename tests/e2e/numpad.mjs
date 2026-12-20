// End-to-end check of the number-entry drill: a scripted learner keys a ledger with a few
// deliberate slips (letters for digits, a wrong key where Enter was due), then a short second
// run with the keyboard link simulated.
//   node build.mjs && node tests/e2e/numpad.mjs [screenshot-dir]
import assert from 'node:assert/strict';
import { openTrainer, pressSig, expected, screenName, space } from './helpers.mjs';

const shots = process.argv[2] ?? null;
const { browser, page, errors } = await openTrainer();
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const log = (...a) => console.log(...a);

// The letter each digit's NUM key gives when the layer is not held (from the layout).
const LETTER_FOR = { 7: 'u', 8: 'i', 9: 'o', 4: 'j', 5: 'k', 6: 'l', 1: 'm', 0: 'h' };
// The NUM key of each digit (key indices), and a number-row key, for the simulated link.
const NUM_TAP = { 0: 51, 1: 58, 2: 59, 3: 60, 4: 52, 5: 53, 6: 54, 7: 45, 8: 46, 9: 47 };
const NUMBER_ROW_KEY = 38;

// Start a block and keep its summary: a session object passed to startBlock collects it.
async function start(opts) {
  await page.evaluate((o) => {
    window.__np = { done: [] };
    window.trainer.startBlock({ kind: 'numpad', tag: 'free', title: 'Number entry', why: 'test', opts: o }, window.__np);
  }, opts);
  assert.equal(await screenName(page), 'run');
}

const seqOf = () => page.evaluate(() => document.querySelector('.drill')?.dataset.seq ?? '0');
// Wait until the drill has handled the key just pressed (or the block ended).
const waitHandled = (seq) => page.waitForFunction((q) => document.querySelector('.drill')?.dataset.seq !== q || document.getElementById('app').dataset.screen !== 'run', seq, { timeout: 3000 });

try {
  // ---------------------------------------------------------------- run 1: not linked
  await start({ minutes: 0.3 });
  await page.waitForTimeout(150);
  await shot('numpad-01-intro');
  const intro = await page.evaluate(() => document.querySelector('.drill.numpad').innerText);
  assert.match(intro, /cannot tell the NUM layer from the number row/);
  assert.match(intro, /7 8 9 on U I O/);
  await space(page);

  const before = await page.evaluate(() => window.trainer.state.trials.length);
  let entries = 0, keys = 0, letterSlips = 0, enterSlips = 0, tabs = 0, hesitated = false;
  const letterSlipEntries = new Set([1, 4, 7, 10]);
  let slipDoneThisEntry = false;
  for (let guard = 0; guard < 2000 && (await screenName(page)) === 'run'; guard++) {
    const want = await expected(page);
    if (!want) { await page.waitForTimeout(30); continue; }
    if (want === 'Enter') {
      if (entries === 2) { const q = await seqOf(); await pressSig(page, '5'); enterSlips++; await waitHandled(q); }
      const confirm = entries === 3 ? 'Tab' : 'Enter';
      if (confirm === 'Tab') tabs++;
      const q = await seqOf();
      await pressSig(page, confirm);
      entries++; keys++;
      slipDoneThisEntry = false;
      await waitHandled(q);
      continue;
    }
    if (letterSlipEntries.has(entries) && !slipDoneThisEntry && LETTER_FOR[want]) {
      const q = await seqOf();
      await pressSig(page, LETTER_FOR[want]);
      letterSlips++;
      slipDoneThisEntry = true;
      await waitHandled(q);
      if (letterSlips === 1) await shot('numpad-02-slip');
    }
    if (entries === 5 && !hesitated && /\d/.test(want)) {
      // hesitate long enough for the route to light, then type it: a hinted position
      hesitated = true;
      await page.waitForTimeout(3300);
      const route = await page.evaluate(() => document.querySelector('.drill.numpad .route.on')?.textContent ?? '');
      assert.match(route, /hold Bksp, tap/, 'the route lights after a hesitation');
      await shot('numpad-03-hint');
    }
    await page.waitForTimeout(25);
    const q = await seqOf();
    await pressSig(page, want);
    keys++;
    await waitHandled(q);
  }
  assert.equal(await screenName(page), 'result');
  await shot('numpad-04-result');

  const s = await page.evaluate(() => window.__np.done[0].summary);
  const st = await page.evaluate((n) => {
    const tr = window.trainer.state.trials.slice(n);
    return {
      trials: tr,
      items: Object.entries(window.trainer.state.items).filter(([k]) => k.startsWith('num:')).map(([k, v]) => [k, v.n]),
      bigrams: Object.keys(window.trainer.state.bigrams).filter((k) => k.startsWith('num:')).length,
    };
  }, before);
  log('entries', s.entries, 'kph', s.kph, 'acc', s.accuracy, 'tier', s.tier, 'errors', JSON.stringify(s.errors));
  log(s.lines.join(' | '));

  assert.ok(s.entries >= 12, `at least 12 entries (${s.entries})`);
  assert.equal(s.entries, entries, 'every confirm counted');
  assert.equal(s.keys, keys, 'correct keystrokes = presses made, Enter included');
  assert.equal(s.confirm.Tab, tabs);
  assert.equal(s.confirm.Enter, entries - tabs);
  assert.equal(s.confirm.wrong, enterSlips);
  assert.equal(s.letterSlips, letterSlips, 'every letter-for-digit slip seen');
  assert.ok(s.errors['layer-miss'] >= letterSlips, 'letter slips classified as layer-miss');

  // what was recorded: one observation per character position, nothing for Enter, all num: items, flow mode
  const numTrials = st.trials.filter((t) => t[1].startsWith('num:'));
  assert.equal(numTrials.length, st.trials.length, 'only num: items recorded');
  assert.equal(numTrials.length, keys - entries, 'one observation per character, none for Enter');
  assert.ok(numTrials.every((t) => t[4] === 'f'), 'mode flow');
  const misses = numTrials.filter((t) => t[2] === 0 && t[5]);
  assert.equal(misses.length, letterSlips, 'one failed observation per slipped position');
  assert.ok(misses.every((t) => t[6] === 'layer-miss' && /^[a-z]$/.test(t[5])), 'letter slips stored as layer-miss');
  const hinted = numTrials.filter((t) => t[2] === 0 && !t[5]);
  assert.equal(hinted.length, 1, 'the hesitation left one hinted (not clean) position');
  assert.ok(numTrials.filter((t) => t[3] > 0).length > numTrials.length / 2, 'most positions carry a time');
  assert.ok(st.bigrams > 5, 'transitions recorded');

  // summary consistency
  assert.equal(s.trials, keys, 'positions = character positions + confirm positions');
  assert.equal(s.clean, s.trials - letterSlips - enterSlips - 1);
  assert.ok(Math.abs(s.accuracy - s.clean / s.trials) < 1e-9);
  assert.match(s.lines[0], new RegExp(`^${s.entries} entries, [\\d,]+ KPH at ${Math.round(s.accuracy * 100)}%$`));
  assert.ok(s.kph > 1000, 'KPH measured');
  assert.equal(s.missed.length, new Set(misses.map((t) => t[1])).size);
  assert.ok(s.cards.some((c) => c.title === 'Slowest digits'));
  const resultText = await page.evaluate(() => document.querySelector('.result').innerText);
  assert.match(resultText, /KPH at/);
  assert.match(resultText, /not linked/);

  // ---------------------------------------------------------------- run 2: link simulated
  await page.evaluate(() => { window.trainer.ctx.hid.linked = true; });
  await start({ minutes: 5, maxEntries: 3 });
  await space(page);
  let digits = 0, forcedOff = 0;
  for (let guard = 0; guard < 300 && (await screenName(page)) === 'run'; guard++) {
    const want = await expected(page);
    if (!want) { await page.waitForTimeout(30); continue; }
    if (/^\d$/.test(want)) {
      const off = digits % 3 === 0;
      if (off) forcedOff++;
      digits++;
      await page.evaluate((k) => { window.trainer.ctx.hid.lastDown = k; }, off ? NUMBER_ROW_KEY : NUM_TAP[want]);
    }
    await page.waitForTimeout(20);
    const q = await seqOf();
    await pressSig(page, want);
    await waitHandled(q);
  }
  const s2 = await page.evaluate(() => window.__np.done[0].summary);
  await page.evaluate(() => { window.trainer.ctx.hid.linked = false; window.trainer.ctx.hid.lastDown = null; });
  log(s2.lines.join(' | '));
  assert.equal(s2.entries, 3);
  assert.equal(s2.linkedDigits, digits);
  assert.equal(s2.offRoute, forcedOff, 'number-row digits counted as off route');
  assert.equal(s2.offRouteNumberRow, forcedOff);
  assert.equal(s2.accuracy, 1, 'off-route digits are not failed');
  assert.ok(s2.lines.some((l) => l.includes(`${forcedOff} of ${digits} digits`)));

  assert.deepEqual(errors, [], 'no page errors');
  log('OK');
} finally {
  await browser.close();
}
