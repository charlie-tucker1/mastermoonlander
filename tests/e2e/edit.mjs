// End-to-end check of the text-editing drill in a real browser: every goal is reached with real
// key presses computed from el.dataset.expect, and the drill must notice each one.
//   node build.mjs && node tests/e2e/edit.mjs [screenshot-dir]
import assert from 'node:assert/strict';
import { openTrainer, screenName, space, pressSig } from './helpers.mjs';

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
    opts: { minutes: 0.5, plan: ['cursor', 'select', 'delete', 'replace', 'select'] } }));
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
  // The goal and the field show code: no joined glyphs for != or <<, in a field or outside one.
  const ligatures = await page.evaluate(() => ['.edit-view', 'textarea', '.edit-marks'].map((sel) => getComputedStyle(document.querySelector('.drill.edit ' + sel)).fontVariantLigatures));
  assert.deepEqual(ligatures, ['none', 'none', 'none'], 'no ligatures in the goal or the field');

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

  // --- A whole-line goal stopped one character short: the line break after the last line.
  // Firefox draws nothing for a selected line break, so the field marks it and the drill says it.
  // One-letter names: the drill makes no word goals from them, so every select goal is whole lines
  // and "lines 2 to 3" comes up one time in six.
  const BLOCK = 'a {\n    b;\n    c;\n}';
  await page.evaluate((text) => window.trainer.startBlock({ kind: 'edit', tag: 'free', title: 'Edit text', why: 'test',
    opts: { minutes: 20, plan: Array(80).fill('select'), passages: [text, text] } }), BLOCK);
  await space(page);
  const drill = () => page.evaluate(() => {
    const d = document.querySelector('.drill.edit');
    return { say: d.querySelector('.edit-say').textContent, goal: d.dataset.expect ? JSON.parse(d.dataset.expect) : null,
      fb: d.querySelector('.edit-feedback').textContent, fbClass: d.querySelector('.edit-feedback').className,
      note: d.querySelector('.edit-note').textContent,
      goalMarks: [...d.querySelectorAll('.edit-view .m-nl')].map((m) => m.textContent).join(''),
      fieldMarks: [...d.querySelectorAll('.edit-marks .edit-line')].map((l) => (l.querySelector('.m-nl') ? 1 : 0)).join('') };
  });
  const finished = async () => {
    await page.waitForSelector('.drill.edit .edit-feedback.good', { timeout: 3000 });
    await page.waitForFunction(() => !document.querySelector('.drill.edit .edit-feedback')?.classList.contains('good'), null, { timeout: 4000 });
  };
  let d = null;
  for (let tries = 0; tries < 80; tries++) {
    await page.waitForFunction(() => document.querySelector('.drill.edit')?.dataset.expect);
    d = await drill();
    if (/^Select lines 2 to 3 whole/.test(d.say)) break;
    await selectRange(d.goal.start, d.goal.end);
    await finished();
  }
  assert.match(d.say, /^Select lines 2 to 3 whole, with the line break after line 3 \(\u21b5\)\.$/);
  assert.deepEqual([d.goal.start, d.goal.end], [4, 18]);
  assert.equal(d.goalMarks, '\u21b5\u21b5', 'the goal marks both line breaks');
  // start of line 2, Shift+Down, Shift+End: lines 2 and 3 without the break after line 3
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+End');
  await page.waitForTimeout(80);
  d = await drill();
  let f2 = await field();
  assert.deepEqual([f2.start, f2.end], [4, 17]);
  assert.ok(d.goal, 'one character short is not the goal');
  assert.equal(d.fieldMarks, '0100', 'the field marks the one line break that is selected');
  // ... and the mark is painted where the goal paints its own: at the end of line 2, one line down
  // from the top of the pane. (A mark that exists but is hidden or misplaced helps nobody.)
  const boxes = await page.evaluate(() => {
    const d = document.querySelector('.drill.edit');
    const rel = (el, base) => { const a = el.getBoundingClientRect(); const b = base.getBoundingClientRect(); return { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height }; };
    const live = d.querySelector('.edit-marks .m-nl');
    const cs = getComputedStyle(live);
    return { field: rel(live, d.querySelector('textarea')), goal: rel(d.querySelector('.edit-view .m-nl'), d.querySelector('.edit-view')),
      shown: cs.visibility === 'visible' && cs.display !== 'none' && Number(cs.opacity) > 0, text: live.textContent };
  });
  assert.ok(boxes.shown && boxes.field.w > 4 && boxes.field.h > 4, `the mark is painted: ${JSON.stringify(boxes)}`);
  assert.ok(Math.abs(boxes.field.x - boxes.goal.x) <= 1.5 && Math.abs(boxes.field.y - boxes.goal.y) <= 1.5, `the field's mark sits where the goal's does: ${JSON.stringify(boxes)}`);
  assert.equal(d.fbClass, 'edit-feedback near');
  assert.equal(d.fb, 'Almost. Not selected yet: the line break after line 3. Shift + \u2192 takes it (hold Space + F, tap L).');
  await shot('edit-05-near-miss');
  // a stray letter (the layer thumb was not down): the text and the selection come back, and the note names the key
  await page.keyboard.press('j');
  await page.waitForTimeout(80);
  d = await drill();
  f2 = await field();
  assert.deepEqual([f2.value, f2.start, f2.end], [BLOCK, 4, 17], 'text and selection restored');
  assert.match(d.note, /^`j` was typed and taken back\. With Space held, the J key is \u2193: Space was not holding the layer when J was pressed .+ The text is locked for this goal: only moving and selecting count\.$/);
  assert.equal(d.fieldMarks, '0100');
  // a space over a selection that begins with spaces: the texts alone would read as a deletion
  await page.keyboard.press(' ');
  await page.waitForTimeout(80);
  d = await drill();
  f2 = await field();
  assert.deepEqual([f2.value, f2.start, f2.end], [BLOCK, 4, 17]);
  assert.match(d.note, /^A space was typed and taken back: Space was tapped, not held .+\(2 times in this goal\.\)$/);
  // the restored selection still moves at its end: Shift+Right takes the line break and finishes the goal
  await page.keyboard.press('Shift+ArrowRight');
  await page.waitForSelector('.drill.edit .edit-feedback.good', { timeout: 3000 });
  d = await drill();
  assert.equal(d.fieldMarks, '0110', 'both line breaks marked, as in the goal');
  assert.match(d.fb, /^Done/);
  // more presses than par: the next goal opens with the shorter route
  await page.waitForFunction(() => !document.querySelector('.drill.edit .edit-feedback')?.classList.contains('good'), null, { timeout: 4000 });
  d = await drill();
  assert.match(d.note, /^Last goal: \d+ presses\. A \d-press route \(estimate\): .+\.$/);
  log('near miss:', d.note);

  // --- selected upwards, a stray letter must not turn the selection round
  for (let tries = 0; tries < 80; tries++) {
    await page.waitForFunction(() => document.querySelector('.drill.edit')?.dataset.expect);
    d = await drill();
    if (d.goal.end - d.goal.start >= 3) break;
    await selectRange(d.goal.start, d.goal.end);
    await finished();
  }
  await toOffset(d.goal.end);
  await repeat('Shift+ArrowLeft', d.goal.end - d.goal.start - 1);
  await page.keyboard.press('q');
  await page.waitForTimeout(80);
  const dir = await page.evaluate(() => document.querySelector('.drill.edit textarea').selectionDirection);
  assert.equal(dir, 'backward', 'the restored selection keeps its direction');
  await page.keyboard.press('Shift+ArrowLeft');
  await finished();

  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('app').dataset.screen === 'result', null, { timeout: 5000 });
  await space(page);
  assert.equal(await screenName(page), 'home');

  // --- The route behind "par", pressed in THIS browser, finishes each goal in exactly that many
  // presses: the model of how the cursor moves is this browser's own. And such a run is clean.
  await page.evaluate(() => window.trainer.startBlock({ kind: 'edit', tag: 'free', title: 'Edit text', why: 'test',
    opts: { minutes: 20, plan: Array(40).fill(0).map((_, i) => (i % 2 ? 'select' : 'cursor')) } }));
  await space(page);
  const ROUTES = 24;
  let ctrl = 0;
  for (let k = 0; k < ROUTES; k++) {
    await page.waitForFunction(() => document.querySelector('.drill.edit')?.dataset.expect);
    const { route, say } = await page.evaluate(() => ({ route: document.querySelector('.drill.edit').dataset.route, say: document.querySelector('.drill.edit .edit-say').textContent }));
    const sigs = route.split(' ').filter(Boolean);
    if (sigs.some((sig) => /C-(S-)?Arrow/.test(sig))) ctrl++;
    for (const sig of sigs) await pressSig(page, sig);
    await page.waitForSelector('.drill.edit .edit-feedback.good', { timeout: 3000 }).catch(() => { throw new Error(`the route ${route} did not finish: ${say}`); });
    const fb = await page.evaluate(() => document.querySelector('.drill.edit .edit-feedback').textContent);
    assert.match(fb, new RegExp(`${sigs.length} press(es)? · par ${sigs.length} \\(estimate\\)$`), `${say} | ${route} | ${fb}`);
    await page.waitForFunction(() => !document.querySelector('.drill.edit .edit-feedback')?.classList.contains('good'), null, { timeout: 4000 });
  }
  assert.ok(ctrl >= 3, `${ctrl} of the ${ROUTES} routes used a word jump`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('app').dataset.screen === 'result', null, { timeout: 5000 });
  const best = await page.evaluate(() => document.querySelector('.result').innerText);
  assert.match(best, new RegExp(`${ROUTES} edits, .*efficiency 100%`), best.slice(0, 300));
  assert.match(best, new RegExp(`${ROUTES} of ${ROUTES} without a reversal, an undo or a locked-text edit`), 'the best routes are clean');
  assert.doesNotMatch(best, /reversal(s)? \(a move followed/);
  log('best routes:', ROUTES, 'goals,', ctrl, 'with a word jump');
  await space(page);
  assert.equal(await screenName(page), 'home');
  assert.deepEqual(errors, [], 'no page errors');
  log('OK', done.length, 'tasks:', done.join(' '));
} finally {
  await browser.close();
}
