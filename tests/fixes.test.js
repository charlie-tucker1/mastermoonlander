// One test per defect found in the review of Dec 20, so none of them comes back unnoticed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PARAMS, newState, record, recordBaseline, levelOf, need, needIsAssumed, dueItems, makeQueue, workingSet, rng,
  targetMs, coldLimitMs, promptable, baselines,
} from '../src/model.js';
import { itemById, available, deckById, NEVER_LIVE, ALL_ITEMS } from '../src/items.js';
import { planNext, stageStatus, noteStage } from '../src/session.js';
import { migrate, createStore } from '../src/store.js';
import { bestPath, describePath } from '../src/resolve.js';
import { classify, advise } from '../src/diagnose.js';
import '../src/drills/all.js';

const DAY = 86400e3;
const T0 = new Date(2026, 11, 21, 9, 0, 0).getTime();
const PAGE = { fullscreen: false, keyboardLock: false, canLock: true, hid: false };
function withBaseline() {
  const s = newState();
  for (let i = 0; i < 12; i++) recordBaseline(s, 'rx', 500, PARAMS, T0);
  for (let i = 0; i < 40; i++) recordBaseline(s, 'flow', 200);
  return s;
}

test('keys pressed in the editing drill give a time but never count as right answers', () => {
  const s = withBaseline();
  const up = itemById('nav:ArrowUp');
  for (let i = 0; i < 40; i++) record(s, up, { ok: true, ms: 120, mode: 'flow' }, T0 + i * 200);
  assert.equal(levelOf(s, up, T0 + DAY), 0, 'never prompted: still new');
  assert.equal(s.items[up.id].n, 0);
  assert.equal(s.items[up.id].win.length, 0);
  assert.equal(s.items[up.id].flowN, 40, 'the times are kept');
  assert.equal(dueItems(s, [up], T0 + DAY).length, 0, 'and it is not due for a cold check');
  assert.deepEqual(workingSet(s, [up], T0, PARAMS).introduced.map((d) => d.id), [up.id], 'it is still introduced with its keys shown');
  // a symbol IS scored in running text, where a wrong key can be seen
  const paren = itemById('sym:(');
  record(s, paren, { ok: false, got: '9', mode: 'flow' }, T0);
  assert.deepEqual(s.items[paren.id].win, [0]);
});

test('an introduction with the keys shown is neither a recall nor a miss', () => {
  const s = withBaseline();
  const def = itemById('nav:Home');
  let now = T0;
  record(s, def, { ok: true, ms: 1500, mode: 'rx', hinted: true, intro: true }, (now += 2000));
  record(s, def, { ok: true, ms: 1500, mode: 'rx', hinted: true, intro: true }, (now += 2000));
  assert.equal(levelOf(s, def, now), 1);
  assert.deepEqual(s.items[def.id].win, []);
  for (let i = 0; i < 4; i++) record(s, def, { ok: true, ms: 900, mode: 'rx' }, (now += 2000));
  assert.equal(levelOf(s, def, now), 1, 'four unaided: one short of the five that level 2 looks at');
  record(s, def, { ok: true, ms: 900, mode: 'rx' }, (now += 2000));
  assert.equal(levelOf(s, def, now), 2);
  for (let i = 0; i < 7; i++) record(s, def, { ok: true, ms: 900, mode: 'rx' }, (now += 2000));
  assert.equal(levelOf(s, def, now), 3, 'twelve unaided tries, all right: accurate, as the README says');
  // a hint that appeared because of hesitation still counts as a miss
  record(s, def, { ok: true, ms: 3000, mode: 'rx', hinted: true }, (now += 2000));
  assert.equal(s.items[def.id].win.at(-1), 0);
});

test('retained is lost when a later cold check fails, and earned again by two new passes', () => {
  const s = withBaseline();
  const def = itemById('nav:End');
  let now = T0;
  for (let i = 0; i < 20; i++) record(s, def, { ok: true, ms: 450, mode: 'rx' }, (now += 2000));
  record(s, def, { ok: true, ms: 500, mode: 'cold' }, T0 + DAY);
  record(s, def, { ok: true, ms: 500, mode: 'cold' }, T0 + 2 * DAY);
  assert.equal(levelOf(s, def, T0 + 2 * DAY), 5);
  record(s, def, { ok: false, got: 'Home', mode: 'cold' }, T0 + 5 * DAY);
  for (let i = 0; i < 20; i++) record(s, def, { ok: true, ms: 450, mode: 'rx' }, T0 + 5 * DAY + i * 2000);
  assert.equal(levelOf(s, def, T0 + 5 * DAY + 60000), 4, 'fluent in practice, but the last cold check failed');
  record(s, def, { ok: true, ms: 500, mode: 'cold' }, T0 + 6 * DAY);
  assert.equal(levelOf(s, def, T0 + 6 * DAY), 4, 'one pass since the failure is not enough');
  record(s, def, { ok: true, ms: 500, mode: 'cold' }, T0 + 7 * DAY);
  assert.equal(levelOf(s, def, T0 + 7 * DAY), 5);
});

test('a cold check that is right but over the limit is reported as slow, with the limit known', () => {
  const s = withBaseline();
  const def = itemById('nav:ArrowLeft');
  record(s, def, { ok: true, ms: 700, mode: 'rx' }, T0);
  assert.equal(Math.round(coldLimitMs(s, def)), Math.round(targetMs(s, def, 'rx') * 2));
  assert.equal(record(s, def, { ok: true, ms: coldLimitMs(s, def) + 50, mode: 'cold' }, T0 + DAY).coldResult, 'slow');
  assert.equal(record(s, def, { ok: false, got: 'h', mode: 'cold' }, T0 + 2 * DAY).coldResult, 'fail');
  assert.equal(record(s, def, { ok: true, ms: 600, mode: 'cold' }, T0 + 3 * DAY).coldResult, 'pass');
});

test('the queue gives a slow item one extra ask per block, not one after every answer', () => {
  const s = withBaseline();
  const defs = deckById('nav').items.slice(0, 5);
  let now = T0;
  for (const d of defs) for (let i = 0; i < 6; i++) record(s, d, { ok: true, ms: 2000, mode: 'rx' }, (now += 1000));
  const q = makeQueue(s, defs, { now: () => now, rand: rng(4), length: 40 });
  const seen = [];
  let guard = 0;
  while (!q.done() && guard++ < 200) {
    const def = q.next();
    seen.push(def.id);
    record(s, def, { ok: true, ms: 2000, mode: 'rx' }, (now += 2400));
    q.report(def, { ok: true, ms: 2000 }); // every answer is right and slow
  }
  assert.equal(seen.length, 40, 'the block ends at its planned length');
  const counts = defs.map((d) => seen.filter((id) => id === d.id).length);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 8, `spread across the items: ${counts}`);
});

test('an item that is always wrong cannot keep a block open for ever; a dropped item is gone', () => {
  const s = withBaseline();
  const defs = deckById('nav').items.slice(0, 4);
  let now = T0;
  const q = makeQueue(s, defs, { now: () => now, rand: rng(9), length: 20 });
  let n = 0;
  while (!q.done() && n++ < 500) {
    const def = q.next();
    const ok = def !== defs[0];
    record(s, def, ok ? { ok: true, ms: 600, mode: 'rx' } : { ok: false, got: 'x', mode: 'rx' }, (now += 1500));
    q.report(def, { ok, ms: 600 });
  }
  assert.ok(n <= 20 + 12 + 1, `ended after ${n} prompts`);
  // drop(): the item is not served again, and an emptied queue is done
  const q2 = makeQueue(s, defs, { now: () => now, rand: rng(2), length: 30, grow: true });
  q2.next();
  for (const d of defs.slice(1)) q2.drop(d);
  for (let i = 0; i < 6; i++) { const d = q2.next(); assert.equal(d.id, defs[0].id); q2.report(d, { ok: true, ms: 500 }); }
  q2.drop(defs[0]);
  assert.equal(q2.next(), null);
  assert.ok(q2.done());
});

test('only promptable, prompted items not practised today are due for a cold check', () => {
  const s = withBaseline();
  const mouse = ALL_ITEMS.filter((d) => d.deck === 'mouse');
  assert.ok(mouse.length >= 4 && mouse.every((d) => !promptable(d)));
  for (const d of mouse) record(s, d, { ok: true, ms: 900, mode: 'flow' }, T0);
  const capE = itemById('caps:E');
  record(s, capE, { ok: true, ms: 300, mode: 'flow' }, T0); // met only in running text
  const left = itemById('nav:ArrowLeft');
  record(s, left, { ok: true, ms: 700, mode: 'rx' }, T0);
  const all = [...mouse, capE, left];
  assert.deepEqual(dueItems(s, all, T0 + DAY).map((d) => d.id), [left.id]);
  record(s, left, { ok: true, ms: 700, mode: 'rx' }, T0 + DAY + 1000); // practised today, before the check
  assert.deepEqual(dueItems(s, all, T0 + DAY + 2000), [], 'a check now would not be cold');
  assert.deepEqual(dueItems(s, all, T0 + 2 * DAY).map((d) => d.id), [left.id]);
  // and the session plan never puts a mouse item in the cold check
  const done = [{ tag: 'baseline', summary: {} }];
  const block = planNext({ state: s, caps: PAGE, now: T0 + 2 * DAY, rand: rng(1), done, registry: { react: true } });
  assert.equal(block.tag, 'cold');
  assert.ok(block.opts.defs.every(promptable));
});

test('going fullscreen cannot un-pass a stage, and a stage once opened stays open', () => {
  const s = withBaseline();
  const pageItems = deckById('nav').items.filter((d) => d.needs === 'page');
  let now = T0;
  for (const d of pageItems) for (let i = 0; i < 14; i++) record(s, d, { ok: true, ms: 500, mode: 'rx' }, (now += 500));
  const windowed = stageStatus(s, PAGE, now);
  const full = stageStatus(s, { ...PAGE, fullscreen: true, keyboardLock: true }, now);
  assert.ok(windowed.rows[0].passed);
  assert.ok(full.rows[0].passed, 'the tab-switching items that fullscreen adds are not counted until they are started');
  assert.equal(full.current.n, 2);
  assert.ok(full.rows[0].defs.length > windowed.rows[0].defs.length, 'but they are offered for practice');
  assert.ok(noteStage(s, PAGE, now));
  assert.equal(s.settings.stageOpened, 2);
  // a bad day on stage 1 does not send the session back
  for (const d of pageItems.slice(0, 12)) for (let i = 0; i < 6; i++) record(s, d, { ok: false, got: 'x', mode: 'rx' }, (now += 500));
  const after = stageStatus(s, PAGE, now);
  assert.equal(after.rows[0].passed, false);
  assert.equal(after.current.n, 2);
  // pinning a stage in Setup still wins
  s.settings.stage = 1;
  assert.equal(stageStatus(s, PAGE, now).current.n, 1);
});

test('the letter baseline is measured again after a week', () => {
  const s = withBaseline();
  const plan = (now) => planNext({ state: s, caps: PAGE, now, rand: rng(1), done: [], registry: { react: true } });
  assert.notEqual(plan(T0 + DAY).tag, 'baseline');
  const again = plan(T0 + 8 * DAY);
  assert.equal(again.tag, 'baseline');
  assert.equal(again.opts.defs.length, 6);
  recordBaseline(s, 'rx', 400, PARAMS, T0 + 8 * DAY);
  assert.notEqual(plan(T0 + 9 * DAY).tag, 'baseline');
  assert.equal(baselines(s).measuredAt, T0 + 8 * DAY);
});

test('a mode that has not been timed borrows the timed one instead of being assumed slow', () => {
  const s = withBaseline();
  const cap = itemById('caps:E'); // scored when prompted and in running text
  let now = T0;
  assert.ok(needIsAssumed(s, cap));
  for (let i = 0; i < 20; i++) record(s, cap, { ok: true, ms: 300, mode: 'rx' }, (now += 1000));
  assert.ok(need(s, cap) < 0.05, `need ${need(s, cap)}`);
  assert.equal(needIsAssumed(s, cap), false);
  assert.equal(levelOf(s, cap, now), 4, 'fluent on the mode that has been measured');
  for (let i = 0; i < 8; i++) record(s, cap, { ok: true, ms: 900, mode: 'flow' }, (now += 1000));
  assert.equal(levelOf(s, cap, now), 3, 'slow in running text once that has been measured');
  assert.ok(need(s, cap) > 1);
});

test('a damaged record is repaired on load, and cannot be imported into a broken page', () => {
  const m = migrate({ v: 1, items: { 'nav:Home': { n: 3 }, 'sym:(': 'oops', 'nav:End': { n: 2, win: 'x', cold: [[1, 2]], conf: [] } }, trials: [[1, 'a', 1], 'bad', null], base: null, days: [] });
  for (const d of ALL_ITEMS) levelOf(m, d, T0); // must not throw
  assert.deepEqual(m.items['nav:Home'].win, []);
  assert.equal(m.items['nav:Home'].pn, 3);
  assert.deepEqual(m.items['nav:End'].cold, []);
  assert.deepEqual(m.items['nav:End'].conf, {});
  assert.equal(m.trials.length, 1);
  record(m, itemById('nav:Home'), { ok: true, ms: 500, mode: 'rx' }, T0); // and it can be written to
  const mem = new Map();
  const store = createStore({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) });
  assert.throws(() => store.importText('{"v":1,"items":[]}'), /not a trainer export/);
});

test('shortcuts the system would act on are never asked for live', () => {
  for (const sig of ['A-F4', 'M-l']) assert.ok(NEVER_LIVE.has(sig));
  const everything = { fullscreen: true, keyboardLock: true, canLock: true, hid: true };
  assert.equal(available(itemById('sys:A-F4'), everything), false);
  const live = ALL_ITEMS.filter((d) => available(d, everything));
  assert.ok(live.every((d) => (d.steps ?? [d.sig]).every((s) => !NEVER_LIVE.has(s))));
  assert.ok(live.length > 400);
});

test('routes: the lock key for Win+L, and keypad keys never used for a shortcut', () => {
  assert.equal(describePath(bestPath('M-l')), 'tap lock screen');
  assert.equal(describePath(bestPath('+', 'NUM')), 'hold Bksp, tap P', 'typing a plus on the numpad is fine');
  assert.equal(describePath(bestPath('A-+')), 'hold S + F, tap =', 'but Alt+plus is Alt+Shift+=, not Alt+keypad-plus');
  assert.ok(![44, 48].includes(bestPath('A-+', 'NUM').tap), 'even when the NUM layer is asked for');
  assert.ok(![44, 48].includes(bestPath('C-*').tap));
});

test('advice needs a slip to repeat, and never lists more than one change', () => {
  assert.deepEqual(advise({ 'letter-as-mod': 1 }, 12), [], 'one slip in a short block is not advice');
  assert.deepEqual(advise({ 'thumb-roll': 2, 'layer-miss': 2, pair: 2 }, 24), []);
  const tips = advise({ 'letter-as-mod': 3, 'mod-as-letter': 5, 'layer-miss': 4 }, 90);
  assert.equal(tips.length, 1);
  assert.equal(tips[0].cls, 'mod-as-letter');
  assert.match(tips[0].text, /250 to 220/);
  for (const cls of ['layer-miss', 'pair', 'direction', 'neighbour', 'thumb-roll', 'mod-missing']) {
    const [tip] = advise({ [cls]: 9 }, 60);
    assert.ok(tip && !/Oryx|tapping term|Tap flow/.test(tip.text), `${cls} gives technique advice, not a settings change`);
  }
  assert.doesNotMatch(advise({ pair: 9 }, 60)[0].text, /thumb side|pairs drill/);
});

test('slips are named for what the evidence shows', () => {
  const cls = (e, g, l) => classify(e, g, l).cls;
  assert.equal(cls('C-c', 'd', 'BASE'), 'mod-as-letter', 'the same-hand chord the cheat sheet warns about');
  assert.match(classify('C-c', 'd', 'BASE').detail, /opposite/);
  assert.equal(cls('C-ArrowRight', 'd', 'NAV'), 'layer-miss', 'a NAV modifier typed as its letter: the layer was off');
  assert.equal(cls('C-c', 'c', 'NAV'), 'layer-miss', 'NAV copy without the layer');
  assert.equal(cls('C-c', 'c', 'BASE'), 'mod-missing');
  assert.equal(cls('M-ArrowLeft', 'h', 'SYS'), 'layer-miss');
  assert.equal(cls('Enter', '.', 'NUM'), 'other', 'an operator the numpad itself has is not an Enter-into-SYM roll');
  assert.equal(cls('Enter', '(', null), 'thumb-roll');
  assert.equal(cls('Space', 'Backspace'), 'neighbour', 'the thumb key next to Space');
  assert.equal(cls('Space', 'ArrowLeft'), 'thumb-roll');
  assert.equal(cls('7', '8', 'NUM'), 'neighbour', 'a digit for a digit is not a missed layer');
  assert.equal(cls('7', 'u', 'NUM'), 'layer-miss');
  assert.equal(cls('f', 'O'), 'letter-as-mod', 'f held into the next letter acts as Shift');
});
