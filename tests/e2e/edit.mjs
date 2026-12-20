// End-to-end check of the text-editing drill in a real browser: every goal is reached with real
// key presses computed from el.dataset.expect, and the drill must notice each one.
//   node build.mjs && node tests/e2e/edit.mjs [screenshot-dir]
import assert from 'node:assert/strict';
import { openTrainer, screenName, space } from './helpers.mjs';

const shots = process.argv[2] ?? null;
const { browser, page, errors } = await openTrainer();
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const log = (...a) => console.log(...a);

const field = () => page.evaluate(() => {
  const ta = document.querySelector('.drill.edit textarea');
  return { start: ta.selectionStart, end: ta.selectionEnd, value: ta.value, focused: document.activeElement === ta };
});
const expectNow = () => page.evaluate(() => document.querySelector('.drill.edit')?.dataset.expect ?? null);
const repeat = async (key, n) => { for (let i = 0; i < n; i++) await page.keyboard.press(key); };
const toOffset = async (n) => { await page.keyboard.press('Control+Home'); await repeat('ArrowRight', n); };
const selectRange = async (s, e) => { await toOffset(s); await repeat('Shift+ArrowRight', e - s); };

try {
  await page.evaluate(() => window.trainer.startBlock({ kind: 'edit', tag: 'free', title: 'Edit text', why: 'test',
    opts: { minutes: 0.2, plan: ['cursor', 'select', 'delete', 'replace', 'select'] } }));
  assert.equal(await screenName(page), 'run');
  await page.waitForTimeout(200);
  await shot('edit-01-intro');
  const intro = await page.evaluate(() => document.querySelector('.drill.edit').innerText);
  assert.match(intro, /clicks in the text field do not move the cursor/i);
  assert.match(intro, /estimate/);
  assert.equal(await expectNow(), null, 'nothing expected before Space');

  await space(page);
  await page.waitForFunction(() => document.querySelector('.drill.edit')?.dataset.expect);
  let f = await field();
  assert.ok(f.focused, 'the field has focus after Space');
  // The Space that starts the drill must not land in the field.
  const viewText = await page.evaluate(() => [...document.querySelectorAll('.drill.edit .edit-view .edit-line')].map((l) => l.textContent).join('\n'));
  assert.equal(f.value, viewText, 'the field holds the goal text');
  assert.equal(await page.evaluate(() => document.querySelector('.drill.edit .edit-note').textContent), '', 'no locked-text edit');

  // A click in the field must not move the caret, and focus stays in the field.
  const box = await page.locator('.drill.edit textarea').boundingBox();
  const before = await field();
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.5);
  await page.mouse.click(box.x + 30, box.y + 12);
  await page.waitForTimeout(50);
  const after = await field();
  assert.deepEqual([after.start, after.end, after.value], [before.start, before.end, before.value], 'a click did not move the caret');
  assert.ok(after.focused, 'focus stayed in the field');
  // A click elsewhere on the page gives focus back to the field.
  await page.mouse.click(40, box.y + box.height + 120);
  await page.waitForTimeout(80);
  assert.ok((await field()).focused, 'focus returns to the field');

  const done = [];
  let n = 0;
  while ((await screenName(page)) === 'run' && n < 40) {
    const raw = await expectNow();
    if (!raw) { await page.waitForTimeout(40); continue; }
    const goal = JSON.parse(raw);
    n++;
    if (goal.kind === 'cursor') {
      if (!done.includes('cursor')) await shot('edit-02-cursor');
      await toOffset(goal.start);
    } else if (goal.kind === 'select') {
      await selectRange(goal.start, goal.end);
    } else if (goal.kind === 'delete') {
      await toOffset(goal.start);
      await repeat('Delete', goal.end - goal.start);
    } else if (goal.kind === 'replace') {
      if (!done.includes('replace')) await shot('edit-03-replace-before');
      await selectRange(goal.start, goal.end);
      await page.keyboard.type(goal.text, { delay: 15 });
    } else if (goal.kind === 'move') {
      const want = await page.evaluate(() => {
        const ta = document.querySelector('.drill.edit textarea');
        const g = JSON.parse(document.querySelector('.drill.edit').dataset.expect);
        const cut = ta.value.slice(g.start, g.end);
        const rest = ta.value.slice(0, g.start) + ta.value.slice(g.end);
        const at = g.to > g.start ? g.to - cut.length : g.to;
        return { cut, at };
      });
      await selectRange(goal.start, goal.end);
      await page.keyboard.press('Control+x');
      await toOffset(want.at);
      await page.keyboard.press('Control+v');
      await page.waitForTimeout(60);
      // Headless clipboards differ: if the paste did not land, type the cut text instead.
      if ((await expectNow()) === raw && (await page.$('.drill.edit .edit-feedback.good')) == null) {
        const now = await field();
        if (!now.value.includes(want.cut) || now.value.length < want.cut.length) {
          await toOffset(want.at);
          await page.keyboard.type(want.cut);
        }
      }
    }
    // The drill must say the goal was reached.
    await page.waitForSelector('.drill.edit .edit-feedback.good', { timeout: 3000 });
    const fb = await page.evaluate(() => document.querySelector('.drill.edit .edit-feedback').textContent);
    assert.match(fb, /^Done/);
    if (goal.kind === 'cursor' || goal.kind === 'select') assert.match(fb, /par \d+ \(estimate\)/);
    else assert.doesNotMatch(fb, /par/);
    done.push(goal.kind);
    log('done', goal.kind, '·', fb);
    await page.waitForFunction((r) => document.querySelector('.drill.edit')?.dataset.expect !== r || document.getElementById('app').dataset.screen !== 'run', raw, { timeout: 4000 });
  }
  for (const k of ['cursor', 'select', 'delete', 'replace']) assert.ok(done.includes(k), `a ${k} task was completed`);

  await page.waitForFunction(() => document.getElementById('app').dataset.screen === 'result', null, { timeout: 15000 });
  await shot('edit-04-result');
  const result = await page.evaluate(() => document.querySelector('.result').innerText);
  log(result.split('\n').filter(Boolean).slice(0, 16).join(' | '));
  assert.match(result, new RegExp(`${done.length} edits, median [0-9.]+ (ms|s) from the first key, efficiency \\d+%`));
  assert.match(result, /without a reversal, an undo or a locked-text edit/);
  assert.match(result, /Keys that would have helped/);
  assert.match(result, /was not used; on \d+ of the \d+ cursor and select goals it would have cut the estimated best route by \d+ press/);
  assert.match(result, /hold Space/, 'the route of the helpful key is named');

  const st = await page.evaluate(() => {
    const s = window.trainer.state;
    const nav = Object.fromEntries(Object.entries(s.items).filter(([k]) => k.startsWith('nav:')).map(([k, v]) => [k, { n: v.n, flowN: v.flowN }]));
    const flowTrials = s.trials.filter(([, id, , , mode]) => id.startsWith('nav:') && mode === 'f').length;
    const timed = s.trials.filter(([, id, , ms, mode]) => id.startsWith('nav:') && mode === 'f' && ms > 0).length;
    const bigrams = Object.keys(s.bigrams).filter((k) => k.startsWith('nav:ArrowRight')).length;
    const byId = {};
    for (const [, id] of s.trials) byId[id] = (byId[id] ?? 0) + 1;
    return { nav, flowTrials, timed, bigrams, byId };
  });
  const trialsById = st.byId;
  log('nav items', JSON.stringify(st.nav), 'flow trials', st.flowTrials, 'timed', st.timed, 'bigrams', st.bigrams);
  assert.ok(st.nav['nav:ArrowRight']?.flowN > 5, 'ArrowRight has timed flow observations');
  // Presses in this drill cannot be judged right or wrong, so they are logged (and timed) but do
  // not count as attempts: n stays 0 until the item is prompted in a recall drill.
  const logged = (id) => trialsById[id] ?? 0;
  assert.ok(logged('nav:C-Home') >= 4, 'Ctrl+Home logged');
  assert.ok(st.nav['nav:S-ArrowRight']?.flowN > 0, 'Shift+ArrowRight timed');
  assert.ok(logged('nav:Delete') > 0, 'Delete logged');
  assert.ok(Object.values(st.nav).every((v) => v.n === 0), 'none of it counts as a right answer');
  assert.ok(st.flowTrials > st.timed, 'the first key of each task has no time');
  assert.ok(st.bigrams > 0, 'transitions recorded');

  await space(page);
  assert.equal(await screenName(page), 'home');
  assert.deepEqual(errors, [], 'no page errors');
  log('OK', done.length, 'tasks:', done.join(' '));
} finally {
  await browser.close();
}
