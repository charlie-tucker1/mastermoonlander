// End-to-end check of the home-row-mods lab: both parts played with real key presses, one
// accidental Ctrl chord while typing, one shortcut typed as plain letters, and a simulated
// keyboard link feeding physical presses of the home-row keys.
//   node build.mjs && node tests/e2e/mods.mjs [screenshot-dir]
import assert from 'node:assert/strict';
import { openTrainer, screenName, expected, pressSig, space } from './helpers.mjs';

const shots = process.argv[2] ?? null;
const { browser, page, errors } = await openTrainer();
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const log = (...a) => console.log(...a);

// Key indices of the home-row mod keys (src/layout.js HRM), for the simulated link.
const HRM_INDEX = { a: 15, s: 16, d: 17, f: 18, j: 52, k: 53, l: 54, ';': 55 };
const hidPress = (key, kind) => page.evaluate(([k, kd]) => window.trainer.input.inject({ type: 'hid', kind: kd, key: k, layer: 'BASE', t: performance.now() }), [key, kind]);

try {
  // Pretend the keyboard is linked so the hold-time path runs; the drill reads ctx.hid.linked.
  await page.evaluate(() => { window.trainer.ctx.hid.linked = true; });
  await page.evaluate(() => window.trainer.startBlock({ kind: 'mods', tag: 'free', title: 'Mods lab', opts: { deck: 'hrm', minutes: 0.35 } }));
  assert.equal(await screenName(page), 'run');
  assert.equal(await expected(page), 'Space');
  await shot('mods-01-intro');
  await space(page);

  let injectedCtrl = false;
  let plainShortcut = null;
  let shotRoll = false;
  let shotSeq = false;
  let n = 0;
  while ((await screenName(page)) === 'run' && n < 900) {
    const want = await expected(page);
    if (!want) { await page.waitForTimeout(40); continue; }
    const part = await page.evaluate(() => document.querySelector('.drill.mods .part')?.textContent ?? '');
    const isChord = want.length > 1 && want !== 'Space';

    if (part.startsWith('Part 1') && !injectedCtrl && (want === 'd' || want === 'k') && n > 3) {
      // An accidental hold: the page gets Control down, then a modified next letter.
      await page.keyboard.down('Control');
      await page.keyboard.press('x');
      await page.keyboard.up('Control');
      injectedCtrl = true;
      await page.waitForTimeout(60);
      if (!shotRoll) { await shot('mods-02-rolls-misfire'); shotRoll = true; }
    }
    if (isChord && !plainShortcut && want.startsWith('C-') && want.length === 3 && /[qwertasdfgzxcvb]/.test(want[2])) {
      // a left-hand letter, so the trained route is hold K (right hand), tap the letter
      // The shortcut comes out as plain letters: K (Ctrl) tapped and let go before the letter.
      await page.waitForTimeout(400);
      await page.keyboard.press('k');
      await page.keyboard.press(want[2]);
      plainShortcut = want;
      await page.waitForTimeout(80);
      if (!shotSeq) { await shot('mods-03-shortcut-misfire'); shotSeq = true; }
    }

    const letter = want.length === 1 ? want : null;
    if (letter && HRM_INDEX[letter] != null) await hidPress(HRM_INDEX[letter], 'down');
    await pressSig(page, want);
    if (letter && HRM_INDEX[letter] != null) await hidPress(HRM_INDEX[letter], 'up');
    n++;
    await page.waitForTimeout(isChord ? 90 : 45);
  }
  log('keys pressed:', n, '| ctrl injected:', injectedCtrl, '| plain shortcut:', plainShortcut);
  assert.equal(await screenName(page), 'result');
  assert.ok(injectedCtrl, 'the accidental Ctrl chord was played');
  assert.ok(plainShortcut, 'a shortcut was typed as plain letters');
  await shot('mods-04-result');

  const text = await page.evaluate(() => document.querySelector('.result').innerText);
  log(text.split('\n').filter(Boolean).join(' | '));
  assert.match(text, /Rolls: \d+ characters/);
  assert.match(text, /Type, then shortcut: \d+ of \d+ shortcuts right first time/);
  assert.match(text, /Home-row mods/);
  assert.match(text, /(D|K) \(Ctrl\): A 1/, 'the Ctrl chord while typing is class A on D or K');
  assert.match(text, /K \(Ctrl\):[^\n]*(C|D|R) 1/, 'the plain-letter shortcut is put on K');
  assert.match(text, /Hold times from the keyboard link/);
  assert.match(text, /\n[SDFJKL]: \d+ ms \/ \d+ ms in \d+ presses; 0 past 250 ms/);
  assert.match(text, /Verdict: No kind of misfire repeated 3 times/);

  const st = await page.evaluate(() => ({
    lab: window.trainer.state.settings.modsLab,
    hrm: Object.entries(window.trainer.state.items).filter(([k]) => k.startsWith('hrm:')).map(([k, v]) => [k, v.n, v.win.join(''), v.errs]),
    letters: Object.keys(window.trainer.state.items).filter((k) => k.startsWith('letters:')).length,
    flowN: window.trainer.state.base.flowN,
  }));
  const day = Object.values(st.lab)[0];
  log('modsLab:', JSON.stringify(day));
  log('hrm items:', JSON.stringify(st.hrm));
  const all = Object.values(day.misfires).flatMap((r) => Object.entries(r));
  assert.equal(all.filter(([c]) => c === 'A').reduce((s, [, x]) => s + x, 0), 1, 'one class-A misfire stored');
  assert.equal(Object.entries(day.misfires.k ?? {}).filter(([c]) => 'CDR'.includes(c)).reduce((s, [, x]) => s + x, 0), 1, 'one shortcut-as-letters misfire stored on K');
  assert.ok(day.presses > 5, 'home-row presses counted');
  const missed = st.hrm.find(([k]) => k === 'hrm:' + plainShortcut);
  assert.ok(missed && missed[2].includes('0'), 'the plain-letter shortcut was recorded as a miss');
  assert.equal(Object.keys(missed[3])[0], 'mod-as-letter');
  assert.ok(st.hrm.some(([, , win]) => win.includes('1')), 'some shortcuts were right');
  assert.ok(st.letters >= 5 && st.flowN >= 20, 'plain letters recorded as flow');

  // Back home, then a second run without the link: the card says why there are no hold times.
  await space(page);
  await page.evaluate(() => { window.trainer.ctx.hid.linked = false; });
  await page.evaluate(() => window.trainer.startBlock({ kind: 'mods', tag: 'free', title: 'Mods lab', opts: { deck: 'hrm', minutes: 0.05 } }));
  await space(page);
  for (let i = 0; i < 300 && (await screenName(page)) === 'run'; i++) {
    const want = await expected(page);
    if (!want) { await page.waitForTimeout(40); continue; }
    await pressSig(page, want);
    await page.waitForTimeout(30);
  }
  assert.equal(await screenName(page), 'result');
  const text2 = await page.evaluate(() => document.querySelector('.result').innerText);
  assert.match(text2, /Hold times: not available\. The keyboard is not linked/);
  assert.match(text2, /Misfires: 0/);

  assert.deepEqual(errors, [], 'no page errors');
  log('OK');
} finally {
  await browser.close();
}
