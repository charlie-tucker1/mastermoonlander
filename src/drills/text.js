// Typing in context: lines of code or prose, typed character by character. This is where the
// symbols, base punctuation, capitals and the Space and Enter thumbs become fluent inside real
// work rather than as single prompts.
//
//   - Lines are chosen for what the learner most needs: each line is scored by the mean priority
//     (model.js) of its characters, and one of the top few is taken at random.
//   - About one line in four (code only) is a "symbol run": fragments built around the measured
//     frequent symbol pairs and tokens, aimed at the three symbols with the highest priority.
//   - Stop on error: a wrong key does not move the cursor. Each position gives one observation.
//   - Space and Enter are the NAV and SYM layer thumbs. They have no item of their own, but a
//     layer key arriving where a space or a line end was wanted is the "thumb rolled into its
//     layer" slip, and the summary counts it.

import { h, mount, fmtMs, fmtPct, median, showChar } from '../ui.js';
import { createBoard } from '../board.js';
import { bestPath, describePath } from '../resolve.js';
import { classify, ERROR_CLASSES } from '../diagnose.js';
import { priority, targetMs, recordBigram, slowTransitions, PARAMS } from '../model.js';
import { itemForChar, itemById, deckById } from '../items.js';
import { BINDINGS, tapOf } from '../layout.js';
import { prettySig } from '../signature.js';
import { FREQ } from '../content/freq.js';
import { PYTHON, CPP, PROSE, FRAGMENTS, SLOTS } from '../content/snippets.js';

const PAUSE_MS = 2000;        // a gap longer than this is a pause, not a measurement
const HINT_FACTOR = 2.5;      // hesitation longer than this multiple of the flow target shows the route
const LINE_START_GRACE = 1200; // extra reading time before the first key of a new line
const TOP_LINES = 5;          // pick at random among this many best-scoring lines
const RUN_EVERY = 4;          // every 4th line of code is a symbol run
const GOT_SHOW_MS = 650;      // how long a wrong character stays visible
const IGNORED = new Set(['Escape', 'Backspace']); // Esc belongs to the app; Backspace does nothing here

// Characters are looked up in these decks. Digits are left out: on this layout they can come from
// the number row or from the NUM layer, and the page cannot tell which (see charItem).
const TEXT_DECKS = ['sym', 'punct', 'caps', 'letters'];

// ---------------------------------------------------------------- pure helpers (tested in Node)

/** What key the drill waits for at a character: 'Space' for a space, else the character. */
export function expectedSig(ch) {
  return ch === ' ' ? 'Space' : ch;
}

/**
 * The item a typed character is recorded under, or null. With the keyboard linked and the NUM
 * layer active, digits and numpad operators count as NUM items; otherwise digits are not scored.
 */
export function charItem(ch, hid = null) {
  if (hid?.linked && hid.layer === 'NUM') {
    const num = itemById('num:' + ch);
    if (num) return num;
  }
  return itemForChar(ch, TEXT_DECKS);
}

/** Mean priority per character of a line: what typing it is worth right now. */
export function lineScore(state, line, now, params = PARAMS) {
  if (!line.length) return 0;
  let sum = 0;
  for (const ch of line) {
    const def = charItem(ch);
    if (def) sum += priority(state, def, now, params);
  }
  return sum / line.length;
}

/** One of the best-scoring unused lines, chosen at random among the top `top`. */
export function chooseLine(state, pool, used, now, rand, { top = TOP_LINES, params = PARAMS } = {}) {
  const fresh = pool.filter((l) => !used.has(l));
  if (!fresh.length) return null;
  const ranked = fresh.map((l) => [l, lineScore(state, l, now, params)]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const pick = ranked.slice(0, Math.min(top, ranked.length));
  return pick[Math.floor(rand() * pick.length)][0];
}

/** The symbol items with the highest priority: what a symbol run aims at. */
export function focusItems(state, now, n = 3, params = PARAMS) {
  const defs = [...(deckById('sym')?.items ?? []), ...(deckById('punct')?.items ?? [])];
  return defs.map((d) => [d, priority(state, d, now, params)])
    .sort((a, b) => b[1] - a[1] || (b[0].weight ?? 0) - (a[0].weight ?? 0))
    .slice(0, n).map(([d]) => d);
}

// Measured frequency of the symbol pairs, triples and tokens a fragment contains (per 1,000 of
// each list in freq.js). Fragments with common shapes are chosen more often.
const GRAMS = {
  py: [...FREQ.python.bigrams, ...FREQ.python.trigrams, ...FREQ.python.tokens],
  cpp: [...FREQ.cpp.bigrams, ...FREQ.cpp.trigrams, ...FREQ.cpp.tokens],
};
const plain = (tpl) => tpl.replace(/\$\$/g, '$').replace(/\$[a-zA-Z]/g, 'x');
const symbolsOf = (s) => new Set([...s].filter((c) => !/[A-Za-z0-9 ]/.test(c)));
const FRAG_INFO = Object.fromEntries(Object.entries(FRAGMENTS).map(([lang, list]) => [lang, list.map((tpl) => {
  const p = plain(tpl);
  const freq = GRAMS[lang].reduce((s, [g, f]) => s + (p.includes(g) ? f : 0), 0);
  return { tpl, lang, symbols: symbolsOf(p), weight: 1 + freq / 20, size: p.length };
})]));

/** Fill a fragment's slots with short names (two identifier slots never get the same name). */
export function fillFragment(tpl, rand) {
  const chosen = {};
  const taken = new Set();
  return tpl.replace(/\$(\$|[a-zA-Z])/g, (_, s) => {
    if (s === '$') return '$';
    if (chosen[s]) return chosen[s];
    const list = SLOTS[s] ?? SLOTS[s === 'b' || s === 'c' ? 'a' : s === 'j' ? 'k' : 'a'];
    let w = list[Math.floor(rand() * list.length)];
    for (let i = 0; i < 6 && taken.has(w); i++) w = list[Math.floor(rand() * list.length)];
    taken.add(w);
    chosen[s] = w;
    return w;
  });
}

function weightedIndex(weights, rand) {
  const total = weights.reduce((s, w) => s + w, 0);
  let r = rand() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return i;
  }
  return weights.length - 1;
}

/**
 * A symbol run: fragments joined by spaces, each containing one of the focus characters (taken
 * in turn), until every focus character has appeared and the line is 40 to 70 characters long.
 * Deterministic for a given `rand`.
 */
export function symbolRun(focus, rand, { lang = 'py', min = 40, max = 70 } = {}) {
  const own = FRAG_INFO[lang] ?? FRAG_INFO.py;
  const other = lang === 'py' ? FRAG_INFO.cpp : FRAG_INFO.py;
  const parts = [];
  let len = 0;
  let turn = 0;
  // Keep going until the line is long enough and every focus symbol has had a turn.
  for (let tries = 0; tries < 60 && (len < min || turn < focus.length); tries++) {
    const want = focus.length ? focus[turn % focus.length] : null;
    let cands = want ? own.filter((f) => f.symbols.has(want)) : own;
    if (!cands.length && want) cands = other.filter((f) => f.symbols.has(want));
    if (!cands.length) cands = own;
    // Leave about 12 characters for each focus symbol still to come; if nothing that size
    // exists, take the shortest candidate.
    const room = max - len - (parts.length ? 1 : 0) - Math.max(0, focus.length - turn - 1) * 12;
    const fits = cands.filter((f) => f.size + 2 <= room);
    if (fits.length) cands = fits;
    else cands = [cands.reduce((a, b) => (b.size < a.size ? b : a))];
    const frag = cands[weightedIndex(cands.map((f) => f.weight), rand)];
    const text = fillFragment(frag.tpl, rand);
    const add = (parts.length ? 1 : 0) + text.length;
    if (len + add > max) continue;
    parts.push(text);
    len += add;
    turn++;
  }
  return parts.join(' ');
}

const layerSigs = (layer) => new Set(Object.values(BINDINGS[layer] ?? {})
  .map((em) => tapOf(em)).filter((t) => t && t.type === 'key' && t.sig).map((t) => t.sig));
const NAV_SIGS = layerSigs('NAV');
const SYM_SIGS = layerSigs('SYM');
const THUMB_LAYER = { Space: 'NAV', Enter: 'SYM' };

// The two thumb-slip classes are this drill's own; give them plain names where the result screen
// and the stats page look class names up (they fall back to the bare key otherwise).
ERROR_CLASSES['thumb-roll'] ??= 'Space or Enter held into its layer: an arrow or a symbol came out instead.';
ERROR_CLASSES['thumb-missed'] ??= 'Space or Enter did not register: the next character came first.';

/**
 * Name a wrong key where Space or Enter was wanted.
 *   thumb-roll    the thumb was still down when the next key went in, so the layer fired:
 *                 an arrow (NAV, under Space) or a symbol (SYM, under Enter) came out instead
 *   thumb-missed  the next character arrived first: the thumb tap did not register
 *   otherwise     the ordinary classifier
 * `next` is the character after the Space (or the first character of the next line after Enter).
 */
export function classifyThumb(expected, got, next = null) {
  const layer = THUMB_LAYER[expected];
  const sigs = layer === 'NAV' ? NAV_SIGS : SYM_SIGS;
  // A comma, period, semicolon or slash also has its own BASE key, so on its own it is no proof of
  // the layer; it counts as a roll only if it is not simply the next character.
  if (layer && sigs.has(got) && got !== next) {
    return { cls: 'thumb-roll', detail: `${prettySig(got)} came out: ${expected} was held into ${layer}`, roll: true };
  }
  if (next != null && got === expectedSig(next)) {
    return { cls: 'thumb-missed', detail: `the next character came before ${expected}`, roll: false };
  }
  return { ...classify(expected, got, 'BASE'), roll: false };
}

export function pickCorpus(opts = {}) {
  if (opts.corpus === 'code' || opts.corpus === 'prose') return opts.corpus;
  return opts.stage === 3 ? 'prose' : 'code';
}

/** Net words per minute: correct characters / 5, per minute. */
export function wpmOf(chars, ms) {
  return ms > 0 ? (chars / 5) / (ms / 60000) : 0;
}

/**
 * The line source for one drill: never the same line twice, code mixed about 2:1 Python to C++,
 * and every RUN_EVERY-th code line a symbol run.
 */
export function makeLinePlanner({ state, now, rand, params = PARAMS }, corpus) {
  const used = new Set();
  let count = 0;
  const langs = { py: 0, cpp: 0 };
  // Random, but kept within about one line of 2:1 so a short session still gets both languages.
  const pickLang = () => {
    const owed = (langs.py + langs.cpp + 1) / 3 - langs.cpp; // C++ lines owed at 2:1
    const lang = owed >= 1 ? 'cpp' : owed <= -0.5 ? 'py' : rand() < 2 / 3 ? 'py' : 'cpp';
    langs[lang]++;
    return lang;
  };
  const pickFrom = (pool, kind) => {
    let text = chooseLine(state, pool, used, now(), rand, { params });
    if (text == null) { // this pool is used up: start it over
      for (const l of pool) used.delete(l);
      text = chooseLine(state, pool, used, now(), rand, { params });
    }
    used.add(text);
    return { text, kind };
  };
  return function next() {
    count++;
    if (corpus === 'prose') return pickFrom(PROSE, 'prose');
    const lang = pickLang();
    if (count % RUN_EVERY === 0) {
      const focus = focusItems(state, now(), 3, params);
      const text = symbolRun(focus.map((d) => d.sig), rand, { lang });
      if (text.length >= 25 && !used.has(text)) {
        used.add(text);
        return { text, kind: 'run', lang, focus };
      }
    }
    return lang === 'py' ? pickFrom(PYTHON, 'py') : pickFrom(CPP, 'cpp');
  };
}

const KIND_LABEL = { py: 'Python', cpp: 'C++', prose: 'Prose', run: 'Symbol run' };

// ---------------------------------------------------------------- the drill

export function createTextDrill(ctx, opts) {
  const { title = 'Type code', onDone } = opts;
  const params = ctx.params ?? PARAMS;
  const corpus = pickCorpus(opts);
  const minutes = Number.isFinite(opts.minutes) && opts.minutes > 0 ? opts.minutes : 3;
  const limitMs = minutes * 60000;
  const nextLine = makeLinePlanner({ state: ctx.state, now: ctx.now, rand: ctx.rand, params }, corpus);

  const el = h('div.drill.text');
  const kindEl = h('div.text-kind');
  const lineEl = h('div.text-line');
  const nextEl = h('div.text-next');
  const noteEl = h('div.text-note');
  const routeEl = h('div.route');
  const boardWrap = h('div.board-wrap');
  mount(el, h('div.text-stage', kindEl, lineEl, nextEl, noteEl, routeEl), boardWrap);
  const board = createBoard(boardWrap);

  const stats = {
    trials: 0, clean: 0, chars: 0, lines: 0, times: [], errors: {}, levelUps: [], missed: new Map(),
    perItem: new Map(), thumb: { Space: { slips: 0, roll: 0, missed: 0 }, Enter: { slips: 0, roll: 0, missed: 0 } },
    digits: 0, firstT: null, lastT: null,
  };
  let cur = null;       // { text, kind, focus, spans }
  let upcoming = null;
  let pos = 0;
  let at = null;        // the position in progress: { failed, hinted, got, cls, shownAt }
  let lastOkT = null;   // time of the previous correct key, or null (line start, error, pause)
  let prevItem = null;  // item of the previous position if it was typed cleanly
  let startT = null;
  let hintTimer = null;
  let gotTimer = null;
  let hudTimer = null;
  let started = false;
  let finished = false;
  let saveCount = 0;

  // ------------------------------------------------------------ display
  function renderLine() {
    const spans = [...cur.text].map((ch) => h('span.ch', ch === ' ' ? '\u00a0' : ch));
    spans.push(h('span.ch.ret', '\u23ce'));
    cur.spans = spans;
    mount(lineEl, ...spans);
    nextEl.textContent = upcoming?.text ?? '';
    const focus = cur.kind === 'run' && cur.focus?.length ? ` aimed at ${cur.focus.map((d) => d.sig).join('  ')}` : '';
    kindEl.textContent = (cur.kind === 'run' ? `Symbol run (${KIND_LABEL[cur.lang]})` : KIND_LABEL[cur.kind]) + focus;
  }

  function paintCursor() {
    cur.spans.forEach((s, i) => {
      s.classList.toggle('done', i < pos);
      s.classList.toggle('cur', i === pos);
    });
    const want = pos < cur.text.length ? expectedSig(cur.text[pos]) : 'Enter';
    el.dataset.expect = want; // what the drill waits for (read by the end-to-end tests)
    el.dataset.line = cur.text;
  }

  function charAt(i) {
    return i < cur.text.length ? cur.text[i] : null; // null = the line end (Enter)
  }

  function showRoute() {
    const ch = charAt(pos);
    const def = ch == null || ch === ' ' ? null : charItem(ch, ctx.hid);
    const sig = ch == null ? 'Enter' : expectedSig(ch);
    const path = def ? bestPath(def.sig, def.layer) : bestPath(sig, 'BASE');
    if (!path) return;
    if (def) at.hinted = true;
    board.show({ layer: path.layer ?? 'BASE', path });
    routeEl.textContent = `${ch == null ? 'Enter' : ch === ' ' ? 'Space' : ch}: ${describePath(path)}`;
    routeEl.classList.add('on');
  }

  function hideRoute() {
    board.show({ layer: 'BASE', quiet: true, pressed: ctx.hid?.linked ? ctx.hid.pressed : null });
    routeEl.textContent = '';
    routeEl.classList.remove('on');
  }

  function armHint(lineStart) {
    clearTimeout(hintTimer);
    const ch = charAt(pos);
    const def = ch == null || ch === ' ' ? null : charItem(ch, ctx.hid);
    if (!def) return; // Space and Enter have no item: no hesitation hint for them
    const wait = HINT_FACTOR * targetMs(ctx.state, def, 'flow', params) + (lineStart ? LINE_START_GRACE : 0);
    hintTimer = setTimeout(() => { if (started && !finished && at && !at.failed) showRoute(); }, wait);
  }

  function flashGot(got) {
    const span = cur.spans[pos];
    if (!span) return;
    span.querySelector('.got')?.remove();
    span.append(h('span.got', got === 'Space' ? showChar(' ') : got.length === 1 ? got : prettySig(got)));
    span.classList.add('err');
    clearTimeout(gotTimer);
    gotTimer = setTimeout(() => { span.querySelector('.got')?.remove(); span.classList.remove('err'); }, GOT_SHOW_MS);
  }

  function paintHud() {
    const t = performance.now();
    const typedMs = stats.firstT != null && stats.lastT != null ? stats.lastT - stats.firstT : 0;
    ctx.hud?.({
      position: startT == null ? 0 : Math.min(limitMs, t - startT), length: limitMs,
      acc: stats.trials ? stats.clean / stats.trials : null, ms: median(stats.times),
      extra: `${Math.round(wpmOf(stats.chars, typedMs))} wpm`,
    });
    if (startT != null && t - startT >= limitMs && !finished) {
      noteEl.textContent = 'Time is up: finish this line.';
      nextEl.textContent = ''; // no next line will be asked for
    }
  }

  // ------------------------------------------------------------ lines
  // `fromT`: the time of the Enter that ended the previous line. Carrying it over lets the first
  // character of a line be timed (in prose that is nearly always a capital, which would otherwise
  // never get a time); the 2 s pause rule still drops it when the line was read first.
  function startLine(fromT = null) {
    cur = upcoming ?? nextLine();
    upcoming = nextLine();
    pos = 0;
    at = { failed: false, hinted: false };
    lastOkT = fromT;
    prevItem = null;
    renderLine();
    paintCursor();
    hideRoute();
    armHint(true);
  }

  // ------------------------------------------------------------ keys
  function countError(cls) {
    stats.errors[cls] = (stats.errors[cls] ?? 0) + 1;
  }

  function wrongKey(sig) {
    const ch = charAt(pos);
    lastOkT = null; // the next correct key is not a clean interval
    flashGot(sig);
    if (!at.failed) {
      at.failed = true;
      if (ch == null || ch === ' ') {
        const want = ch == null ? 'Enter' : 'Space';
        const next = ch == null ? upcoming?.text?.[0] ?? null : charAt(pos + 1);
        const c = classifyThumb(want, sig, next);
        at.cls = c.cls;
        countError(c.cls);
        const tk = stats.thumb[want];
        tk.slips++;
        if (c.cls === 'thumb-roll') tk.roll++;
        if (c.cls === 'thumb-missed') tk.missed++;
        feedback(`${prettySig(sig)} · ${c.detail || ERROR_CLASSES[c.cls] || ''}`);
      } else {
        const def = charItem(ch, ctx.hid);
        const c = classify(expectedSig(ch), sig, def?.layer ?? 'BASE');
        at.cls = c.cls;
        at.got = sig;
        countError(c.cls);
        if (def) {
          const res = ctx.record(def, { ok: false, mode: 'flow', got: sig, cls: c.cls });
          stats.missed.set(def.id, def);
          noteLevel(def, res);
        }
        feedback(`${prettySig(sig)} · ${ERROR_CLASSES[c.cls] ?? ''}${c.detail ? ' (' + c.detail + ')' : ''}`);
      }
    }
    showRoute();
  }

  function feedback(text) {
    noteEl.textContent = text;
    noteEl.classList.add('bad');
  }

  function noteLevel(def, res) {
    // Plain letters are the yardstick, not something being learned here: they would fill the card.
    if (def.deck !== 'letters' && res?.levelAfter > res?.levelBefore) stats.levelUps.push({ def, from: res.levelBefore, to: res.levelAfter });
  }

  function rightKey(t) {
    const ch = charAt(pos);
    const ms = lastOkT != null && t - lastOkT <= PAUSE_MS ? t - lastOkT : null;
    stats.trials++;
    stats.chars++;
    if (stats.firstT == null) stats.firstT = t;
    stats.lastT = t;
    const clean = !at.failed && !at.hinted;
    if (!at.failed) stats.clean++;
    let item = null;
    if (ch != null && ch !== ' ') {
      const def = charItem(ch, ctx.hid);
      if (!def && /[0-9]/.test(ch)) stats.digits++;
      if (def && !at.failed) {
        // One observation per position: a miss was already recorded when the wrong key came.
        const obs = { ok: true, mode: 'flow', hinted: at.hinted };
        if (ms != null) obs.ms = ms;
        noteLevel(def, ctx.record(def, obs));
        if (clean && ms != null) {
          stats.times.push(ms);
          const p = stats.perItem.get(def.id) ?? { def, ms: [] };
          p.ms.push(ms);
          stats.perItem.set(def.id, p);
          if (prevItem) recordBigram(ctx.state, prevItem.id, def.id, ms, params);
        }
      }
      if (def && clean) item = def;
    }
    prevItem = item;
    lastOkT = t;
    if (++saveCount % 25 === 0) ctx.save?.();
    noteEl.classList.remove('bad');
    if (!(startT != null && t - startT >= limitMs)) noteEl.textContent = '';
    clearTimeout(gotTimer);
    cur.spans[pos]?.querySelector('.got')?.remove();
    cur.spans[pos]?.classList.remove('err');

    if (ch == null) { // Enter: the line is done
      stats.lines++;
      if (t - startT >= limitMs) return finish();
      startLine(t);
      paintHud();
      return;
    }
    pos++;
    at = { failed: false, hinted: false };
    hideRoute();
    paintCursor();
    armHint(false);
    paintHud();
  }

  function onKeyDown(ev) {
    if (!started) {
      if (!ev.repeat && (ev.sig === 'Space' || ev.sig === 'Enter')) begin();
      return;
    }
    if (ev.repeat || ev.sig == null || IGNORED.has(ev.sig)) return;
    const ch = charAt(pos);
    const want = ch == null ? 'Enter' : expectedSig(ch);
    // A space or a line end typed while Shift is still down from a capital is still a space.
    const got = ev.sig === 'S-Space' ? 'Space' : ev.sig === 'S-Enter' ? 'Enter' : ev.sig;
    if (got === want) rightKey(ev.t);
    else wrongKey(got);
  }

  // ------------------------------------------------------------ lifecycle
  function begin() {
    started = true;
    el.classList.remove('waiting');
    startT = performance.now();
    startLine();
    paintHud();
    hudTimer = setInterval(paintHud, 500);
  }

  function cleanup() {
    clearTimeout(hintTimer);
    clearTimeout(gotTimer);
    clearInterval(hudTimer);
    delete el.dataset.expect;
  }

  function finish() {
    if (finished) return;
    finished = true;
    cleanup();
    ctx.save?.();
    onDone?.(summary());
  }

  function summary() {
    const typedMs = stats.firstT != null && stats.lastT != null ? stats.lastT - stats.firstT : 0;
    const wpm = wpmOf(stats.chars, typedMs);
    const accuracy = stats.trials ? stats.clean / stats.trials : null;

    // Slowest items this session, relative to their own flow target (two timed presses or more).
    const slow = [...stats.perItem.values()].filter((p) => p.ms.length >= 2).map((p) => {
      const gm = Math.exp(p.ms.reduce((s, x) => s + Math.log(x), 0) / p.ms.length);
      const target = targetMs(ctx.state, p.def, 'flow', params);
      return { def: p.def, ms: gm, target, ratio: gm / target, n: p.ms.length };
    }).sort((a, b) => b.ratio - a.ratio).slice(0, 5);
    const transitions = slowTransitions(ctx.state, { top: 3 });
    const name = (id) => itemById(id)?.prompt ?? id.split(':').slice(1).join(':');

    const cards = [];
    if (slow.length) {
      const over = slow.filter((s) => s.ratio > 1);
      cards.push({ title: 'Slowest against target', lines: over.length
        ? over.map((s) => `${s.def.prompt}  ${fmtMs(s.ms)} vs ${fmtMs(s.target)} target (${s.ratio.toFixed(1)}x, ${s.n} presses) · ${describePath(bestPath(s.def.sig, s.def.layer))}`)
        : ['Every character timed at least twice was at or under its flow target.'] });
    }
    cards.push({ title: 'Slowest transitions', lines: transitions.length
      ? transitions.map((x) => `${name(x.prev)} then ${name(x.cur)}  ${fmtMs(x.ms)}, ${x.ratio.toFixed(1)}x the second key's usual time (${x.n} times)`)
      : ['None yet: a pair needs at least 4 clean timed presses across sessions before it is ranked.'] });
    const thumbSlips = stats.thumb.Space.slips + stats.thumb.Enter.slips;
    if (thumbSlips) {
      const lines = [];
      for (const [key, layer] of Object.entries(THUMB_LAYER)) {
        const t = stats.thumb[key];
        if (!t.slips) continue;
        lines.push(`${key}: ${t.slips} wrong key${t.slips > 1 ? 's' : ''}, ${t.roll} rolled into ${layer} (a ${layer} key came out), ${t.missed} where the tap did not register.`);
      }
      if (stats.thumb.Space.roll + stats.thumb.Enter.roll) lines.push('A roll means the thumb was still down when the next key went in. Let the thumb up before the next key.');
      if (!ctx.hid?.linked) lines.push('Without the USB link the page sees only what the keyboard sent, not which keys were down.');
      cards.push({ title: 'Thumb keys', lines });
    }
    if (stats.missed.size) cards.push({ title: 'Missed', lines: [[...stats.missed.values()].map((d) => d.prompt).join('  ')] });

    const lines = [
      `${Math.round(wpm)} wpm net over ${stats.lines} line${stats.lines === 1 ? '' : 's'} (${stats.chars} characters, ${fmtMs(typedMs)})`,
      `${stats.clean} of ${stats.trials} characters right first time (${fmtPct(accuracy)})`,
      `median ${fmtMs(median(stats.times))} between keys`,
    ];
    if (stats.digits && !ctx.hid?.linked) lines.push(`${stats.digits} digits were typed but not scored: the page cannot tell the NUM layer from the number row.`);

    return {
      kind: 'text', title, corpus,
      trials: stats.trials, clean: stats.clean, accuracy, medianMs: median(stats.times),
      wpm, chars: stats.chars, lines: lines, lineCount: stats.lines, typedMs,
      errors: stats.errors, levelUps: stats.levelUps, missed: [...stats.missed.values()],
      thumb: structuredClone(stats.thumb), slowest: slow, transitions, cards,
    };
  }

  return {
    id: 'text', title, el,
    start() {
      el.classList.add('waiting');
      kindEl.textContent = corpus === 'prose' ? 'Prose' : 'Python and C++';
      mount(lineEl, h('span.title', title));
      nextEl.textContent = `Type each line. Space with the Space thumb; finish each line with Enter (shown as ${showChar('\n')}). Indentation is not typed.`;
      noteEl.textContent = `A wrong key stops the cursor until the right one comes; Backspace does nothing. About ${minutes < 1 ? Math.round(minutes * 60) + ' seconds' : minutes + ' minutes'}, then the line in progress is finished.${ctx.hid?.linked ? '' : ' Digits are not scored: without the USB link the page cannot tell the NUM layer from the number row.'}`;
      routeEl.textContent = 'Tap Space to start';
      routeEl.classList.add('on');
      board.show({ layer: corpus === 'prose' ? 'BASE' : 'SYM' });
    },
    onInput(ev) {
      if (finished) return;
      if (ev.type === 'key' && ev.phase === 'down') onKeyDown(ev);
      else if (ev.type === 'focus') {
        if (!ev.on) { lastOkT = null; clearTimeout(hintTimer); } // focus lost: stop the clock and the hint
        else if (started && !finished) armHint(false);
      }
      else if (ev.type === 'hid') board.press(ctx.hid.pressed);
    },
    stop() {
      const s = summary();
      finished = true;
      cleanup();
      ctx.save?.();
      return s;
    },
  };
}
