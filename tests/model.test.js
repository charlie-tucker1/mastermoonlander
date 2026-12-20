import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PARAMS, newState, record, recordBaseline, baselines, targetMs, levelOf, need, priority, dueItems, dayOf,
  makeQueue, workingSet, rng, windowAccuracy, latencyMs, recordBigram, slowTransitions, confusions, costBreakdown,
} from '../src/model.js';
import { DECKS, deckById, itemById, ALL_ITEMS, available } from '../src/items.js';
import { planNext, stageStatus, noteStage } from '../src/session.js';
import { createStore, migrate } from '../src/store.js';

const DAY = 86400e3;
const T0 = new Date(2026, 11, 21, 9, 0, 0).getTime(); // 9 AM local
const nav = (sig) => itemById('nav:' + sig);
const CAPS_ALL = { fullscreen: true, keyboardLock: true, canLock: true, hid: true };
const CAPS_PAGE = { fullscreen: false, keyboardLock: false, hid: false };

function withBaseline() {
  const s = newState();
  for (let i = 0; i < 12; i++) recordBaseline(s, 'rx', 500);
  for (let i = 0; i < 40; i++) recordBaseline(s, 'flow', 200);
  return s;
}

test('the practice day rolls over at 4 AM', () => {
  const d = (h, m = 0) => dayOf(new Date(2026, 11, 21, h, m).getTime());
  assert.equal(d(3, 59), '2026-12-20');
  assert.equal(d(4, 0), '2026-12-21');
  assert.equal(d(23, 59), '2026-12-21');
});

test('baselines are measured, and targets are multiples of them', () => {
  const s = withBaseline();
  const b = baselines(s);
  assert.ok(Math.abs(b.rx - 500) < 1 && Math.abs(b.flow - 200) < 1);
  assert.ok(b.measured && b.flowMeasured);
  const left = nav('ArrowLeft');       // layer
  const word = nav('C-ArrowRight');    // layer + one modifier
  const sel = nav('C-S-ArrowLeft');    // layer + two modifiers
  assert.ok(targetMs(s, left, 'rx') < targetMs(s, word, 'rx'));
  assert.ok(targetMs(s, word, 'rx') < targetMs(s, sel, 'rx'));
  assert.ok(Math.abs(targetMs(s, left, 'rx') - 650) < 2);
  // a faster typist gets tighter targets
  const fast = newState();
  for (let i = 0; i < 12; i++) recordBaseline(fast, 'rx', 350);
  assert.ok(targetMs(fast, left, 'rx') < targetMs(s, left, 'rx'));
});

test('levels are earned in order and need unaided accuracy, then speed, then later days', () => {
  const s = withBaseline();
  const def = nav('ArrowLeft');
  let now = T0;
  const go = (obs) => record(s, def, { mode: 'rx', ...obs }, (now += 3000));
  assert.equal(levelOf(s, def, now), 0);
  go({ ok: true, ms: 900, hinted: true });
  assert.equal(levelOf(s, def, now), 1, 'a hinted answer only introduces the item');
  for (let i = 0; i < 4; i++) go({ ok: true, ms: 1500 });
  assert.equal(levelOf(s, def, now), 2, 'four of the last five unaided: recalled');
  for (let i = 0; i < 20; i++) go({ ok: true, ms: 1500 });
  assert.equal(levelOf(s, def, now), 3, 'accurate but slow');
  assert.equal(windowAccuracy(s.items[def.id]).acc, 1);
  for (let i = 0; i < 25; i++) go({ ok: true, ms: 450 });
  assert.equal(levelOf(s, def, now), 4, 'accurate and under target: fluent');
  assert.ok(latencyMs(s.items[def.id], 'rx') < targetMs(s, def, 'rx'));
  // one slip in the window drops it below "accurate" until the window recovers
  go({ ok: false, got: 'ArrowDown', cls: 'direction' });
  go({ ok: false, got: 'ArrowDown', cls: 'direction' });
  assert.ok(levelOf(s, def, now) < 3);
  for (let i = 0; i < 20; i++) go({ ok: true, ms: 450 });
  assert.equal(levelOf(s, def, now), 4);
  // retained needs passes on two later days
  now = T0 + DAY + 1000;
  assert.equal(dueItems(s, [def], now).length, 1);
  assert.equal(record(s, def, { ok: true, ms: 600, mode: 'cold' }, now).coldResult, 'pass');
  assert.equal(levelOf(s, def, now), 4);
  assert.equal(dueItems(s, [def], now).length, 0, 'not due again the same day');
  now = T0 + 2 * DAY;
  assert.equal(dueItems(s, [def], now).length, 1, 'first pass: due one day later');
  record(s, def, { ok: true, ms: 600, mode: 'cold' }, now);
  assert.equal(levelOf(s, def, now), 5);
  assert.equal(dueItems(s, [def], now + 2 * DAY).length, 0, 'second pass: three days until the next check');
  assert.equal(dueItems(s, [def], now + 3 * DAY).length, 1);
});

test('a failed or slow cold check sends the item back down the ladder', () => {
  const s = withBaseline();
  const def = nav('Home');
  let now = T0;
  for (let i = 0; i < 20; i++) record(s, def, { ok: true, ms: 500, mode: 'rx' }, (now += 2000));
  record(s, def, { ok: true, ms: 500, mode: 'cold' }, T0 + DAY);
  record(s, def, { ok: true, ms: 500, mode: 'cold' }, T0 + 2 * DAY);
  assert.equal(s.items[def.id].box, 2);
  const slow = record(s, def, { ok: true, ms: 5000, mode: 'cold' }, T0 + 5 * DAY);
  assert.equal(slow.coldResult, 'slow', 'right but far too slow is not a pass');
  assert.equal(s.items[def.id].box, 1);
  assert.equal(dueItems(s, [def], T0 + 6 * DAY).length, 1, 'a failed check is due again the next day');
});

test('what to practise: weak before strong, frequent before rare, due before not', () => {
  const s = withBaseline();
  const strong = nav('ArrowLeft');
  const slow = nav('ArrowRight');
  const sloppy = nav('ArrowUp');
  let now = T0;
  for (let i = 0; i < 20; i++) {
    record(s, strong, { ok: true, ms: 450, mode: 'rx' }, (now += 1000));
    record(s, slow, { ok: true, ms: 1600, mode: 'rx' }, (now += 1000));
    record(s, sloppy, i % 3 === 0 ? { ok: false, got: 'ArrowDown', mode: 'rx' } : { ok: true, ms: 450, mode: 'rx' }, (now += 1000));
  }
  assert.ok(need(s, strong) < 0.05);
  assert.ok(priority(s, slow, now) > priority(s, strong, now) * 5);
  assert.ok(priority(s, sloppy, now) > priority(s, strong, now) * 5);
  // an unseen item outranks a mastered one
  assert.ok(priority(s, nav('End'), now) > priority(s, strong, now));
  // same need, higher real-world weight -> higher priority
  const comma = itemById('punct:,');
  const tilde = itemById('sym:~');
  assert.ok(priority(s, comma, now) > priority(s, tilde, now));
  // being due raises priority
  assert.ok(priority(s, strong, now + 2 * DAY) > priority(s, strong, now));
  const rows = costBreakdown(s, [strong, slow, sloppy], now);
  assert.equal(rows[rows.length - 1].def.id, strong.id);
  assert.ok(Math.abs(rows.reduce((t, r) => t + r.share, 0) - 1) < 1e-9);
});

test('the queue re-asks a miss until it is right twice, and never repeats back to back', () => {
  const s = withBaseline();
  const defs = deckById('nav').items.slice(0, 6);
  const rand = rng(7);
  let now = T0;
  const q = makeQueue(s, defs, { now: () => now, rand, length: 30 });
  const order = [];
  const missed = defs[2];
  let missedOnce = false;
  let guard = 0;
  while (!q.done() && guard++ < 200) {
    const def = q.next();
    order.push(def.id);
    const ok = !(def === missed && !missedOnce);
    if (!ok) missedOnce = true;
    record(s, def, ok ? { ok: true, ms: 500, mode: 'rx' } : { ok: false, got: 'x', mode: 'rx' }, (now += 1500));
    q.report(def, { ok, ms: 500 });
  }
  assert.ok(guard < 200, 'the queue ends');
  assert.ok(order.length >= 30 && order.length <= 40);
  for (let i = 1; i < order.length; i++) assert.notEqual(order[i], order[i - 1]);
  const first = order.indexOf(missed.id);
  const again = order.slice(first + 1, first + 7).filter((id) => id === missed.id).length;
  assert.ok(again >= 1, 'the missed item comes back within a few prompts');
  assert.ok(order.slice(first + 1).filter((id) => id === missed.id).length >= 2);
});

test('new items join the working set as old ones settle', () => {
  const s = withBaseline();
  const defs = deckById('nav').items;
  let now = T0;
  let ws = workingSet(s, defs, now, PARAMS, { maxNew: 10 });
  assert.equal(ws.active.length, PARAMS.workingSet);
  assert.deepEqual(ws.active.map((d) => d.id), defs.slice(0, 4).map((d) => d.id), 'deck order: most useful first');
  for (const d of ws.active) record(s, d, { ok: true, ms: 800, mode: 'rx', hinted: true }, (now += 1000));
  ws = workingSet(s, defs, now, PARAMS, { maxNew: 10 });
  assert.equal(ws.active.length, 4, 'four unsettled items: nothing new yet');
  for (let i = 0; i < 5; i++) record(s, defs[0], { ok: true, ms: 800, mode: 'rx' }, (now += 1000));
  ws = workingSet(s, defs, now, PARAMS, { maxNew: 10 });
  assert.equal(ws.active.length, 5, 'one settled: one new item enters');
  assert.equal(ws.introduced[0].id, defs[4].id);
});

// ---- simulated learners, to check that the whole loop converges and tells learners apart.
// The learner's times are in milliseconds of its own (a multiple of ITS letter time, not of the
// model's targets), it forgets a little overnight, and each stage's in-context drill is stood in
// for by flow observations of the kind the real drills record.
const LETTER_MS = 450;
const HARD = { letter: 1, punct: 1.05, shift: 1.15, layer: 1.15, layerMod: 1.3, layerMod2: 1.5, chord: 1.2, chord2: 1.4, combo: 1.2 };

function makeLearner({ ceiling = 1, forget = 0.12 } = {}) {
  // ceiling: how close to its best the learner ever gets (1 = typical; 1.6 = accurate but slow).
  const lastDay = new Map();
  return (def, r, rand, day) => {
    if (def.cls === 'letter') return { ok: true, ms: LETTER_MS * (0.9 + rand() * 0.2) };
    const hard = HARD[def.cls] ?? 1.2;
    const firstToday = lastDay.get(def.id) !== day;
    lastDay.set(def.id, day);
    const overnight = firstToday && r > 0 ? 1 + forget * 3 * Math.pow(r + 1, -0.5) : 1;
    const ms = LETTER_MS * hard * ceiling * (0.85 + 2.6 * Math.pow(r + 1, -0.8)) * (0.9 + rand() * 0.2) * overnight;
    const pErr = Math.min(0.45, 0.4 * hard * Math.pow(r + 1, -0.8)) + 0.01 + (firstToday && r > 0 ? forget * Math.pow(r + 1, -0.5) : 0);
    return rand() < pErr ? { ok: false } : { ok: true, ms };
  };
}

function simulate({ days, seed, learner }) {
  const s = newState();
  const rand = rng(seed);
  const reps = new Map();
  const history = [];
  const registry = { react: true, edit: true, text: true, mods: true, numpad: true };
  for (let day = 0; day < days; day++) {
    let now = T0 + day * DAY;
    const done = [];
    for (let guard = 0; guard < 14; guard++) {
      const block = planNext({ state: s, caps: CAPS_PAGE, now, rand, done, registry });
      if (!block) break;
      const missed = new Map();
      if (block.kind !== 'react') {
        // Stand-in for the in-context drill: flow observations for the current stage's items.
        const stage = stageStatus(s, CAPS_PAGE, now).current;
        const pool = stage.defs.filter((d) => block.kind === 'edit' || (d.modes ?? []).includes('flow'));
        for (let i = 0; i < 60 && pool.length; i++) {
          const def = pool[Math.floor(rand() * pool.length)];
          const r = reps.get(def.id) ?? 0;
          const { ok, ms } = learner(def, r, rand, day);
          now += 400;
          // The editing drill cannot see a wrong key: it records every press as right.
          const obs = block.kind === 'edit' ? { ok: true, ms: 250, mode: 'flow' } : { ok, ms: ok ? ms * 0.45 : undefined, mode: 'flow', got: ok ? undefined : 'x' };
          record(s, def, obs, now);
        }
      } else {
        const { defs, mode, grow, length = 30 } = block.opts;
        const q = mode === 'learn'
          ? makeQueue(s, defs, { now: () => now, rand, grow, length: grow ? length : Math.max(length, defs.length) })
          : (() => { let i = 0; return { done: () => i >= defs.length, next: () => defs[i++], report() {} }; })();
        let n = 0;
        while (!q.done() && n++ < 400) {
          const def = q.next();
          if (!def) break;
          const r = reps.get(def.id) ?? 0;
          const rec = s.items[def.id];
          const intro = mode === 'learn' && (rec ? (rec.pn ?? rec.n) : 0) < 2; // the keys are shown
          const { ok, ms } = intro ? { ok: true, ms: 1500 } : learner(def, r, rand, day);
          reps.set(def.id, r + 1);
          now += (ms ?? 1500) + 400;
          record(s, def, { ok, ms, hinted: intro, intro, got: ok ? undefined : 'x', cls: ok ? undefined : 'other', mode: mode === 'cold' ? 'cold' : 'rx' }, now);
          if (def.cls === 'letter' && ok) recordBaseline(s, 'rx', ms, PARAMS, now);
          q.report(def, { ok, ms, hinted: intro });
          if (!ok) missed.set(def.id, def);
        }
      }
      done.push({ kind: block.kind, tag: block.tag, summary: { missed: [...missed.values()] } });
      noteStage(s, CAPS_PAGE, now);
    }
    history.push(stageStatus(s, CAPS_PAGE, T0 + day * DAY + 12 * 3600e3));
  }
  return { state: s, history, reps };
}

const levelsOf = (state, defs, now) => { const out = [0, 0, 0, 0, 0, 0]; for (const d of defs) out[levelOf(state, d, now)]++; return out; };

test('a typical learner clears stage 1 within three weeks; items become fluent, then retained', () => {
  const { state, history } = simulate({ days: 35, seed: 11, learner: makeLearner() });
  const last = history[history.length - 1];
  assert.equal(history[0].current.n, 1);
  assert.ok(history[20].current.n >= 2, `still on stage ${history[20].current.n} on day 21`);
  const lv = levelsOf(state, last.rows[0].counted, T0 + 35 * DAY);
  const colds = Object.values(state.items).reduce((n, it) => n + it.cold.length, 0);
  console.log('typical learner, stage 1 levels after 35 days', lv, 'stage now', last.current.n, 'cold checks', colds,
    'baseline', Math.round(baselines(state).rx), 'ms');
  assert.ok(colds > 100, `only ${colds} cold checks`);
  assert.ok(lv[4] + lv[5] >= 10, `${lv[4] + lv[5]} stage-1 items fluent`);
  assert.ok(lv[5] >= 3, `${lv[5]} stage-1 items retained`);
  assert.ok(Math.abs(baselines(state).rx - LETTER_MS) < 40, 'the baseline is the learner\'s own letter time');
});

test('an accurate but slow learner passes stages on accuracy and is NOT called fluent', () => {
  const { state, history } = simulate({ days: 35, seed: 23, learner: makeLearner({ ceiling: 1.6 }) });
  const last = history[history.length - 1];
  const lv = levelsOf(state, last.rows[0].counted, T0 + 35 * DAY);
  console.log('slow learner, stage 1 levels after 35 days', lv, 'stage now', last.current.n);
  assert.ok(last.current.n >= 2, 'accuracy alone opens the next stage');
  assert.ok(lv[3] >= 15, `${lv[3]} accurate`);
  assert.ok(lv[4] + lv[5] <= 3, `${lv[4] + lv[5]} called fluent although every time is well over target`);
});

test('a learner who forgets overnight is not called retained', () => {
  const { state, history } = simulate({ days: 28, seed: 31, learner: makeLearner({ forget: 0.9 }) });
  const last = history[history.length - 1];
  const lv = levelsOf(state, last.rows[0].counted, T0 + 28 * DAY);
  const typical = simulate({ days: 28, seed: 31, learner: makeLearner() });
  const lvTypical = levelsOf(typical.state, typical.history[27].rows[0].counted, T0 + 28 * DAY);
  console.log('forgetful learner', lv, 'against typical', lvTypical);
  const fails = (st) => Object.values(st.items).reduce((n, it) => n + it.cold.filter(([, ok]) => !ok).length, 0);
  assert.ok(lv[5] < lvTypical[5], `retained: ${lv[5]} forgetful against ${lvTypical[5]} typical`);
  assert.ok(lv[4] + lv[5] < lvTypical[4] + lvTypical[5], 'and fewer fluent');
  assert.ok(fails(state) > fails(typical.state) * 1.5, `failed cold checks: ${fails(state)} against ${fails(typical.state)}`);
});

test('a learner who never improves on one item keeps being sent back to it', () => {
  const stuckId = 'nav:End';
  const base = makeLearner();
  const learner = (def, r, rand, day) => (def.id === stuckId ? (rand() < 0.5 ? { ok: false } : { ok: true, ms: 3000 }) : base(def, r, rand, day));
  const { state, reps } = simulate({ days: 8, seed: 5, learner });
  const others = ['nav:Home', 'nav:ArrowLeft', 'nav:ArrowRight'].map((id) => reps.get(id) ?? 0);
  assert.ok(reps.get(stuckId) > Math.max(...others), `stuck item ${reps.get(stuckId)} vs ${others}`);
  assert.ok(levelOf(state, itemById(stuckId), T0 + 8 * DAY) <= 2);
  assert.ok(confusions(state, { min: 2 }).some((c) => c.id === stuckId));
});

test('the session plan follows the order: baseline, cold check, learn, repair, review', () => {
  const s = newState();
  const rand = rng(3);
  const done = [];
  const plan = (caps = CAPS_PAGE, now = T0) => planNext({ state: s, caps, now, rand, done, registry: { react: true } });
  let b = plan();
  assert.equal(b.tag, 'baseline');
  assert.ok(b.opts.defs.every((d) => d.cls === 'letter'));
  for (let i = 0; i < 12; i++) recordBaseline(s, 'rx', 500);
  done.push({ tag: 'baseline', summary: {} });
  b = plan();
  assert.equal(b.tag, 'learn', 'nothing is due on the first day');
  assert.ok(b.opts.grow && b.opts.defs.every((d) => d.deck === 'nav'), 'stage 1 has no earlier stage to mix in');
  assert.ok(b.opts.defs.every((d) => available(d, CAPS_PAGE)), 'items the page cannot see are left out');
  assert.ok(!b.opts.defs.some((d) => d.sig === 'A-Tab'));
  done.push({ tag: 'learn', summary: { missed: [nav('ArrowLeft'), nav('ArrowUp')] } });
  b = plan();
  assert.equal(b.tag, 'repair');
  assert.deepEqual(b.opts.defs.map((d) => d.id).sort(), ['nav:ArrowLeft', 'nav:ArrowUp']);
  done.push({ tag: 'repair', summary: {} });
  assert.equal(plan(), null, 'no context drill registered and no earlier stage to review: done');
  // with everything visible, OS-level items join what is practised, but the stage's progress is
  // counted over the same items either way (going fullscreen must not un-pass a stage)
  const all = stageStatus(s, CAPS_ALL, T0).rows[0];
  const page = stageStatus(s, CAPS_PAGE, T0).rows[0];
  assert.ok(all.defs.length > page.defs.length);
  assert.equal(all.total, page.total);
  // next day: what was practised is due for a cold check
  record(s, nav('ArrowLeft'), { ok: true, ms: 700, mode: 'rx' }, T0);
  done.length = 0;
  done.push({ tag: 'baseline', summary: {} });
  b = planNext({ state: s, caps: CAPS_PAGE, now: T0 + DAY, rand, done, registry: { react: true } });
  assert.equal(b.tag, 'cold');
  assert.equal(b.opts.mode, 'cold');
});

test('slow transitions are found relative to the second key', () => {
  const s = withBaseline();
  const a = itemById('sym:(');
  const b = itemById('sym:)');
  const c = itemById('sym::');
  let now = T0;
  for (let i = 0; i < 12; i++) {
    record(s, b, { ok: true, ms: 300, mode: 'flow' }, (now += 500));
    record(s, c, { ok: true, ms: 300, mode: 'flow' }, (now += 500));
    recordBigram(s, a.id, b.id, 310);
    recordBigram(s, b.id, c.id, 720);
  }
  const slow = slowTransitions(s);
  assert.equal(slow.length, 1);
  assert.equal(slow[0].prev, b.id);
  assert.equal(slow[0].cur, c.id);
  assert.ok(slow[0].ratio > 2);
});

test('progress survives export, import and a damaged store', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const store = createStore(storage);
  const s = store.load();
  record(s, nav('Home'), { ok: true, ms: 640, mode: 'rx' }, T0);
  assert.ok(store.saveNow(s));
  const back = createStore(storage).load();
  assert.equal(back.items['nav:Home'].n, 1);
  const text = store.exportText(s);
  assert.equal(store.importText(text).items['nav:Home'].n, 1);
  assert.throws(() => store.importText('not json'), /not JSON/);
  assert.throws(() => store.importText('{"v":2}'), /not a trainer export/);
  mem.set('moonlander-trainer/v1', '{broken');
  assert.deepEqual(Object.keys(createStore(storage).load().items), []);
  assert.equal(migrate({ v: 1, items: { x: { n: 1 } } }).trials.length, 0);
});

test('every item has a route on its layer, a speed class and a unique id', () => {
  const ids = new Set();
  for (const d of DECKS) for (const it of d.items) {
    assert.ok(!ids.has(it.id), it.id);
    ids.add(it.id);
    assert.ok(it.cls && it.weight > 0 && it.prompt, it.id);
  }
  assert.equal(ids.size, ALL_ITEMS.length);
});
