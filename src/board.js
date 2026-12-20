// The on-screen keyboard: shows a layer's legends, lights the keys of a route, and (when the
// keyboard is linked) shows which keys are physically down.

import { KEYS, BOARD_W, BOARD_H, LAYER_COLOUR, LAYER_HOLD, BINDINGS, binding, legendOf, HRM } from './layout.js';

const NS = 'http://www.w3.org/2000/svg';
const U = 56; // pixels per key unit in the SVG's own coordinates

function svg(tag, attrs = {}, text) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
}

const HRM_KEYS = new Set([...Object.values(HRM.L), ...Object.values(HRM.R)]);

export function createBoard(container, { compact = false } = {}) {
  const root = svg('svg', { viewBox: `0 0 ${BOARD_W * U} ${BOARD_H * U}`, class: 'board' + (compact ? ' compact' : ''), role: 'img', 'aria-label': 'keyboard' });
  const cells = KEYS.map((k) => {
    const g = svg('g', { transform: `translate(${(k.x * U).toFixed(1)} ${(k.y * U).toFixed(1)}) rotate(${k.rot})`, class: 'key' });
    const rect = svg('rect', { x: (-k.w * U) / 2, y: (-k.h * U) / 2, width: k.w * U, height: k.h * U, rx: 7 });
    const main = svg('text', { class: 'legend', 'text-anchor': 'middle', 'dominant-baseline': 'central' });
    const corner = svg('text', { class: 'corner', x: (-k.w * U) / 2 + 6, y: (-k.h * U) / 2 + 11 });
    const badge = svg('text', { class: 'badge', 'text-anchor': 'middle', y: (k.h * U) / 2 - 8 });
    g.append(rect, main, corner, badge);
    root.append(g);
    return { g, rect, main, corner, badge };
  });
  container.append(root);

  function setLegend(cell, text) {
    while (cell.main.firstChild) cell.main.removeChild(cell.main.firstChild);
    const lines = String(text ?? '').split('\n');
    const size = lines.length > 1 ? 11 : text.length > 4 ? 11.5 : text.length > 1 ? 14 : 20;
    cell.main.setAttribute('font-size', size);
    lines.forEach((ln, i) => {
      cell.main.append(svg('tspan', { x: 0, dy: i === 0 ? (lines.length > 1 ? -6 : 0) : 13 }, ln));
    });
  }

  let shown = null;
  const api = {
    el: root,
    /**
     * Draw a layer. opts:
     *   layer      which layer's legends to show (default BASE)
     *   path       a route from resolve.js: its hold keys and tap key are lit
     *   pressed    Set of key indices physically down (USB link)
     *   levels     Map(keyIndex -> 0..5) to tint keys by mastery (stats view)
     *   quiet      draw legends dimmed (used while a hint is hidden)
     */
    show({ layer = 'BASE', path = null, pressed = null, levels = null, quiet = false } = {}) {
      shown = { layer, path, pressed, levels, quiet };
      const colour = LAYER_COLOUR[layer] ?? LAYER_COLOUR.BASE;
      root.style.setProperty('--layer', colour);
      root.classList.toggle('quiet', quiet);
      const holds = new Map((path?.holds ?? []).map((h) => [h.key, h]));
      KEYS.forEach((k, i) => {
        const cell = cells[i];
        const own = layer !== 'BASE' && BINDINGS[layer]?.[i];
        const em = binding(layer, i);
        setLegend(cell, legendOf(em));
        const base = legendOf(BINDINGS.BASE[i]).replace('\n', ' ');
        cell.corner.textContent = own && base.length <= 2 ? base : '';
        const hold = em && em.type === 'taphold' && layer === 'BASE' ? legendOf(em.hold) : '';
        cell.badge.textContent = hold && !own ? hold : '';
        const cls = ['key'];
        if (own) cls.push('own');
        else if (layer !== 'BASE') cls.push('through');
        if (layer === 'BASE' && HRM_KEYS.has(i)) cls.push('hrm');
        if (LAYER_HOLD[layer] === i) cls.push('holding');
        if (holds.has(i)) cls.push('hold', holds.get(i).role === 'layer' ? 'hold-layer' : 'hold-mod');
        if (path && (path.tap === i || path.taps?.includes(i))) cls.push('tap');
        if (pressed && pressed.has(i)) cls.push('pressed');
        if (levels && levels.has(i)) cls.push('lvl', 'lvl' + levels.get(i));
        cell.g.setAttribute('class', cls.join(' '));
      });
    },
    /** Update only the pressed keys (cheap; called on every key event from the link). */
    press(pressed) {
      if (!shown) return;
      KEYS.forEach((_, i) => cells[i].g.classList.toggle('pressed', pressed.has(i)));
    },
    /** Briefly mark a key (wrong press, or the key that was used). */
    flash(index, kind = 'bad') {
      const g = cells[index]?.g;
      if (!g) return;
      g.classList.add('flash-' + kind);
      setTimeout(() => g.classList.remove('flash-' + kind), 450);
    },
    get state() { return shown; },
  };
  api.show();
  return api;
}
