// Number entry: the NUM layer in real use. The learner keys a column of values into a ledger the
// way an analyst keys data into a sheet: digits, decimals, signs, rates, thousands, dates, times
// and short formulas, each confirmed with Enter (or Tab).
//
//   stop on error     a wrong key holds the cursor; the position is recorded once, as a miss
//   hint on need      the route lights only after a hesitation or a wrong key
//   weakest digits    digit choice leans toward the digits the model ranks highest (priority)
//   accuracy first    harder kinds of entry unlock only while recent entries stay accurate
//
// Speed is reported in keystrokes per hour (KPH), the ten-key convention: correct keystrokes,
// Enter included, scaled to an hour.

import { h, mount, fmtMs, fmtPct, median } from '../ui.js';
import { createBoard } from '../board.js';
import { bestPath, describePath } from '../resolve.js';
import { classify, ERROR_CLASSES } from '../diagnose.js';
import { targetMs, priority, recordBigram, PARAMS } from '../model.js';
import { itemById } from '../items.js';
import { keyName, KEYS } from '../layout.js';
import { prettySig } from '../signature.js';

const ROWS_PER_PAGE = 8;
const PAUSE_MS = 2000;          // a gap longer than this is a pause, not a keystroke time
const HINT_MIN_MS = 2000;       // never show the route sooner than this
const FIRST_KEY_EXTRA_MS = 1000; // the first key of an entry also pays for reading the value
const TIER_RUN = 6;             // entries at a tier before the next may open
const TIER_ACC = 0.9;           // ... and the accuracy those entries must keep

export const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
export const NUM_CHARS = new Set([...DIGITS, '.', ',', '-', '+', '*', '/', '=', ':']);

// Which kinds of entry each tier draws from, and how often (relative weights).
export const TIERS = [
  { name: 'integers', kinds: { integer: 1 } },
  { name: 'decimals and signs', kinds: { integer: 1, price: 2, negative: 1.5 } },
  { name: 'everything', kinds: { integer: 1, price: 1.5, negative: 1, rate: 1, thousands: 1.2, date: 0.8, time: 0.8, formula: 1 } },
];

// ---------------------------------------------------------------- pure helpers (unit-tested)

/**
 * Turn the model's priority per digit into sampling weights. The mean digit gets weight 1; the
 * spread is clamped so the weakest digit is at most about 7x as likely as the strongest and no
 * digit ever disappears (numbers must still look like numbers).
 */
export function digitWeights(priorities) {
  const ps = DIGITS.map((d) => Math.max(0, Number(priorities?.[d]) || 0));
  const mean = ps.reduce((s, x) => s + x, 0) / ps.length;
  const out = {};
  DIGITS.forEach((d, i) => { out[d] = mean > 0 ? Math.min(3, Math.max(0.4, ps[i] / mean)) : 1; });
  return out;
}

/** One digit drawn by weight; `nonzero` leaves out 0 (a leading digit). */
export function pickDigit(rand, w, { nonzero = false } = {}) {
  const ds = nonzero ? DIGITS.slice(1) : DIGITS;
  const total = ds.reduce((s, d) => s + (w?.[d] ?? 1), 0);
  let r = rand() * total;
  for (const d of ds) {
    r -= w?.[d] ?? 1;
    if (r < 0) return d;
  }
  return ds[ds.length - 1];
}

/** Choose one of `options` (strings), weighted by the product of their digits' weights. */
export function pickByDigits(rand, w, options) {
  const ws = options.map((s) => [...s].reduce((p, ch) => p * (w?.[ch] ?? 1), 1));
  const total = ws.reduce((s, x) => s + x, 0);
  let r = rand() * total;
  for (let i = 0; i < options.length; i++) {
    r -= ws[i];
    if (r < 0) return options[i];
  }
  return options[options.length - 1];
}

const intIn = (rand, lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const pad2 = (n) => String(n).padStart(2, '0');
const range = (lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);

/** A whole number with `n` digits and no leading zero. */
export function digitsOf(rand, w, n) {
  let s = pickDigit(rand, w, { nonzero: true });
  for (let i = 1; i < n; i++) s += pickDigit(rand, w);
  return s;
}

export const GENERATORS = {
  // 3 to 6 digits: 4821, 503917
  integer: (rand, w) => digitsOf(rand, w, intIn(rand, 3, 6)),
  // a price: 1 to 4 whole digits, always two decimals: 18.40, 2249.99
  price: (rand, w) => digitsOf(rand, w, intIn(rand, 1, 4)) + '.' + pickDigit(rand, w) + pickDigit(rand, w),
  // a loss or a short position: -372, -15.25
  negative: (rand, w) => '-' + (rand() < 0.5 ? digitsOf(rand, w, intIn(rand, 2, 5)) : GENERATORS.price(rand, w)),
  // a rate written as a decimal, under 20%: 0.0425, 0.1375
  rate: (rand, w) => '0.' + (rand() < 0.7 ? '0' : '1') + pickDigit(rand, w) + pickDigit(rand, w) + pickDigit(rand, w),
  // grouped thousands, often round: 1,250,000, 48,315
  thousands: (rand, w) => {
    const groups = intIn(rand, 1, 2);
    let s = digitsOf(rand, w, intIn(rand, 1, 3));
    for (let g = 0; g < groups; g++) {
      const round = g === groups - 1 && rand() < 0.4;
      s += ',' + (round ? '000' : pickDigit(rand, w) + pickDigit(rand, w) + pickDigit(rand, w));
    }
    return s;
  },
  // an ISO date that exists: 2026-12-20 (days to 28 so every month is valid)
  date: (rand, w) => {
    const y = pickByDigits(rand, w, range(2015, 2031).map(String));
    const m = pickByDigits(rand, w, range(1, 12).map(pad2));
    const d = pickByDigits(rand, w, range(1, 28).map(pad2));
    return `${y}-${m}-${d}`;
  },
  // a 24-hour time: 09:30, 16:05
  time: (rand, w) => pickByDigits(rand, w, range(0, 23).map(pad2)) + ':' + pickByDigits(rand, w, range(0, 59).map(pad2)),
  // a short spreadsheet formula with numbers only: =12.5*3, =480/12-7
  formula: (rand, w) => {
    const term = () => (rand() < 0.35 ? digitsOf(rand, w, intIn(rand, 1, 2)) + '.' + pickDigit(rand, w) : digitsOf(rand, w, intIn(rand, 1, 3)));
    const ops = ['+', '-', '*', '/'];
    let s = '=' + term();
    const n = rand() < 0.3 ? 2 : 1;
    for (let i = 0; i < n; i++) s += ops[Math.floor(rand() * ops.length)] + term();
    return s;
  },
};

/** Pick a kind from a tier by its weights. */
export function pickKind(rand, tier) {
  const entries = Object.entries(TIERS[Math.min(tier, TIERS.length - 1)].kinds);
  const total = entries.reduce((s, [, x]) => s + x, 0);
  let r = rand() * total;
  for (const [k, x] of entries) {
    r -= x;
    if (r < 0) return k;
  }
  return entries[entries.length - 1][0];
}

/** One entry: { kind, text }. */
export function makeEntry(rand, w, tier) {
  const kind = pickKind(rand, tier);
  return { kind, text: GENERATORS[kind](rand, w) };
}

/**
 * The tier after an entry is confirmed. `results` is the list of { tier, clean, positions } for
 * the entries done so far. The tier rises by one once the last TIER_RUN entries were all at the
 * current tier and at least TIER_ACC of their positions were right first time.
 */
export function nextTier(tier, results) {
  if (tier >= TIERS.length - 1) return tier;
  const recent = results.slice(-TIER_RUN);
  if (recent.length < TIER_RUN || recent.some((r) => r.tier !== tier)) return tier;
  const pos = recent.reduce((s, r) => s + r.positions, 0);
  const clean = recent.reduce((s, r) => s + r.clean, 0);
  return pos && clean / pos >= TIER_ACC ? tier + 1 : tier;
}

/** Keystrokes per hour from a count of correct keystrokes and active time in ms. */
export function kph(keys, activeMs) {
  return activeMs > 0 ? Math.round((keys * 3600000) / activeMs) : null;
}

/** 6900 -> "6,900" */
export const fmtInt = (n) => (n == null || !Number.isFinite(n) ? '–' : Math.round(n).toLocaleString('en-US'));

/** Is a sig a letter key (what a digit becomes when the layer was not held)? */
export const isLetter = (sig) => typeof sig === 'string' && /^[a-z]$/i.test(sig);

// ---------------------------------------------------------------- the drill

export function createNumpadDrill(ctx, opts) {
  const { title = 'Number entry', minutes = 3, maxEntries = Infinity, onDone } = opts;
  const params = ctx.params ?? PARAMS;
  const limitMs = Math.max(0.05, minutes) * 60000;

  const el = h('div.drill.numpad');
  const head = h('div.np-head');
  const ledger = h('div.np-ledger');
  const routeEl = h('div.route');
  const fbEl = h('div.feedback');
  const boardWrap = h('div.board-wrap');
  const side = h('div.np-side', routeEl, boardWrap, fbEl);
  mount(el, head, h('div.np-body', h('div.np-col', ledger), side));
  const board = createBoard(boardWrap);

  const stats = {
    positions: 0, clean: 0, hinted: 0,
    keys: 0, activeMs: 0, lastKeyT: null,
    gaps: [], perChar: new Map(), errors: {}, levelUps: [], missed: new Map(), conf: new Map(),
    confirm: { Enter: 0, Tab: 0, wrong: 0 },
    letterSlips: 0, offRoute: 0, offRouteNumberRow: 0, linkedDigits: 0,
    results: [], tier: 0,
  };
  let page = [];          // entries on the current ledger page
  let cur = null;         // { text, kind, pos, failed, got, cls, hinted, slips, typed, tier }
  let prevT = null;       // time of the previous correct key (null = do not time the next one)
  let prevId = null;      // item of the previous correct key, for transitions
  let started = false;
  let finished = false;
  let t0 = 0;
  let hintTimer = null;
  let seq = 0;

  const defOf = (ch) => itemById('num:' + ch);
  const pathOf = (ch) => bestPath(ch, 'NUM');

  function weights() {
    const now = ctx.now();
    const pr = {};
    for (const d of DIGITS) {
      const def = defOf(d);
      pr[d] = def ? priority(ctx.state, def, now, params) : 1;
    }
    return digitWeights(pr);
  }

  // ---- display
  function renderLedger() {
    const rows = [];
    for (let i = 0; i < ROWS_PER_PAGE; i++) {
      const e = page[i];
      if (!e) { rows.push(h('div.np-row.empty', h('span.np-n', String(i + 1)), h('span.np-val', ''), h('span.np-typed', ''))); continue; }
      const isCur = e === cur;
      const val = h('span.np-val');
      if (isCur) {
        const chars = [...e.text];
        val.append(
          h('span.done', chars.slice(0, e.pos).join('')),
          e.pos < chars.length ? h('span.at' + (e.failed ? '.bad' : ''), chars[e.pos]) : '',
          h('span', chars.slice(e.pos + 1).join('')));
      } else val.textContent = e.text;
      const typed = h('span.np-typed', e.typed);
      if (isCur) typed.append(h('span.caret', e.pos >= e.text.length ? '⏎' : ''));
      const mark = e.confirmed ? (e.slips ? `${e.slips} slip${e.slips > 1 ? 's' : ''}` : '') : '';
      rows.push(h('div.np-row' + (isCur ? '.cur' : '') + (e.confirmed ? '.ok' : ''), h('span.np-n', String(i + 1)), val, typed, h('span.np-mark', mark)));
    }
    mount(ledger, h('div.np-row.np-label', h('span.np-n', ''), h('span.np-val', 'value'), h('span.np-typed', 'typed'), h('span.np-mark', '')), ...rows);
  }

  function setExpect() {
    if (!cur) { delete el.dataset.expect; return; }
    el.dataset.expect = cur.pos < cur.text.length ? cur.text[cur.pos] : 'Enter';
  }

  function showHint() {
    if (!cur) return;
    if (cur.pos >= cur.text.length) {
      const p = bestPath('Enter');
      board.show({ layer: 'NUM', path: p });
      routeEl.textContent = 'Enter: ' + describePath(p) + ' (Tab also confirms)';
    } else {
      const ch = cur.text[cur.pos];
      const p = pathOf(ch);
      cur.hinted = true;
      board.show({ layer: p?.layer ?? 'NUM', path: p });
      routeEl.textContent = `${ch}: ${describePath(p)}`;
    }
    routeEl.classList.add('on');
  }

  function hideHint() {
    clearTimeout(hintTimer);
    board.show({ layer: 'NUM', quiet: true, pressed: ctx.hid?.linked ? ctx.hid.pressed : null });
    routeEl.textContent = '';
    routeEl.classList.remove('on');
  }

  function armHint() {
    clearTimeout(hintTimer);
    if (!cur || cur.pos >= cur.text.length) return; // Enter gets its route only after a wrong key
    const def = defOf(cur.text[cur.pos]);
    const wait = Math.max(HINT_MIN_MS, (def ? targetMs(ctx.state, def, 'flow', params) : 500) * 2.5) + (cur.pos === 0 ? FIRST_KEY_EXTRA_MS : 0);
    hintTimer = setTimeout(showHint, wait);
  }

  function hud() {
    const acc = stats.positions ? stats.clean / stats.positions : null;
    const rate = stats.keys >= 20 ? kph(stats.keys, stats.activeMs) : null;
    const done = stats.results.length;
    ctx.hud?.({
      position: Math.min(limitMs, ctx.now() - t0), length: limitMs, acc, ms: median(stats.gaps),
      extra: `${done} entr${done === 1 ? 'y' : 'ies'} · ${rate == null ? '–' : fmtInt(rate)} KPH`,
    });
  }

  // ---- flow
  function nextEntry() {
    if (page.length >= ROWS_PER_PAGE) page = [];
    const e = makeEntry(ctx.rand, weights(), stats.tier);
    cur = { ...e, pos: 0, failed: false, got: null, cls: null, hinted: false, slips: 0, typed: '', confirmed: false, tier: stats.tier, clean: 0, positions: 0 };
    page.push(cur);
    prevT = null;   // the first key of an entry is not timed: it includes reading the value
    prevId = null;
    renderLedger();
    hideHint();
    setExpect();
    armHint();
  }

  // A correct keystroke: count it for KPH (pauses over 2 s count as 2 s).
  function tick(t) {
    if (stats.lastKeyT != null) stats.activeMs += Math.min(PAUSE_MS, t - stats.lastKeyT);
    stats.lastKeyT = t;
    stats.keys++;
  }

  function settlePosition(ok) {
    stats.positions++;
    cur.positions++;
    const clean = ok && !cur.hinted;
    if (clean) { stats.clean++; cur.clean++; }
    if (ok && cur.hinted) stats.hinted++;
  }

  function onChar(ev) {
    const want = cur.text[cur.pos];
    const def = defOf(want);
    if (ev.sig !== want) return wrong(ev.sig, want, def);
    const t = ev.t;
    const ms = !cur.failed && prevT != null && t - prevT <= PAUSE_MS ? t - prevT : null;
    if (def) {
      const res = ctx.record(def, { ok: !cur.failed, ms: cur.failed ? undefined : ms ?? undefined, mode: 'flow', hinted: cur.hinted && !cur.failed, got: cur.got ?? undefined, cls: cur.cls ?? undefined });
      if (res?.levelAfter > res?.levelBefore) stats.levelUps.push({ def, from: res.levelBefore, to: res.levelAfter });
      if (cur.failed) stats.missed.set(def.id, def);
      if (ms != null && !cur.hinted && !cur.failed) {
        if (prevId) recordBigram(ctx.state, prevId, def.id, ms, params);
        const pc = stats.perChar.get(want) ?? [];
        pc.push(ms);
        stats.perChar.set(want, pc);
        stats.gaps.push(ms);
      }
    }
    settlePosition(!cur.failed);
    checkRoute(want);
    tick(t);
    cur.typed += want;
    cur.pos++;
    prevT = cur.failed ? null : t; // after an error the next gap is not a fair time
    prevId = cur.failed ? null : def?.id ?? null;
    cur.failed = false; cur.got = null; cur.cls = null; cur.hinted = false;
    fbEl.textContent = '';
    fbEl.className = 'feedback';
    hideHint();
    renderLedger();
    setExpect();
    armHint();
    hud();
  }

  // With the keyboard linked, note digits that came from another key than the NUM route.
  function checkRoute(ch) {
    const hid = ctx.hid;
    if (!hid?.linked || !DIGITS.includes(ch)) return;
    stats.linkedDigits++;
    const p = pathOf(ch);
    if (!p || hid.lastDown == null || hid.lastDown === p.tap) return;
    stats.offRoute++;
    if (KEYS[hid.lastDown]?.row === 0) stats.offRouteNumberRow++;
  }

  function wrong(got, want, def) {
    const c = classify(want, got, 'NUM'); // 'NUM': a stray operator where Enter was due is not an Enter-into-SYM roll
    if (!cur.failed) {
      cur.failed = true;
      cur.got = got;
      cur.cls = c.cls;
      cur.slips++;
      stats.errors[c.cls] = (stats.errors[c.cls] ?? 0) + 1;
      if (want !== 'Enter' && DIGITS.includes(want) && isLetter(got)) stats.letterSlips++;
      if (def) {
        const k = `${want}\u0001${got}`;
        stats.conf.set(k, (stats.conf.get(k) ?? 0) + 1);
      }
    }
    prevT = null;
    fbEl.className = 'feedback bad';
    fbEl.textContent = `${prettySig(got)} for ${prettySig(want)} · ${ERROR_CLASSES[c.cls] ?? ''}${c.detail ? ' (' + c.detail + ')' : ''}`;
    renderLedger();
    showHint();
  }

  function onConfirm(ev) {
    if (ev.sig !== 'Enter' && ev.sig !== 'Tab') {
      stats.confirm.wrong++; // every wrong key here, not only the first
      return wrong(ev.sig, 'Enter', null);
    }
    stats.confirm[ev.sig]++;
    settlePosition(!cur.failed);
    tick(ev.t);
    cur.confirmed = true;
    stats.results.push({ tier: cur.tier, clean: cur.clean, positions: cur.positions, kind: cur.kind });
    stats.tier = nextTier(stats.tier, stats.results);
    ctx.save?.();
    fbEl.textContent = '';
    fbEl.className = 'feedback';
    hud();
    if (ctx.now() - t0 >= limitMs || stats.results.length >= maxEntries) return finish();
    nextEntry();
  }

  function onKeyDown(ev) {
    if (!started) {
      if (!ev.repeat && (ev.sig === 'Space' || ev.sig === 'Enter')) begin();
      return;
    }
    if (!cur || ev.repeat || ev.sig == null) return;
    if (ev.sig === 'Escape') return; // the first half of the two-Esc exit, not an answer
    el.dataset.seq = String(++seq); // counts handled keys, so a test can wait for a repeated character
    if (cur.pos < cur.text.length) onChar(ev);
    else onConfirm(ev);
  }

  function begin() {
    started = true;
    t0 = ctx.now();
    el.classList.remove('waiting');
    head.textContent = '';
    nextEntry();
    hud();
  }

  function finish() {
    if (finished) return;
    finished = true;
    clearTimeout(hintTimer);
    cur = null;
    delete el.dataset.expect;
    onDone?.(summary());
  }

  function slowest() {
    const rows = [];
    for (const [ch, xs] of stats.perChar) {
      if (!DIGITS.includes(ch) || xs.length < 3) continue;
      const def = defOf(ch);
      rows.push({ ch, ms: median(xs), n: xs.length, target: def ? targetMs(ctx.state, def, 'flow', params) : null });
    }
    rows.sort((a, b) => (b.ms / (b.target || 1)) - (a.ms / (a.target || 1)));
    return rows.slice(0, 3);
  }

  function summary() {
    const entries = stats.results.length;
    const acc = stats.positions ? stats.clean / stats.positions : null;
    const rate = kph(stats.keys, stats.activeMs);
    const perDigit = {};
    for (const [ch, xs] of stats.perChar) perDigit[ch] = { ms: median(xs), n: xs.length };
    const lines = [
      `${entries} entr${entries === 1 ? 'y' : 'ies'}, ${fmtInt(rate)} KPH at ${fmtPct(acc)}`,
      `median ${fmtMs(median(stats.gaps))} between keys inside an entry`,
    ];
    if (stats.letterSlips) lines.push(`${stats.letterSlips} time${stats.letterSlips > 1 ? 's' : ''} a letter came out where a digit was wanted: the NUM hold was not down`);
    if (ctx.hid?.linked || stats.linkedDigits) {
      lines.push(`${stats.offRoute} of ${stats.linkedDigits} digits came from another key than the NUM route` + (stats.offRouteNumberRow ? ` (${stats.offRouteNumberRow} from the number row)` : ''));
    }
    const cards = [];
    const slow = slowest();
    cards.push({
      title: 'Slowest digits',
      lines: slow.length
        ? slow.map((r) => `${r.ch}: ${fmtMs(r.ms)} against a target of ${fmtMs(r.target)} (${r.n} timed) · ${describePath(pathOf(r.ch))}`)
        : ['Not enough timed keystrokes per digit yet (3 each are needed).'],
    });
    if (stats.conf.size) {
      const conf = [...stats.conf].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => {
        const [want, got] = k.split('\u0001');
        return `${prettySig(got)} for ${want}${n > 1 ? ` ×${n}` : ''}`;
      });
      cards.push({ title: 'Missed', lines: [conf.join(', ')] });
    }
    cards.push({
      title: 'How it was counted',
      lines: [
        `KPH: correct keystrokes, Enter and Tab included, per hour of typing; a pause over 2 s counts as 2 s. ${fmtInt(stats.keys)} keystrokes.`,
        `Confirmed with Enter ${stats.confirm.Enter}, with Tab ${stats.confirm.Tab}; ${stats.confirm.wrong} wrong key${stats.confirm.wrong === 1 ? '' : 's'} where Enter was due.`,
        ctx.hid?.linked ? 'The keyboard was linked: each digit was checked against the NUM route.' : 'The keyboard was not linked: the page cannot tell the NUM layer from the number row.',
        `Reached: ${TIERS[stats.tier].name}.`,
      ],
    });
    return {
      kind: 'numpad', title,
      trials: stats.positions, clean: stats.clean,
      accuracy: acc,
      medianMs: median(stats.gaps),
      errors: { ...stats.errors },
      levelUps: stats.levelUps,
      missed: [...stats.missed.values()],
      entries, kph: rate, keys: stats.keys, activeMs: stats.activeMs, hinted: stats.hinted,
      perDigit, confirm: { ...stats.confirm }, letterSlips: stats.letterSlips,
      offRoute: stats.offRoute, offRouteNumberRow: stats.offRouteNumberRow, linkedDigits: stats.linkedDigits,
      tier: stats.tier,
      lines, cards,
    };
  }

  function introRoute() {
    // Built from the layout, so it stays right if the NUM layer moves.
    const at = (chs) => chs.map((c) => keyName(pathOf(c)?.tap ?? -1)).join(' ');
    const hold = pathOf('5')?.holds?.map((x) => keyName(x.key)).join(' + ') || 'the NUM key';
    return `Hold ${hold} (or tap NUM lock) for the numpad: 7 8 9 on ${at(['7', '8', '9'])}; 4 5 6 on ${at(['4', '5', '6'])}; 1 2 3 on ${at(['1', '2', '3'])}; 0 on ${at(['0'])}.`;
  }

  return {
    id: 'numpad', title, el, native: false,
    start() {
      el.classList.add('waiting');
      mount(head,
        h('div.prompt.title', title),
        h('p.sub', introRoute()),
        h('p.sub', 'Type each value, then Enter (Tab also confirms). A wrong key holds the cursor until the right one. The route lights after a hesitation or a slip.'),
        h('p.sub.np-note', ctx.hid?.linked
          ? 'The keyboard is linked: digits typed on the number row are counted as off route.'
          : 'The keyboard is not linked, so the page sees only the digit: it cannot tell the NUM layer from the number row.'),
        h('p.route.on', `About ${minutes} min, ending after the entry in progress. Tap Space to start.`));
      renderLedger();
      board.show({ layer: 'NUM' });
    },
    onInput(ev) {
      if (finished) return;
      if (ev.type === 'key' && ev.phase === 'down') onKeyDown(ev);
      else if (ev.type === 'focus' && !ev.on) { prevT = null; prevId = null; stats.lastKeyT = null; }
      else if (ev.type === 'hid') board.press(ctx.hid.pressed);
    },
    stop() {
      const s = summary();
      finished = true;
      clearTimeout(hintTimer);
      return s;
    },
  };
}
