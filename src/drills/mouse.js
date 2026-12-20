// Pointer drill for the MOUSE layer: hold the left red thumb key, then H J K L move the pointer,
// N M , . scroll (left, down, up, right) and F / D / S click (left, right, middle).
//
// The layout calls this layer "for the occasional dialog box, not for real pointing", so the drill
// is short and practical: four kinds of task that real work asks for.
//   click    a round target, large at first and smaller later; press it with the named button
//   dialog   a small dialog box; press the named button in it
//   scroll   a list of numbered rows in its own pane; scroll until the marked row is in view, click it
//   menu     right-click a file, then left-click the named entry of the menu that appears
//
// What is measured, per task (items from the 'mouse' deck, all mode 'flow'):
//   mouse:move        time from the task appearing to the pointer first entering the target
//   mouse:btn-<name>  time from (last) entering the target to the right press
//   mouse:wheel       scroll tasks: time from the task appearing to the row being fully in view
// A press with the wrong button, or outside the target, is a miss. Only the first miss of a task
// is recorded as a failed observation (wrong button -> the button item, outside -> mouse:move);
// the task carries on until it is done.
//
// The page sees ordinary mouse events, so it cannot tell the layer from a real mouse or trackpad.
// With the USB link it can: a task counts as "on the layer" only if the MOUSE layer was active at
// every correct press.

import { h, mount, fmtPct, median } from '../ui.js';
import { createBoard } from '../board.js';
import { describePath } from '../resolve.js';
import { itemById } from '../items.js';
import { KEYS, binding, LAYER_HOLD } from '../layout.js';

// ---------------------------------------------------------------- pure parts (tested in Node)

export const BUTTON_OF = { 0: 'left', 1: 'middle', 2: 'right' };
export const KINDS = ['click', 'dialog', 'scroll', 'menu'];
export const SIZE_MAX = 90;
export const SIZE_MIN = 36;
export const DEFAULT_TASKS = 14;

// One cycle covers every kind and every button. The first cycle runs in this order so the drill
// opens with the easiest thing (a big left-click target); later cycles are shuffled.
const CYCLE = [
  { kind: 'click', button: 'left' },
  { kind: 'click', button: 'right' },
  { kind: 'dialog', button: 'left' },
  { kind: 'click', button: 'left' },
  { kind: 'scroll', button: 'left' },
  { kind: 'click', button: 'middle' },
  { kind: 'menu', button: 'right' },
];

/** Fisher-Yates with the drill's seeded random. */
export function shuffled(xs, rand) {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** The kinds of the first n tasks: whole cycles, the first in a fixed order, the rest shuffled. */
export function planTasks(n, rand) {
  const out = [];
  for (let c = 0; out.length < n; c++) {
    for (const t of c === 0 ? CYCLE : shuffled(CYCLE, rand)) {
      if (out.length >= n) break;
      out.push({ ...t });
    }
  }
  return out;
}

/** Target diameter for task i of n: SIZE_MAX at the start, SIZE_MIN by the last task. */
export function targetSize(i, n = DEFAULT_TASKS) {
  if (n <= 1) return SIZE_MAX;
  const f = Math.min(1, Math.max(0, i / (n - 1)));
  return Math.round(SIZE_MAX + (SIZE_MIN - SIZE_MAX) * f);
}

/**
 * A centre for a box of size w x h inside an area, at least `minDist` from `from` when that is
 * possible (so every task asks for a real movement). Coordinates are relative to the area.
 */
export function pickPoint(rand, area, w, h = w, from = null, minDist = 0) {
  const mx = w / 2 + 8;
  const my = h / 2 + 8;
  const spanX = Math.max(0, area.w - 2 * mx);
  const spanY = Math.max(0, area.h - 2 * my);
  let best = null;
  for (let tries = 0; tries < 40; tries++) {
    const p = { x: mx + rand() * spanX, y: my + rand() * spanY };
    const d = from ? Math.hypot(p.x - from.x, p.y - from.y) : Infinity;
    if (!best || d > best.d) best = { ...p, d };
    if (d >= minDist) return { x: p.x, y: p.y };
  }
  return { x: best.x, y: best.y };
}

/** Is the point inside the rectangle { left, top, right, bottom } (edges included)? */
export function inRect(x, y, r) {
  return r != null && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/** The overlap of two rectangles, or null. */
export function intersect(a, b) {
  const r = { left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) };
  return r.right > r.left && r.bottom > r.top ? r : null;
}

/** Is a row (top/bottom in the pane's content) wholly inside the visible window of the pane? */
export function rowInView(rowTop, rowBottom, scrollTop, viewHeight) {
  return rowTop >= scrollTop - 0.5 && rowBottom <= scrollTop + viewHeight + 0.5;
}

/** Fitts index of difficulty, Shannon form, in bits: log2(D / W + 1). */
export function fittsId(distance, width) {
  if (!(distance > 0) || !(width > 0)) return null;
  return Math.log2(distance / width + 1);
}

/** Throughput in bits/s: the mean of ID / movement time over the samples [{ id, ms }]. */
export function throughput(samples) {
  const xs = samples.filter((s) => s.id != null && s.ms > 0).map((s) => s.id / (s.ms / 1000));
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

export const DIALOGS = [
  { title: 'Close report.xlsx', text: 'Save changes before closing?', buttons: ['Save', "Don't save", 'Cancel'] },
  { title: 'Delete files', text: 'Move 3 files to the trash?', buttons: ['Delete', 'Cancel'] },
  { title: 'Replace file', text: 'prices.parquet already exists in this folder.', buttons: ['Replace', 'Keep both', 'Cancel'] },
  { title: 'Restart kernel', text: 'Every variable in the notebook will be lost.', buttons: ['Restart', 'Cancel'] },
  { title: 'Close window', text: 'Two terminals are still running.', buttons: ['Close anyway', 'Cancel'] },
  { title: 'File changed', text: 'train.py was changed on disk.', buttons: ['Reload', 'Keep mine', 'Compare'] },
];

/** A dialog and the button the instruction names. */
export function dialogTask(rand) {
  const d = DIALOGS[Math.floor(rand() * DIALOGS.length)];
  return { ...d, answer: d.buttons[Math.floor(rand() * d.buttons.length)] };
}

export const FILES = ['results.csv', 'model.pt', 'notes.md', 'kernel.cu', 'backtest.ipynb', 'config.yaml'];
export const MENU_ENTRIES = ['Open', 'Rename', 'Copy path', 'Duplicate', 'Delete'];

/** A file to right-click, four menu entries in a fixed order, and the one to choose. */
export function menuTask(rand) {
  const file = FILES[Math.floor(rand() * FILES.length)];
  const drop = Math.floor(rand() * MENU_ENTRIES.length);
  const entries = MENU_ENTRIES.filter((_, i) => i !== drop);
  return { file, entries, answer: entries[Math.floor(rand() * entries.length)] };
}

/**
 * A scroll task: the pane opens with row `startRow` at the top; the marked row `target` is at
 * least `minGap` rows outside the visible window, below it two times in three.
 */
export function scrollTask(rand, { rows = 80, visible = 8, minGap = 12 } = {}) {
  const down = rand() < 2 / 3;
  if (down) {
    const startRow = Math.floor(rand() * (rows - visible - minGap - 20));
    const lo = startRow + visible + minGap;
    const target = lo + Math.floor(rand() * (rows - lo));
    return { rows, startRow, target, dir: 'down' };
  }
  const lo = minGap + 10;
  const startRow = lo + Math.floor(rand() * (rows - visible - lo + 1));
  const target = Math.floor(rand() * (startRow - minGap + 1));
  return { rows, startRow, target, dir: 'up' };
}

/** The result-card numbers from the finished tasks. */
export function summarizeTasks(tasks, { linked = false } = {}) {
  const reach = tasks.map((t) => t.reachMs).filter(Number.isFinite);
  const click = tasks.flatMap((t) => t.clickMs).filter(Number.isFinite);
  const scroll = tasks.map((t) => t.scrollMs).filter(Number.isFinite);
  const misses = tasks.reduce((a, t) => a + t.misses, 0);
  const tp = throughput(tasks.filter((t) => t.kind === 'click' && t.misses === 0 && t.fitts).map((t) => t.fitts));
  const tpN = tasks.filter((t) => t.kind === 'click' && t.misses === 0 && t.fitts?.id != null).length;
  const onLayer = tasks.filter((t) => t.onLayer).length;
  const lines = [
    `${tasks.length} task${tasks.length === 1 ? '' : 's'}, median ${fmtSec(median(reach))} to reach, ${fmtSec(median(click))} to click, ${misses} miss${misses === 1 ? '' : 'es'}`,
  ];
  if (scroll.length) lines.push(`Scrolling: median ${fmtSec(median(scroll))} to bring the row into view (${scroll.length} task${scroll.length === 1 ? '' : 's'})`);
  if (tp != null) lines.push(`Throughput about ${tp.toFixed(1)} bits/s (an estimate: Fitts index over time, ${tpN} clean click task${tpN === 1 ? '' : 's'})`);
  lines.push(linked
    ? `On the mouse layer at every click: ${onLayer} of ${tasks.length} tasks (keyboard link)`
    : 'Keyboard not linked: the page cannot tell the mouse layer from a mouse or trackpad.');
  const byKind = KINDS.map((kind) => {
    const ts = tasks.filter((t) => t.kind === kind);
    if (!ts.length) return null;
    const m = ts.reduce((a, t) => a + t.misses, 0);
    return `${kind}: ${ts.length}, median ${fmtSec(median(ts.map((t) => t.totalMs)))} each, ${m} miss${m === 1 ? '' : 'es'}`;
  }).filter(Boolean);
  return { reachMs: median(reach), clickMs: median(click), scrollMs: median(scroll), misses, throughput: tp, throughputN: tpN, onLayer, lines, byKind };
}

/** Seconds with one decimal ("2.3 s"); the pointer times are too coarse for milliseconds. */
export function fmtSec(ms) {
  return ms == null || !Number.isFinite(ms) ? '–' : `${(ms / 1000).toFixed(1)} s`;
}

// ---------------------------------------------------------------- the drill

const GAP_MS = 350;      // blank time between tasks
const ROW_H = 30;        // px per row in the scroll pane
const VISIBLE_ROWS = 8;  // rows the pane shows at once

// resolve.js does not route mouse emissions, so find the key on the MOUSE layer that sends this
// one (preferring a finger key over a thumb key) and build the same path shape it would return.
function mousePath(kind, dir) {
  const keys = KEYS.filter((k) => {
    const em = binding('MOUSE', k.index);
    return em && em.type === 'mouse' && em.kind === kind && em.dir === dir;
  }).sort((a, b) => Number(Boolean(a.thumb)) - Number(Boolean(b.thumb)));
  if (!keys.length) return null;
  return { layer: 'MOUSE', tap: keys[0].index, holds: [{ key: LAYER_HOLD.MOUSE, role: 'layer', layer: 'MOUSE' }] };
}

const CAP = (s) => s[0].toUpperCase() + s.slice(1);

export function createMouseDrill(ctx, opts) {
  const { title = 'Pointer drill', onDone } = opts;
  const timeBox = Number.isFinite(opts.minutes) && opts.minutes > 0 ? opts.minutes * 60000 : null;
  const count = timeBox ? Infinity : (opts.tasks ?? DEFAULT_TASKS);
  // A time box has no fixed length: plan plenty and stop when the time is up.
  const plan = planTasks(timeBox ? 400 : count, ctx.rand);

  const el = h('div.drill.mouse');
  const instrEl = h('div.m-instr');
  const fbEl = h('div.m-feedback');
  const arena = h('div.m-arena');
  const routeEl = h('div.m-route');
  const noteEl = h('div.m-note');
  const boardWrap = h('div.m-board');
  mount(el,
    h('div.m-main', instrEl, fbEl, arena),
    h('div.m-side', boardWrap, routeEl, noteEl));
  const board = createBoard(boardWrap, { compact: true });

  const tasks = [];      // finished tasks (see endTask)
  const errors = {};
  const levelUps = [];
  const missed = new Map();
  let cur = null;
  let started = false;
  let finished = false;
  let t0Drill = null;
  let gapTimer = null;
  let rafId = null;
  let pos = null;        // last known pointer position (client coordinates)
  let missesTotal = 0;

  const linked = () => Boolean(ctx.hid?.linked);

  function showRoute(button) {
    const path = mousePath('btn', button);
    board.show({ layer: 'MOUSE', path, pressed: ctx.hid?.pressed ?? null });
    routeEl.textContent = path ? `${CAP(button)} click: ${describePath(path)}` : '';
  }

  function hud() {
    const done = tasks.length;
    const extra = `${done} done · ${missesTotal} miss${missesTotal === 1 ? '' : 'es'}`;
    if (timeBox) {
      const el2 = t0Drill == null ? 0 : performance.now() - t0Drill;
      ctx.hud?.({ position: Math.min(el2, timeBox), length: timeBox, acc: null, ms: null, extra });
    } else {
      ctx.hud?.({ position: done, length: count, acc: done ? tasks.filter((t) => t.misses === 0).length / done : null, ms: median(tasks.map((t) => t.totalMs)), extra });
    }
  }

  // ------------------------------------------------------------ building one task
  function arenaRect() {
    return arena.getBoundingClientRect();
  }

  function local(p) {
    if (!p) return null;
    const r = arenaRect();
    return { x: p.x - r.left, y: p.y - r.top };
  }

  function place(node, cx, cy, w, hgt) {
    node.style.left = `${Math.round(cx - w / 2)}px`;
    node.style.top = `${Math.round(cy - hgt / 2)}px`;
  }

  function nextTask() {
    if (finished) return;
    const i = tasks.length;
    if (i >= count || (timeBox && performance.now() - t0Drill >= timeBox)) return finish();
    const spec = plan[i];
    const ar = arenaRect();
    const area = { w: ar.width, h: ar.height };
    const from = local(pos);
    const minDist = Math.min(260, 0.4 * Math.min(area.w, area.h));
    arena.replaceChildren();
    cur = { spec, kind: spec.kind, step: 0, steps: [], t0: null, firstMiss: null, misses: 0, inViewAt: null, onLayer: true, startPos: pos ? { ...pos } : null };

    if (spec.kind === 'click') {
      const size = targetSize(i, timeBox ? DEFAULT_TASKS : count);
      const c = pickPoint(ctx.rand, area, size, size, from, minDist);
      const t = h('div.m-target', { 'data-button': spec.button }, size >= 56 ? spec.button : '');
      t.style.width = t.style.height = `${size}px`;
      place(t, c.x, c.y, size, size);
      arena.append(t);
      cur.size = size;
      cur.steps.push({ el: t, button: spec.button });
      instrEl.textContent = `${CAP(spec.button)}-click the circle.`;
    } else if (spec.kind === 'dialog') {
      const d = dialogTask(ctx.rand);
      const btns = d.buttons.map((b) => h('div.m-dbtn', { 'data-label': b }, b));
      const box = h('div.m-dialog', h('div.m-dtitle', d.title), h('div.m-dtext', d.text), h('div.m-dbtns', btns));
      arena.append(box);
      const bw = box.offsetWidth || 340;
      const bh = box.offsetHeight || 150;
      const c = pickPoint(ctx.rand, area, bw, bh, from, minDist * 0.6);
      place(box, c.x, c.y, bw, bh);
      cur.dialog = d;
      cur.others = btns.filter((b) => b.dataset.label !== d.answer);
      cur.steps.push({ el: btns[d.buttons.indexOf(d.answer)], button: 'left', label: d.answer });
      instrEl.textContent = `Dismiss the dialog with "${d.answer}".`;
    } else if (spec.kind === 'scroll') {
      const s = scrollTask(ctx.rand, { visible: VISIBLE_ROWS });
      const rows = [];
      for (let r = 0; r < s.rows; r++) rows.push(h('div.m-row' + (r === s.target ? '.mark' : ''), { 'data-row': r + 1 }, r === s.target ? `row ${r + 1}` : String(r + 1)));
      const list = h('div.m-list', rows);
      const pane = h('div.m-pane', list);
      pane.style.height = `${ROW_H * VISIBLE_ROWS}px`;
      for (const r of rows) r.style.height = `${ROW_H}px`;
      arena.append(pane);
      const pw = pane.offsetWidth || 260;
      const ph = ROW_H * VISIBLE_ROWS;
      const c = pickPoint(ctx.rand, area, pw, ph, null, 0);
      place(pane, c.x, c.y, pw, ph);
      pane.scrollTop = s.startRow * ROW_H;
      pane.addEventListener('scroll', onPaneScroll, { passive: true });
      cur.pane = pane;
      cur.scroll = s;
      cur.steps.push({ el: rows[s.target], button: 'left', row: s.target + 1 });
      instrEl.textContent = `Scroll ${s.dir} until row ${s.target + 1} is in view, then left-click it.`;
    } else if (spec.kind === 'menu') {
      const m = menuTask(ctx.rand);
      const file = h('div.m-file', h('span.m-ficon'), m.file);
      arena.append(file);
      const fw = file.offsetWidth || 150;
      const fh = file.offsetHeight || 40;
      // keep room below and to the right for the menu that opens at the press
      const c = pickPoint(ctx.rand, { w: Math.max(fw + 20, area.w - 170), h: Math.max(fh + 20, area.h - 170) }, fw, fh, from, minDist * 0.6);
      place(file, c.x, c.y, fw, fh);
      cur.menu = m;
      cur.steps.push({ el: file, button: 'right' });
      instrEl.textContent = `Right-click ${m.file}, then choose "${m.answer}".`;
    }
    for (const st of cur.steps) Object.assign(st, { enterAt: null, lastEnter: null, inside: false, pressAt: null });
    showRoute(cur.steps[0].button);
    fbEl.textContent = '';
    fbEl.className = 'm-feedback';
    hud();
    const task = cur;
    rafId = requestAnimationFrame(() => {
      if (cur !== task) return;
      cur.t0 = performance.now();
      if (cur.kind === 'click' && cur.startPos) {
        const r = cur.steps[0].el.getBoundingClientRect();
        cur.distance = Math.hypot(r.left + r.width / 2 - cur.startPos.x, r.top + r.height / 2 - cur.startPos.y);
      }
      if (cur.kind === 'scroll') checkInView(cur.t0);
      if (pos) trackEnter(pos.x, pos.y, cur.t0);
      setExpect();
    });
  }

  // ------------------------------------------------------------ hit testing
  function targetRect(step) {
    const r = step.el.getBoundingClientRect();
    if (cur.kind !== 'scroll') return r;
    return intersect(r, cur.pane.getBoundingClientRect()); // only the visible part of a row counts
  }

  function hit(step, x, y) {
    return inRect(x, y, targetRect(step));
  }

  function checkInView(t) {
    if (!cur || cur.kind !== 'scroll' || cur.inViewAt != null) return;
    const row = cur.steps[0].el;
    if (rowInView(row.offsetTop, row.offsetTop + row.offsetHeight, cur.pane.scrollTop, cur.pane.clientHeight)) {
      cur.inViewAt = t;
      setExpect();
    }
  }

  function trackEnter(x, y, t) {
    if (!cur || cur.t0 == null) return;
    const step = cur.steps[cur.step];
    if (!step) return;
    // a row counts as reachable only once it is wholly in view
    const ins = (cur.kind !== 'scroll' || cur.inViewAt != null) && hit(step, x, y);
    if (ins && !step.inside) {
      step.lastEnter = t;
      if (step.enterAt == null) step.enterAt = t;
    }
    step.inside = ins;
  }

  function onPaneScroll() {
    if (!cur || cur.kind !== 'scroll') return;
    const t = performance.now();
    checkInView(t);
    if (pos) trackEnter(pos.x, pos.y, t);
    setExpect();
  }

  function setExpect() {
    if (!cur || cur.t0 == null) { delete el.dataset.expect; return; }
    const step = cur.steps[cur.step];
    const r = step.el.getBoundingClientRect();
    const exp = { kind: cur.kind, step: cur.step, button: step.button, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) };
    if (cur.kind === 'scroll') {
      const p = cur.pane.getBoundingClientRect();
      exp.needsScroll = cur.inViewAt == null;
      exp.dir = step.el.offsetTop < cur.pane.scrollTop ? 'up' : 'down';
      exp.pane = { x: Math.round(p.left + p.width / 2), y: Math.round(p.top + p.height / 2), w: Math.round(p.width), h: Math.round(p.height) };
    }
    if (step.label) exp.label = step.label;
    el.dataset.expect = JSON.stringify(exp);
  }

  // ------------------------------------------------------------ presses
  function onDown(ev) {
    if (!cur || cur.t0 == null) return;
    const ar = arenaRect();
    if (!inRect(ev.x, ev.y, ar)) return; // the HUD's buttons and the side panel are not part of the task
    if (ev.button === 1) ev.native?.preventDefault?.(); // no autoscroll (Windows) or paste (Linux)
    const step = cur.steps[cur.step];
    const got = BUTTON_OF[ev.button] ?? `button ${ev.button}`;
    trackEnter(ev.x, ev.y, ev.t);
    const onTarget = hit(step, ev.x, ev.y); // for a row: its visible part
    if (onTarget && got === step.button) return correct(step, ev);
    cur.misses++;
    missesTotal++;
    const cls = onTarget ? 'wrong-button' : 'off-target';
    if (!cur.firstMiss) cur.firstMiss = { cls, step: cur.step, got };
    errors[cls] = (errors[cls] ?? 0) + 1;
    fbEl.className = 'm-feedback bad';
    if (onTarget) fbEl.textContent = `That was a ${got} click; this one wants a ${step.button} click.`;
    else if (cur.kind === 'dialog' && cur.others.some((b) => inRect(ev.x, ev.y, b.getBoundingClientRect()))) fbEl.textContent = `That was "${cur.others.find((b) => inRect(ev.x, ev.y, b.getBoundingClientRect())).dataset.label}". The task asks for "${step.label}".`;
    else if (cur.kind === 'scroll' && cur.inViewAt == null) fbEl.textContent = 'The marked row is not wholly in view yet: scroll first.';
    else fbEl.textContent = 'Outside the target.';
    hud();
  }

  function correct(step, ev) {
    step.pressAt = ev.t;
    if (step.enterAt == null) step.enterAt = step.lastEnter = ev.t; // the pointer arrived without a move event
    if (linked() && ctx.hid.layer !== 'MOUSE') cur.onLayer = false;
    cur.step++;
    if (cur.kind === 'menu' && cur.step === 1) return openMenu(ev);
    endTask(ev.t);
  }

  function openMenu(ev) {
    const m = cur.menu;
    const items = m.entries.map((e) => h('div.m-mitem', { 'data-label': e }, e));
    const menu = h('div.m-menu', items);
    arena.append(menu);
    const ar = arenaRect();
    // open just below-right of the press, as desktop menus do, kept inside the arena
    const x = Math.min(ev.x - ar.left + 2, ar.width - (menu.offsetWidth || 150) - 4);
    const y = Math.min(ev.y - ar.top + 2, ar.height - (menu.offsetHeight || 140) - 4);
    menu.style.left = `${Math.round(x)}px`;
    menu.style.top = `${Math.round(y)}px`;
    const target = items[m.entries.indexOf(m.answer)];
    cur.steps.push({ el: target, button: 'left', label: m.answer, enterAt: null, lastEnter: null, inside: false, pressAt: null });
    cur.others = items.filter((x2) => x2 !== target);
    instrEl.textContent = `Now choose "${m.answer}".`;
    showRoute('left');
    if (pos) trackEnter(pos.x, pos.y, ev.t);
    setExpect();
  }

  // ------------------------------------------------------------ recording
  function rec(def, obs) {
    if (!def) return;
    const res = ctx.record(def, { mode: 'flow', ...obs });
    if (!obs.ok) missed.set(def.id, def);
    if (res?.levelAfter > res?.levelBefore) levelUps.push({ def, from: res.levelBefore, to: res.levelAfter });
  }

  function endTask(t) {
    const c = cur;
    cur = null;
    delete el.dataset.expect;
    const first = c.steps[0];
    const offTarget = c.firstMiss?.cls === 'off-target';
    // Reach time. For a scroll task the clock for reaching starts when the row is in view (the
    // scrolling has its own item); if the row scrolled in under a still pointer there is no reach.
    let reachMs = c.kind === 'scroll' ? first.enterAt - c.inViewAt : first.enterAt - c.t0;
    if (c.kind === 'scroll' && !(reachMs >= 60)) reachMs = null;
    rec(itemById('mouse:move'), offTarget ? { ok: false, got: c.firstMiss.got, cls: 'off-target' } : { ok: true, ms: reachMs ?? undefined });
    const clickMs = [];
    c.steps.forEach((st, i) => {
      const ms = st.pressAt - st.lastEnter;
      clickMs.push(ms);
      const wrongHere = c.firstMiss?.cls === 'wrong-button' && c.firstMiss.step === i;
      rec(itemById(`mouse:btn-${st.button}`), wrongHere ? { ok: false, got: c.firstMiss.got, cls: 'wrong-button' } : { ok: true, ms });
    });
    let scrollMs = null;
    if (c.kind === 'scroll') {
      scrollMs = (c.inViewAt ?? t) - c.t0;
      rec(itemById('mouse:wheel'), { ok: true, ms: scrollMs });
    }
    const totalMs = t - c.t0;
    const fitts = c.kind === 'click' && c.distance != null ? { id: fittsId(c.distance, c.size), ms: totalMs } : null;
    tasks.push({ kind: c.kind, button: c.spec.button, reachMs, clickMs, scrollMs, totalMs, misses: c.misses, fitts, onLayer: linked() && c.onLayer });
    fbEl.className = 'm-feedback good';
    fbEl.textContent = c.kind === 'scroll'
      ? `in view after ${fmtSec(scrollMs)}, clicked ${fmtSec(totalMs)} after the start`
      : `reached in ${fmtSec(reachMs)}, clicked ${fmtSec(clickMs[clickMs.length - 1])} later`;
    arena.replaceChildren();
    hud();
    gapTimer = setTimeout(nextTask, GAP_MS);
  }

  // ------------------------------------------------------------ lifecycle
  function begin() {
    started = true;
    t0Drill = performance.now();
    el.classList.remove('waiting');
    noteEl.textContent = linked()
      ? 'Keyboard linked: a task counts as on the layer only if the mouse layer was held at each click.'
      : 'Keyboard not linked: the page cannot tell the mouse layer from a mouse or trackpad. Keep your hands on the keyboard.';
    nextTask();
  }

  function finish() {
    if (finished) return;
    finished = true;
    clearTimeout(gapTimer);
    cancelAnimationFrame(rafId);
    cur = null;
    delete el.dataset.expect;
    onDone?.(summary());
  }

  function summary() {
    const s = summarizeTasks(tasks, { linked: linked() });
    const clean = tasks.filter((t) => t.misses === 0).length;
    return {
      kind: 'mouse', title,
      trials: tasks.length, clean,
      accuracy: tasks.length ? clean / tasks.length : null,
      medianMs: median(tasks.map((t) => t.totalMs)),
      errors: { ...errors }, levelUps, missed: [...missed.values()],
      misses: s.misses, throughput: s.throughput, onLayer: linked() ? s.onLayer : null,
      lines: s.lines,
      cards: [
        { title: 'By task', lines: [...s.byKind, `${clean} of ${tasks.length} tasks without a miss (${fmtPct(tasks.length ? clean / tasks.length : null)})`,
          `Misses: ${errors['wrong-button'] ?? 0} with the wrong button, ${errors['off-target'] ?? 0} outside the target`] },
      ],
    };
  }

  return {
    id: 'mouse', title, el,
    start() {
      el.classList.add('waiting');
      instrEl.textContent = title;
      showRoute('left');
      const intro = h('div.m-intro',
        h('p', 'Hold the left red thumb key. H J K L move the pointer, N M , . scroll (left, down, up, right), F clicks left, D right, S middle.'),
        h('p', timeBox ? `Tasks for ${opts.minutes} minute${opts.minutes === 1 ? '' : 's'}: click targets, answer dialogs, scroll a list, use a right-click menu. A wrong button or a press outside the target counts as a miss.`
          : `${count} tasks: click targets, answer dialogs, scroll a list, use a right-click menu. A wrong button or a press outside the target counts as a miss.`),
        h('p.muted', linked()
          ? 'The keyboard is linked, so the trainer can check that the mouse layer was held at each click.'
          : 'The page cannot tell the mouse layer from a real mouse or trackpad (the keyboard is not linked). Keep your hands on the keyboard.'),
        h('p.m-go', 'Tap Space to start'));
      arena.replaceChildren(intro);
      noteEl.textContent = '';
    },
    onInput(ev) {
      if (finished) return;
      if (ev.type === 'key') {
        if (!started && ev.phase === 'down' && !ev.repeat && (ev.sig === 'Space' || ev.sig === 'Enter')) begin();
        return;
      }
      if (ev.type === 'hid') { board.press(ctx.hid.pressed); return; }
      if (!started) return;
      if (ev.type === 'pointer') {
        if (ev.kind === 'move') { pos = { x: ev.x, y: ev.y }; trackEnter(ev.x, ev.y, ev.t); return; }
        if (ev.kind === 'down') { pos = { x: ev.x, y: ev.y }; onDown(ev); }
        // 'menu' (contextmenu) follows a right press that 'down' has already judged
        return;
      }
      if (ev.type === 'wheel' && cur?.kind === 'scroll') {
        // the wheel event arrives before the pane moves; look again on the next frame
        requestAnimationFrame(() => onPaneScroll());
      }
    },
    stop() {
      const s = summary();
      finished = true;
      clearTimeout(gapTimer);
      cancelAnimationFrame(rafId);
      cur = null;
      return s;
    },
  };
}
