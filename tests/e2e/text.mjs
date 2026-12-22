// End-to-end check of the typing-in-context drill: three lines of code with deliberate slips,
// then two lines of prose for capitals.
//   node build.mjs && node tests/e2e/text.mjs [screenshot-dir]
import assert from 'node:assert/strict';
import { openTrainer, pressSig, screenName, expected, space } from './helpers.mjs';

const shots = process.argv[2] ?? null;
const { browser, page, errors } = await openTrainer();
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const log = (...a) => console.log(...a);
const KEY_GAP = 25;

const line = () => page.evaluate(() => document.querySelector('.drill.text')?.dataset.line ?? null);
const pos = () => page.evaluate(() => [...document.querySelectorAll('.drill.text .text-line .ch')].findIndex((s) => s.classList.contains('cur')));

/** Start a text block inside a throwaway session object, so the summary can be read back. */
async function startText(opts, title) {
  await page.evaluate(({ opts, title }) => {
    window.__session = { done: [] };
    window.trainer.startBlock({ kind: 'text', tag: 'test', title, opts }, window.__session);
  }, { opts, title });
  assert.equal(await screenName(page), 'run');
}
const summary = () => page.evaluate(() => window.__session.done[0]?.summary ?? null);

/** Press the expected key and wait until the drill has moved on. */
async function pressRight() {
  const want = await expected(page);
  await pressSig(page, want);
  await page.waitForTimeout(KEY_GAP);
  return want;
}

/**
 * Type the current line to its end. `slip(i, ch)` may return a key to press wrongly first.
 * `beforeEnter` runs before the final Enter. Returns the slips made: [{ at, ch, got }].
 */
async function typeLine({ slip = () => null, beforeEnter = null, onSlip = null } = {}) {
  const text = await line();
  const slips = [];
  for (let i = await pos(); i <= text.length; i++) {
    assert.equal(await pos(), i, 'cursor position');
    const ch = i < text.length ? text[i] : null;
    const bad = slip(i, ch);
    if (bad) {
      for (const b of [].concat(bad)) {
        await pressSig(page, b);
        await page.waitForTimeout(KEY_GAP);
        assert.equal(await pos(), i, 'a wrong key does not move the cursor');
      }
      if (onSlip) await onSlip();
      slips.push({ at: i, ch, got: [].concat(bad) });
    }
    if (ch == null && beforeEnter) await beforeEnter();
    const want = await pressRight();
    assert.equal(want, ch == null ? 'Enter' : ch === ' ' ? 'Space' : ch);
  }
  return { text, slips };
}

try {
  // ------------------------------------------------------------------ code, three lines
  const before = await page.evaluate(() => ({ flowN: window.trainer.state.base.flowN, trials: window.trainer.state.trials.length }));
  await startText({ corpus: 'code', minutes: 0.25 }, 'Type code');
  await shot('text-01-intro');
  await space(page);
  // Code is shown character by character: a coding font must not join != or == into one glyph.
  await page.waitForFunction(() => document.querySelector('.drill.text')?.dataset.expect);
  const ligatures = await page.evaluate(() => ['.text-line', '.text-next', '.text-line .ch'].map((sel) => getComputedStyle(document.querySelector('.drill.text ' + sel)).fontVariantLigatures));
  assert.deepEqual(ligatures, ['none', 'none', 'none'], 'no ligatures in the code lines');
  await page.waitForSelector('.drill.text .ch.cur');

  const SYM = await page.evaluate(() => '`<>-|!*/=&~+[]%^{}$\\#():"@;,.?');
  const symbolSlip = 'q';
  const done = [];
  // Line 1: the first symbol gets two wrong keys (it must be recorded once).
  let usedSym = false;
  done.push(await typeLine({ slip: (i, ch) => {
    if (usedSym || ch == null || !SYM.includes(ch) || ch === symbolSlip || i === 0) return null;
    usedSym = true;
    return [symbolSlip, symbolSlip];
  }, onSlip: () => shot('text-02-code-slip') }));
  // Line 2: an arrow where the first space is wanted (the Space thumb rolled into NAV), or, in a
  // line with no space, a symbol where the line end is wanted (Enter rolled into SYM).
  let usedSpace = false;
  const hasSpace = (await line()).includes(' ');
  const thumbKey = hasSpace ? 'Space' : 'Enter';
  done.push(await typeLine({ slip: (i, ch) => {
    if (usedSpace || ch !== (hasSpace ? ' ' : null)) return null;
    usedSpace = true;
    return hasSpace ? 'ArrowDown' : '(';
  } }));
  // Line 3: one wrong letter; before the last Enter, wait for the time to run out so this
  // line is the last one. Take a screenshot while the wrong key's hint is up.
  let usedLetter = false;
  done.push(await typeLine({
    slip: (i, ch) => {
      if (usedLetter || i < 2 || ch == null || !/[a-y]/.test(ch)) return null;
      usedLetter = true;
      return ch === 'z' ? 'x' : 'z';
    },
    beforeEnter: async () => {
      await page.waitForFunction(() => document.querySelector('.drill.text .text-note')?.textContent.includes('Time is up'), null, { timeout: 20000 });
    },
  }));
  assert.ok(usedSym && usedSpace && usedLetter, `slips placed: sym ${usedSym} space ${usedSpace} letter ${usedLetter}`);
  await page.waitForFunction(() => document.getElementById('app').dataset.screen === 'result');
  await shot('text-03-result');

  const s = await summary();
  log(s.lines.join(' | '));
  const chars = done.reduce((n, d) => n + d.text.length + 1, 0); // + Enter per line
  assert.equal(s.lineCount, 3);
  assert.equal(s.chars, chars);
  assert.equal(s.trials, chars, 'one attempt per position');
  assert.equal(s.clean, chars - 3, 'three positions had a wrong first key');
  assert.ok(Math.abs(s.accuracy - s.clean / s.trials) < 1e-12);
  assert.ok(Math.abs(s.wpm - (s.chars / 5) / (s.typedMs / 60000)) < 1e-9);
  assert.equal(s.thumb[thumbKey].slips, 1);
  assert.equal(s.thumb[thumbKey].roll, 1);
  assert.equal(s.errors['thumb-roll'], 1);
  assert.equal(Object.values(s.errors).reduce((a, b) => a + b, 0), 3, 'errors counted once per position');
  assert.ok(s.cards.some((c) => c.title === 'Thumb keys' && c.lines.some((l) => l.includes(`rolled into ${hasSpace ? 'NAV' : 'SYM'}`))));
  assert.ok(s.cards.some((c) => c.title === 'Slowest transitions'));
  assert.equal(s.missed.length, 2);
  const resultText = await page.evaluate(() => document.querySelector('.result').innerText);
  assert.match(resultText, /wpm net over 3 lines/);
  assert.match(resultText, /Thumb keys/);

  const st = await page.evaluate((n0) => {
    const S = window.trainer.state;
    const fresh = S.trials.slice(n0);
    const items = Object.fromEntries(Object.entries(S.items).map(([k, v]) => [k, { n: v.n, flowN: v.flowN, rxN: v.rxN }]));
    return { flowN: S.base.flowN, fresh, items, bigrams: Object.keys(S.bigrams).length };
  }, before.trials);
  const misses = st.fresh.filter((t) => t[2] === 0 && t[5]);
  log('flow baseline', before.flowN, '->', st.flowN, '| trials', st.fresh.length, '| misses', misses.map((m) => `${m[1]}<-${m[5]}`).join(' '), '| bigrams', st.bigrams);
  assert.ok(st.flowN > before.flowN + 20, 'the running-text baseline grew');
  assert.ok(st.fresh.every((t) => t[4] === 'f'), 'every observation is a flow observation');
  assert.equal(misses.length, 2, 'two wrong keys on scored characters, each recorded once');
  const symMiss = misses.find((m) => m[1].startsWith('sym:') || m[1].startsWith('punct:'));
  assert.ok(symMiss && symMiss[5] === symbolSlip, 'the symbol slip was recorded with what arrived');
  assert.ok(misses.some((m) => m[1].startsWith('letters:')), 'the letter slip was recorded');
  assert.ok(Object.entries(st.items).some(([k, v]) => k.startsWith('letters:') && v.flowN > 0), 'letters timed in flow');
  assert.ok(Object.entries(st.items).some(([k, v]) => (k.startsWith('sym:') || k.startsWith('punct:')) && v.flowN > 0), 'symbols timed in flow');
  assert.ok(st.bigrams > 10, 'transitions recorded');
  // A miss is never followed by a second record for the same position: the scored characters of
  // the three lines account for every fresh trial.
  const scored = done.map((d) => d.text).join('').split('').filter((c) => c !== ' ' && !/[0-9]/.test(c)).length;
  assert.equal(st.fresh.length, scored, 'one observation per scored position');

  // ------------------------------------------------------------------ prose, for capitals
  // The first key of a line is never timed, so keep going until a capital inside a line is.
  const capsTimed = () => page.evaluate(() => Object.entries(window.trainer.state.items).filter(([k, v]) => k.startsWith('caps:') && v.flowN > 0).map(([k]) => k));
  for (let block = 0; block < 6 && (block === 0 || !(await capsTimed()).length); block++) {
    await page.evaluate(() => window.trainer.go('home'));
    await startText({ corpus: 'prose', minutes: 0.01 }, 'Type prose');
    await space(page);
    await page.waitForSelector('.drill.text .ch.cur');
    if (block === 0) { // a wrong key after a few correct ones: the hint and the board appear
      const text = await line();
      for (let i = 0; i < 6; i++) await pressRight();
      await pressSig(page, text[6] === 'q' ? 'w' : 'q');
      await page.waitForTimeout(80);
      await shot('text-04-prose-slip');
      const hint = await page.evaluate(() => ({ route: document.querySelector('.drill.text .route').textContent, lit: document.querySelectorAll('.drill.text .board .key.tap').length }));
      assert.ok(hint.route.length > 0 && hint.lit === 1, `route shown after a wrong key: ${JSON.stringify(hint)}`);
    }
    await typeLine();
    await page.waitForFunction(() => document.getElementById('app').dataset.screen === 'result');
  }
  const caps = await capsTimed();
  log('capitals timed in flow:', caps.join(' '));
  assert.ok(caps.length >= 1, 'capitals recorded as flow observations');

  assert.deepEqual(errors, [], 'no page errors');
  log('OK');
} finally {
  await browser.close();
}
