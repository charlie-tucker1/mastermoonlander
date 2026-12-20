import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planTasks, targetSize, pickPoint, inRect, intersect, rowInView, fittsId, throughput,
  dialogTask, menuTask, scrollTask, summarizeTasks, fmtSec, KINDS, SIZE_MAX, SIZE_MIN, DIALOGS, createMouseDrill,
} from '../src/drills/mouse.js';
import { rng } from '../src/model.js';
import { itemById } from '../src/items.js';

test('the drill is exported and its items exist', () => {
  assert.equal(typeof createMouseDrill, 'function');
  for (const id of ['mouse:move', 'mouse:btn-left', 'mouse:btn-right', 'mouse:btn-middle', 'mouse:wheel']) assert.ok(itemById(id), id);
});

test('a plan of 14 has every kind and every button, and opens with a left click', () => {
  const plan = planTasks(14, rng(7));
  assert.equal(plan.length, 14);
  assert.deepEqual(plan[0], { kind: 'click', button: 'left' });
  for (const k of KINDS) assert.ok(plan.slice(0, 7).some((t) => t.kind === k), k);
  for (const b of ['left', 'right', 'middle']) assert.ok(plan.some((t) => t.button === b), b);
  // later cycles are shuffled but still whole: the same multiset as the first
  const key = (ts) => ts.map((t) => t.kind + t.button).sort().join();
  assert.equal(key(plan.slice(7, 14)), key(plan.slice(0, 7)));
});

test('planTasks is deterministic for a seed', () => {
  assert.deepEqual(planTasks(30, rng(3)), planTasks(30, rng(3)));
});

test('targets shrink from 90 px to 36 px and stay there', () => {
  assert.equal(targetSize(0, 14), SIZE_MAX);
  assert.equal(targetSize(13, 14), SIZE_MIN);
  assert.equal(targetSize(40, 14), SIZE_MIN);
  for (let i = 1; i < 14; i++) assert.ok(targetSize(i, 14) <= targetSize(i - 1, 14));
});

test('pickPoint keeps the box inside the area and away from the pointer', () => {
  const rand = rng(11);
  const area = { w: 700, h: 500 };
  for (let i = 0; i < 200; i++) {
    const from = { x: rand() * 700, y: rand() * 500 };
    const p = pickPoint(rand, area, 90, 90, from, 200);
    assert.ok(p.x - 45 >= 0 && p.x + 45 <= 700 && p.y - 45 >= 0 && p.y + 45 <= 500);
    assert.ok(Math.hypot(p.x - from.x, p.y - from.y) >= 200);
  }
  // impossible distance: still returns a point inside, the farthest one tried
  const p = pickPoint(rng(1), { w: 120, h: 120 }, 90, 90, { x: 60, y: 60 }, 1000);
  assert.ok(p.x >= 53 && p.x <= 67);
});

test('rectangles and rows', () => {
  const r = { left: 10, top: 10, right: 50, bottom: 30 };
  assert.ok(inRect(10, 10, r) && inRect(50, 30, r) && !inRect(51, 20, r) && !inRect(20, 9, r));
  assert.equal(inRect(0, 0, null), false);
  assert.deepEqual(intersect(r, { left: 40, top: 0, right: 100, bottom: 20 }), { left: 40, top: 10, right: 50, bottom: 20 });
  assert.equal(intersect(r, { left: 60, top: 0, right: 100, bottom: 20 }), null);
  assert.ok(rowInView(300, 330, 300, 240));
  assert.ok(rowInView(510, 540, 300, 240));
  assert.ok(!rowInView(520, 550, 300, 240));
  assert.ok(!rowInView(290, 320, 300, 240));
});

test('Fitts index and throughput', () => {
  assert.equal(fittsId(90, 30), 2);
  assert.equal(fittsId(0, 30), null);
  assert.equal(throughput([{ id: 2, ms: 1000 }, { id: 3, ms: 500 }]), 4);
  assert.equal(throughput([{ id: null, ms: 1000 }]), null);
});

test('dialogs name one of their own buttons', () => {
  const rand = rng(5);
  for (let i = 0; i < 50; i++) {
    const d = dialogTask(rand);
    assert.ok(d.buttons.includes(d.answer));
    assert.ok(d.buttons.length >= 2 && d.buttons.length <= 3);
  }
  for (const d of DIALOGS) assert.equal(new Set(d.buttons).size, d.buttons.length);
});

test('menus have four entries and name one of them', () => {
  const rand = rng(9);
  for (let i = 0; i < 50; i++) {
    const m = menuTask(rand);
    assert.equal(m.entries.length, 4);
    assert.ok(m.entries.includes(m.answer));
  }
});

test('scroll targets start out of view by at least the gap, in both directions', () => {
  const rand = rng(13);
  const dirs = new Set();
  for (let i = 0; i < 300; i++) {
    const s = scrollTask(rand, { rows: 80, visible: 8, minGap: 12 });
    dirs.add(s.dir);
    assert.ok(s.startRow >= 0 && s.startRow + 8 <= 80, `start ${s.startRow}`);
    assert.ok(s.target >= 0 && s.target < 80, `target ${s.target}`);
    if (s.dir === 'down') assert.ok(s.target >= s.startRow + 8 + 12);
    else assert.ok(s.target <= s.startRow - 12);
  }
  assert.deepEqual([...dirs].sort(), ['down', 'up']);
});

test('summary lines say what was measured and label the estimate', () => {
  const tasks = [
    { kind: 'click', reachMs: 2000, clickMs: [500], totalMs: 2500, misses: 0, fitts: { id: 2, ms: 2500 }, onLayer: true },
    { kind: 'click', reachMs: 2600, clickMs: [700], totalMs: 3300, misses: 1, fitts: { id: 3, ms: 3300 }, onLayer: false },
    { kind: 'scroll', reachMs: null, clickMs: [400], scrollMs: 3000, totalMs: 4000, misses: 0, fitts: null, onLayer: true },
    { kind: 'menu', reachMs: 1500, clickMs: [600, 800], totalMs: 3500, misses: 1, fitts: null, onLayer: true },
  ];
  const s = summarizeTasks(tasks, { linked: true });
  assert.equal(s.misses, 2);
  assert.equal(s.lines[0], '4 tasks, median 2.0 s to reach, 0.6 s to click, 2 misses');
  assert.match(s.lines.join('\n'), /Scrolling: median 3\.0 s/);
  assert.match(s.lines.join('\n'), /Throughput about 0\.8 bits\/s \(an estimate.*1 clean click task\)/);
  assert.match(s.lines.join('\n'), /3 of 4 tasks \(keyboard link\)/);
  assert.equal(s.byKind.length, 3);
  const u = summarizeTasks(tasks.slice(0, 1), { linked: false });
  assert.match(u.lines[0], /^1 task, .* 0 misses$/);
  assert.match(u.lines.at(-1), /cannot tell the mouse layer/);
  assert.equal(fmtSec(null), '–');
});
