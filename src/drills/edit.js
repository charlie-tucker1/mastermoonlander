// Text surgery: the navigation layer in real use. A small editing goal appears over a real
// <textarea>; the learner moves, selects, cuts and types with the NAV layer, and the drill checks
// the END STATE of the field (caret, selection, text), never which keys were used (the idea
// borrowed from vim-be-good, research/02). Keys are still recorded as flow observations of the
// nav items, and a model of how the browser moves the caret gives an estimated par: the fewest
// presses that would have reached the goal.
//
// Pure parts (caret model, par search, task generation, coaching) are module-level exports so
// tests/edit.test.js can check them in Node.

import { h, mount, fmtMs, fmtPct, median } from '../ui.js';
import { itemById } from '../items.js';
import { recordBigram } from '../model.js';
import { bestPath, describePath } from '../resolve.js';
import { prettySig } from '../signature.js';
import { BINDINGS, LAYER_HOLD, keyName, legendOf, tapOf } from '../layout.js';
import { PASSAGES } from '../content/editing.js';

// ------------------------------------------------------------------ the caret model

/** The ten caret motions the par search may use. Each also exists with Shift (selection). */
export const MOTIONS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'C-ArrowLeft', 'C-ArrowRight', 'C-Home', 'C-End'];

/** 'ArrowRight' -> 'S-ArrowRight', 'C-ArrowRight' -> 'C-S-ArrowRight' (the app's modifier order). */
export const shiftSig = (m) => (m.startsWith('C-') ? 'C-S-' + m.slice(2) : 'S-' + m);

/**
 * Whose rules the caret follows here. Two are MEASURED: every caret position of every passage,
 * each of the ten motions, pressed with real keys in the browser (tests/fixtures/caret-moves.json
 * holds the word jumps; tests/edit.test.js checks the model against all of them):
 *   'firefox'   Firefox 162 on Linux
 *   'chromium'  Chromium 158 on Linux
 * One is not measured: 'windows', any browser on Windows, where Ctrl+Right stops at the START of
 * the next word. Anything else is treated as its engine on Linux.
 */
export function wordModelFor(ua = '') {
  if (/Windows/i.test(ua)) return 'windows';
  return /Firefox\//.test(ua) ? 'firefox' : 'chromium';
}
export const MODEL_NAME = { firefox: 'Firefox on Linux', chromium: 'Chromium on Linux', windows: 'Windows' };
/** The word-jump rule in a few words, for the drill's opening note. */
export const WORD_RULE = {
  firefox: 'Ctrl + → stops after a word and the signs stuck to it, Ctrl + ← at word starts',
  chromium: 'Ctrl + → stops at the end of each word and each run of signs, and Ctrl + ← stays on its line',
  windows: 'Ctrl + → stops at the start of the next word; this one is assumed, not measured',
};

const isWordChar = (c) => /[A-Za-z0-9_]/.test(c);

/**
 * Character classes: 's' space or line break, 'w' word, 'p' punctuation. An apostrophe between
 * letters and a dot between digits stay inside the word ("can't", "3.14"), as Chrome treats them;
 * a dot between letters does not ("self.w" is three stops).
 */
export function classesOf(text) {
  const out = new Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === ' ' || c === '\n' || c === '\t' || c === '\r') out[i] = 's';
    else if (isWordChar(c)) out[i] = 'w';
    else if (c === "'" && /[A-Za-z]/.test(text[i - 1] ?? '') && /[A-Za-z]/.test(text[i + 1] ?? '')) out[i] = 'w';
    else if (c === '.' && /[0-9]/.test(text[i - 1] ?? '') && /[0-9]/.test(text[i + 1] ?? '')) out[i] = 'w';
    else out[i] = 'p';
  }
  return out;
}

/** Line starts and a per-offset line index for a text. */
export function lineInfo(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  const lineAt = new Int32Array(text.length + 1);
  let l = 0;
  for (let p = 0; p <= text.length; p++) {
    while (l + 1 < starts.length && starts[l + 1] <= p) l++;
    lineAt[p] = l;
  }
  const endOf = (i) => (i + 1 < starts.length ? starts[i + 1] - 1 : text.length);
  return { starts, lineAt, endOf, count: starts.length };
}

// Firefox's own classes for a word jump: white space, punctuation, word. The underscore and the
// modifier symbols (^ and `) count as word characters; every other sign is punctuation.
const geckoSpace = (c) => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';
const geckoPunct = (c) => !geckoSpace(c) && !/[\p{L}\p{N}\p{M}\p{Sk}_]/u.test(c);

/**
 * One Ctrl+Left (fwd false) or Ctrl+Right in Firefox on Linux. In words: going right it stops at
 * the end of a word together with the punctuation stuck to it ("mean(" is one stop, then
 * "values):"); a sign standing alone between spaces ("=", "<<") is not a stop; going left it
 * stops at word starts. It never passes a line break once it has passed anything but space.
 */
function geckoWord(text, lines, pos, fwd) {
  const n = text.length;
  const st = { atStart: true, saw: false, lastP: false, lastW: false, seenWord: false };
  const update = (p, w) => { st.lastP = p; st.lastW = w; if (w) st.seenWord = false; else if (!p) st.seenWord = true; st.atStart = false; };
  const betweenPunct = (punctAfter) => {
    if (st.lastW) return true;                       // between white space and punctuation: always
    const afterPunct = fwd ? st.lastP : punctAfter;  // otherwise only AFTER punctuation,
    return afterPunct ? st.seenWord : false;         // and only if a word character came since the last space
  };
  const stopAt = (c) => {
    const p = geckoPunct(c);
    const w = geckoSpace(c);
    if (!w && !st.saw) { st.saw = true; update(p, w); return false; }
    if (!st.atStart && (p !== st.lastP ? betweenPunct(p) : st.saw && w && !st.lastW)) return true;
    update(p, w);
    return false;
  };
  let at = pos;
  for (;;) {
    if (fwd) {
      if (at >= n) return n;
      const l = lines.lineAt[at];
      const lineEnd = l + 1 < lines.count ? lines.starts[l + 1] : n; // a line with its line break
      for (let j = at; j < lineEnd; j++) if (stopAt(text[j])) return j;
      if (lineEnd >= n) return n;
      if (st.saw) return lineEnd;
      at = lineEnd;
    } else {
      if (at <= 0) return 0;
      const lineStart = lines.starts[lines.lineAt[at - 1]];
      for (let j = at - 1; j >= lineStart; j--) if (stopAt(text[j])) return j + 1;
      if (lineStart <= 0) return 0;
      if (st.saw) return lineStart;
      at = lineStart;
    }
  }
}

/**
 * One Ctrl+Left or Ctrl+Right in Chromium on Linux: runs of the three classes above, with what
 * the measurements added. A line break is a hard stop: Ctrl+Left never goes above the start of
 * its line (at a line start it does not move), and Ctrl+Right from a line end goes only to the
 * start of the next line unless that line is indented. An underscore next to punctuation is
 * part of the punctuation run ("__init__(" is one stop).
 */
function blinkWord(text, cls, pos, fwd) {
  const n = text.length;
  let p = pos;
  if (fwd) {
    if (p < n && text[p] === '\n' && p + 1 < n && text[p + 1] !== ' ') return p + 1;
    while (p < n && cls[p] === 's') p++;
    if (p < n) {
      const c = cls[p];
      while (p < n && cls[p] === c) p++;
      if (c === 'w' && text[p - 1] === '_' && p < n && cls[p] === 'p') while (p < n && cls[p] === 'p') p++;
      else if (c === 'p' && p < n && text[p] === '_') while (p < n && cls[p] === 'w') p++;
    }
    return p;
  }
  while (p > 0 && text[p - 1] === ' ') p--;
  if (p > 0 && text[p - 1] === '\n') return p;
  if (p > 0) {
    const c = cls[p - 1];
    while (p > 0 && cls[p - 1] === c) p--;
    // "__init__(|" goes back to the start of "__init__", but "data_(|" stops before the "(".
    if (c === 'p' && p > 0 && cls[p - 1] === 'w') {
      let ws = p;
      while (ws > 0 && cls[ws - 1] === 'w') ws--;
      if (text[ws] === '_') p = ws;
    }
  }
  return p;
}

/** The Windows rule (not measured): left to the start of a run, right to the start of the next. */
function windowsWord(cls, n, pos, fwd) {
  const sp = (i) => cls[i] === 's';
  let p = pos;
  if (fwd) {
    if (p < n && !sp(p)) { const c = cls[p]; while (p < n && cls[p] === c) p++; }
    while (p < n && sp(p)) p++;
    return p;
  }
  while (p > 0 && sp(p - 1)) p--;
  if (p > 0) { const c = cls[p - 1]; while (p > 0 && cls[p - 1] === c) p--; }
  return p;
}

/**
 * A prepared text for repeated motion queries: `model` is 'firefox', 'chromium' or 'windows'
 * (wordModelFor). The word jumps are worked out once per text, for every caret position.
 */
export function caretModel(text, model = 'chromium') {
  const n = text.length;
  const cls = classesOf(text);
  const lines = lineInfo(text);
  const word = (pos, fwd) => (model === 'firefox' ? geckoWord(text, lines, pos, fwd)
    : model === 'windows' ? windowsWord(cls, n, pos, fwd) : blinkWord(text, cls, pos, fwd));
  const wordLeft = new Int32Array(n + 1);
  const wordRight = new Int32Array(n + 1);
  for (let p = 0; p <= n; p++) { wordLeft[p] = word(p, false); wordRight[p] = word(p, true); }
  return { text, n, cls, lines, model, wordLeft, wordRight };
}

/**
 * One caret motion. `goal` is the remembered column for Up/Down (-1 when none): browsers keep
 * it across consecutive vertical moves and drop it on any other motion.
 * Returns { pos, goal }.
 */
export function move(cm, pos, goal, motion) {
  const { n, lines } = cm;
  const l = lines.lineAt[pos];
  if (motion === 'ArrowUp' || motion === 'ArrowDown') {
    const col = goal >= 0 ? goal : pos - lines.starts[l];
    const t = motion === 'ArrowUp' ? l - 1 : l + 1;
    // Up on the first line goes to the start of the text, Down on the last line to its end.
    // Firefox then takes the column of that new place; Chromium keeps the remembered one.
    if (t < 0) return { pos: 0, goal: cm.model === 'firefox' ? -1 : col };
    if (t >= lines.count) return { pos: n, goal: cm.model === 'firefox' ? -1 : col };
    const len = lines.endOf(t) - lines.starts[t];
    return { pos: lines.starts[t] + Math.min(col, len), goal: col };
  }
  let to;
  switch (motion) {
    case 'ArrowLeft': to = Math.max(0, pos - 1); break;
    case 'ArrowRight': to = Math.min(n, pos + 1); break;
    case 'Home': to = lines.starts[l]; break;
    case 'End': to = lines.endOf(l); break;
    case 'C-Home': to = 0; break;
    case 'C-End': to = n; break;
    case 'C-ArrowLeft': to = cm.wordLeft[pos]; break;
    case 'C-ArrowRight': to = cm.wordRight[pos]; break;
    default: return { pos, goal };
  }
  // Chromium drops the remembered column only when the caret actually moved.
  if (to === pos && cm.model === 'chromium') return { pos, goal };
  return { pos: to, goal: -1 };
}

/**
 * Fewest motions from caret `from` to caret `to` (breadth-first search over { pos, goal }).
 * `allowed`: a predicate on motion names (default: all ten). Returns the list of motions, or null.
 */
export function caretPath(cm, from, to, allowed = null) {
  if (from === to) return [];
  const motions = allowed ? MOTIONS.filter(allowed) : MOTIONS;
  const W = 1 + Math.max(...cm.lines.starts.map((s, i) => cm.lines.endOf(i) - s), 0) + 1;
  const key = (p, g) => p * W + (g < 0 ? 0 : Math.min(g, W - 2) + 1);
  const prev = new Map([[key(from, -1), null]]);
  let frontier = [[from, -1]];
  while (frontier.length) {
    const next = [];
    for (const [p, g] of frontier) {
      for (const m of motions) {
        const r = move(cm, p, g, m);
        const k = key(r.pos, r.goal);
        if (prev.has(k)) continue;
        prev.set(k, [key(p, g), m]);
        if (r.pos === to) {
          const path = [];
          for (let at = k; prev.get(at); at = prev.get(at)[0]) path.push(prev.get(at)[1]);
          return path.reverse();
        }
        next.push([r.pos, r.goal]);
      }
    }
    frontier = next;
  }
  return null;
}

/**
 * Estimated fewest key presses for a goal, as signatures. A cursor goal is one caret search; a
 * range goal is a caret search to one end of the range, then a Shift search to the other end
 * (both directions tried). `allowedSigs`: a Set of signatures the path may use (null = all).
 * Returns { sigs, presses } or null when the allowed keys cannot reach the goal.
 */
export function parPath(text, from, start, end, { model = 'chromium', allowedSigs = null } = {}) {
  const cm = caretModel(text, model);
  const plain = allowedSigs ? (m) => allowedSigs.has(m) : null;
  const shifted = allowedSigs ? (m) => allowedSigs.has(shiftSig(m)) : null;
  if (start === end) {
    const p = caretPath(cm, from, start, plain);
    return p ? { sigs: p, presses: p.length } : null;
  }
  let best = null;
  for (const [anchor, focus] of [[start, end], [end, start]]) {
    const a = caretPath(cm, from, anchor, plain);
    if (!a) continue;
    const b = caretPath(cm, anchor, focus, shifted);
    if (!b) continue;
    const sigs = [...a, ...b.map(shiftSig)];
    if (!best || sigs.length < best.sigs.length) best = { sigs, presses: sigs.length };
  }
  return best;
}

// ------------------------------------------------------------------ key bookkeeping

// Each motion: the axis it moves on, its direction, and its size of step.
const AXIS = {
  ArrowLeft: ['h', -1, 'char'], 'C-ArrowLeft': ['h', -1, 'word'], Home: ['h', -1, 'line'],
  ArrowRight: ['h', 1, 'char'], 'C-ArrowRight': ['h', 1, 'word'], End: ['h', 1, 'line'],
  ArrowUp: ['v', -1, 'row'], PageUp: ['v', -1, 'page'], 'C-Home': ['v', -1, 'text'],
  ArrowDown: ['v', 1, 'row'], PageDown: ['v', 1, 'page'], 'C-End': ['v', 1, 'text'],
};
/** Direction of a navigation signature, Shift ignored: { axis, dir, step } or null. */
export function directionOf(sig) {
  if (!sig) return null;
  const bare = sig.replace('S-', '');
  const a = AXIS[bare];
  return a ? { axis: a[0], dir: a[1], step: a[2] } : null;
}
const shifted = (sig) => /(^|-)S-/.test(sig);
/**
 * True when `sig` takes back what `prev` just did: the same size of step the other way, both
 * with Shift or both without (→ then ←, Shift+↓ then Shift+↑). That is an overshoot or a
 * correction. A jump followed by a step (Ctrl+End then ↑, End then ←) is a route, not a
 * correction, and so is placing the cursor and then selecting back (→ then Shift+←).
 */
export function isReversal(prev, sig) {
  const a = directionOf(prev);
  const b = directionOf(sig);
  return Boolean(a && b && a.axis === b.axis && a.step === b.step && a.dir !== b.dir && shifted(prev) === shifted(sig));
}

// ------------------------------------------------------------------ tasks

export const KINDS = ['cursor', 'select', 'delete', 'move', 'replace'];

/** Which kinds may come up at the n-th task (0-based): movement first, then the editing kinds. */
export function kindsAt(index) {
  if (index < 4) return ['cursor', 'select'];
  if (index < 8) return ['cursor', 'select', 'delete', 'replace'];
  return KINDS;
}
const KIND_WEIGHT = { cursor: 3, select: 3, delete: 2, move: 1.5, replace: 2 };

export function pickKind(index, rand) {
  const ks = kindsAt(index);
  const total = ks.reduce((s, k) => s + KIND_WEIGHT[k], 0);
  let r = rand() * total;
  for (const k of ks) { r -= KIND_WEIGHT[k]; if (r <= 0) return k; }
  return ks[ks.length - 1];
}

/** Identifier-like words with their offsets: [{ w, s, e, line }]. */
export function wordsOf(text) {
  const { lineAt } = lineInfo(text);
  const out = [];
  for (const m of text.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) out.push({ w: m[0], s: m.index, e: m.index + m[0].length, line: lineAt[m.index] });
  return out;
}

const pick = (xs, rand) => xs[Math.floor(rand() * xs.length)];
/** How a line break inside a marked or selected range is drawn, in the goal and in the field. */
export const NL_MARK = '\u21b5';
const q = (s) => '`' + s + '`';

/** A misspelling of a word: two inner letters swapped, a letter dropped, or one doubled. */
export function misspell(word, rand) {
  for (let tries = 0; tries < 12; tries++) {
    const op = Math.floor(rand() * 3);
    const i = 1 + Math.floor(rand() * (word.length - 2)); // never the first letter
    let out = word;
    if (op === 0 && word[i] !== word[i + 1] && i + 1 < word.length) out = word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2);
    else if (op === 1) out = word.slice(0, i) + word.slice(i + 1);
    else if (op === 2) out = word.slice(0, i + 1) + word[i] + word.slice(i + 1);
    if (out !== word && out.length >= 3) return out;
  }
  return word.slice(0, -1);
}

/**
 * One task from a passage. Fields:
 *   kind, text (the field's starting value), from (starting caret), start, end (the marked range;
 *   equal for a cursor goal), to (the paste spot, move only), insert (the replacement text),
 *   want (the wanted value, editing kinds), line (1-based line of the target), say (instruction).
 * Returns null if the passage has nothing suitable for the kind.
 */
export function makeTask(text, kind, rand) {
  const li = lineInfo(text);
  const words = wordsOf(text).filter((w) => w.w.length >= 2);
  const L = li.count;
  const lineNo = (p) => li.lineAt[p] + 1;
  const base = { kind, text };
  let t = null;

  if (kind === 'cursor') {
    const spots = [];
    for (const w of words) {
      spots.push({ at: w.s, say: `Put the cursor just before ${q(w.w)} on line ${w.line + 1}.` });
      spots.push({ at: w.e, say: `Put the cursor just after ${q(w.w)} on line ${w.line + 1}.` });
    }
    for (let i = 0; i < L; i++) {
      spots.push({ at: li.endOf(i), say: `Put the cursor at the end of line ${i + 1}.` });
      spots.push({ at: li.starts[i], say: `Put the cursor at the start of line ${i + 1}.` });
    }
    // Several spots can share an offset (the end of a word that ends its line); keep the first.
    const s = pick(spots, rand);
    t = { ...base, start: s.at, end: s.at, line: lineNo(s.at), say: s.say };
  } else if (kind === 'select') {
    const choice = Math.floor(rand() * 4);
    if (choice === 0 && words.length) {
      const w = pick(words, rand);
      t = { ...base, start: w.s, end: w.e, line: w.line + 1, say: `Select the word ${q(w.w)} on line ${w.line + 1}.` };
    } else if (choice === 1) {
      const runs = [];
      for (let i = 0; i < words.length; i++) {
        for (const k of [2, 3]) {
          const j = i + k - 1;
          if (j < words.length && words[j].line === words[i].line && words[j].e - words[i].s <= 36) runs.push([words[i], words[j]]);
        }
      }
      if (runs.length) {
        const [a, b] = pick(runs, rand);
        t = { ...base, start: a.s, end: b.e, line: a.line + 1, say: `Select ${q(text.slice(a.s, b.e))} on line ${a.line + 1}.` };
      }
    } else if (choice === 2) {
      const ws = words.filter((w) => li.endOf(w.line) - w.s >= 6);
      if (ws.length) {
        const w = pick(ws, rand);
        t = { ...base, start: w.s, end: li.endOf(w.line), line: w.line + 1, say: `Select from ${q(w.w)} to the end of line ${w.line + 1}.` };
      }
    }
    if (!t && L >= 3) {
      const i = Math.floor(rand() * (L - 1));
      const j = Math.min(L - 2, i + Math.floor(rand() * 2));
      t = { ...base, start: li.starts[i], end: li.starts[j + 1], line: i + 1,
        say: i === j ? `Select line ${i + 1} whole, with its line break (${NL_MARK}).` : `Select lines ${i + 1} to ${j + 1} whole, with the line break after line ${j + 1} (${NL_MARK}).` };
    }
  } else if (kind === 'delete') {
    const choice = Math.floor(rand() * 3);
    if (choice === 0) {
      const ws = words.filter((w) => text[w.e] === ' ');
      if (ws.length) {
        const w = pick(ws, rand);
        t = { ...base, start: w.s, end: w.e + 1, line: w.line + 1, say: `Delete ${q(w.w)} and the space after it, on line ${w.line + 1}.` };
      }
    } else if (choice === 1) {
      const ws = words.filter((w) => w.s > li.starts[w.line] && li.endOf(w.line) - w.s >= 6);
      if (ws.length) {
        const w = pick(ws, rand);
        t = { ...base, start: w.s, end: li.endOf(w.line), line: w.line + 1, say: `Delete from ${q(w.w)} to the end of line ${w.line + 1}.` };
      }
    }
    if (!t) {
      const i = Math.floor(rand() * (L - 1));
      t = { ...base, start: li.starts[i], end: li.starts[i + 1], line: i + 1, say: `Delete line ${i + 1}, with its line break.` };
    }
    t.want = text.slice(0, t.start) + text.slice(t.end);
  } else if (kind === 'move') {
    if (rand() < 0.5 && L >= 3) {
      const i = Math.floor(rand() * (L - 1));
      const dests = [];
      for (let k = 0; k < L; k++) if (k !== i && k !== i + 1) dests.push(k);
      const k = pick(dests, rand);
      // Named by its text, not its number: once the line is cut, every line below it is renumbered.
      const above = text.slice(li.starts[k], li.endOf(k)).trim().split(' ')[0];
      t = { ...base, start: li.starts[i], end: li.starts[i + 1], to: li.starts[k], line: i + 1,
        say: `Move line ${i + 1} to the marker, just above the line that starts ${q(above)}: cut it, paste it there.` };
    } else {
      const ws = words.filter((w) => text[w.e] === ' ');
      const pairs = [];
      for (const a of ws) for (const b of words) if (b.s !== a.s && b.s !== a.e + 1 && (b.s < a.s || b.s > a.e)) pairs.push([a, b]);
      if (!pairs.length) return null;
      const [a, b] = pick(pairs, rand);
      t = { ...base, start: a.s, end: a.e + 1, to: b.s, line: a.line + 1,
        say: `Move ${q(a.w + ' ')} (with its space) to the marker before ${q(b.w)} on line ${b.line + 1}.` };
    }
    const cut = text.slice(t.start, t.end);
    const rest = text.slice(0, t.start) + text.slice(t.end);
    const at = t.to > t.start ? t.to - cut.length : t.to;
    t.want = rest.slice(0, at) + cut + rest.slice(at);
    if (t.want === text) return null;
  } else if (kind === 'replace') {
    const ws = words.filter((w) => /^[A-Za-z]{4,}$/.test(w.w));
    if (!ws.length) return null;
    const w = pick(ws, rand);
    const wrong = misspell(w.w, rand);
    const shown = text.slice(0, w.s) + wrong + text.slice(w.e);
    t = { ...base, text: shown, start: w.s, end: w.s + wrong.length, insert: w.w, want: text, line: w.line + 1,
      say: `Replace ${q(wrong)} with ${q(w.w)} on line ${w.line + 1}.` };
  }
  if (!t) return null;

  // Starting caret: the start or end of a line, away from the target (on the text as shown,
  // which for a replace task is the misspelt one).
  const sl = lineInfo(t.text);
  const starts = [];
  for (let i = 0; i < sl.count; i++) { starts.push(sl.starts[i]); starts.push(sl.endOf(i)); }
  const far = starts.filter((p) => p !== t.start && p !== t.end && sl.lineAt[p] !== sl.lineAt[t.start]);
  t.from = pick(far.length ? far : starts, rand);
  return t;
}

/** The goal as the end-to-end tests read it from el.dataset.expect. */
export function expectOf(task) {
  const out = { kind: task.kind, start: task.start, end: task.end };
  if (task.insert != null) out.text = task.insert;
  if (task.to != null) out.to = task.to;
  return out;
}

/** Has the field reached the task's goal? */
export function goalMet(task, { value, selStart, selEnd }) {
  if (task.kind === 'cursor') return value === task.text && selStart === task.start && selEnd === task.start;
  if (task.kind === 'select') return value === task.text && selStart === task.start && selEnd === task.end;
  return value === task.want;
}

/** The 0-based lines of `text` whose line break lies inside the range [start, end). */
export function breaksIn(text, start, end) {
  const out = [];
  let line = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '\n') continue;
    if (i >= start && i < end) out.push(line);
    line++;
  }
  return out;
}

const NEAR_MAX = 12; // a difference longer than this is not a near miss

/**
 * A selection that is not the goal but differs from it only by white space the eye passes over:
 * a line break, a space, indentation. Browsers draw a selected line break differently (Firefox
 * draws nothing for it), so the drill says it in words.
 * `sel`: { value, selStart, selEnd, selDir }. Returns null, or
 *   { missing: [phrases], extra: [phrases], text: the sentence,
 *     fixSig: the one key that would put it right ('S-ArrowRight' or 'S-ArrowLeft') or null,
 *     fixVerb: 'takes it' | 'gives it back' }.
 */
export function nearMiss(task, sel) {
  if (task.kind !== 'select' || sel.value !== task.text) return null;
  const { selStart: a0, selEnd: a1 } = sel;
  const { start: g0, end: g1, text } = task;
  if (a0 === a1 || (a0 === g0 && a1 === g1)) return null;
  if (!(a0 < g1 && g0 < a1)) return null; // the selection and the goal do not overlap
  const pieces = [];
  if (a0 > g0) pieces.push({ s: g0, e: a0, side: 'start', missing: true });
  if (a0 < g0) pieces.push({ s: a0, e: g0, side: 'start', missing: false });
  if (a1 < g1) pieces.push({ s: a1, e: g1, side: 'end', missing: true });
  if (a1 > g1) pieces.push({ s: g1, e: a1, side: 'end', missing: false });
  const total = pieces.reduce((n, p) => n + (p.e - p.s), 0);
  if (total > NEAR_MAX || pieces.some((p) => /[^ \n]/.test(text.slice(p.s, p.e)))) return null;

  const li = lineInfo(text);
  const phrase = (p) => {
    const t = text.slice(p.s, p.e);
    const breaks = t.split('\n').length - 1;
    const spaces = t.length - breaks;
    const line = li.lineAt[p.s];
    const sp = spaces === 1 ? 'the space' : `the ${spaces} spaces`;
    if (!breaks) {
      if (p.s === li.starts[line]) return `${sp} at the start of line ${line + 1}`;
      if (p.e === li.endOf(line)) return `${sp} at the end of line ${line + 1}`;
      const before = text.slice(li.starts[line], p.s).split(' ').filter(Boolean).pop();
      if (before) return `${sp} after ${q(before)} on line ${line + 1}`;
      const next = text.slice(p.e, li.endOf(line)).split(' ').filter(Boolean)[0];
      return next ? `${sp} before ${q(next)} on line ${line + 1}` : `${sp} on line ${line + 1}`;
    }
    const br = breaks === 1 ? `the line break after line ${line + 1}` : `the ${breaks} line breaks after line ${line + 1}`;
    return spaces ? `${br} and ${sp} next to it` : br;
  };
  const missing = pieces.filter((p) => p.missing).map(phrase);
  const extra = pieces.filter((p) => !p.missing).map(phrase);
  const parts = [];
  if (missing.length) parts.push(`not selected yet: ${missing.join(' and ')}`);
  if (extra.length) parts.push(`selected, but not part of the goal: ${extra.join(' and ')}`);
  const said = parts.join('; ');

  // One character off at the end that moves: one Shift + arrow puts it right.
  let fixSig = null;
  let fixVerb = '';
  if (pieces.length === 1 && total === 1) {
    const [p] = pieces;
    const movingEnd = sel.selDir === 'backward' ? 'start' : 'end';
    if (p.side === movingEnd) {
      const outward = p.side === 'end' ? 'S-ArrowRight' : 'S-ArrowLeft';
      const inward = p.side === 'end' ? 'S-ArrowLeft' : 'S-ArrowRight';
      fixSig = p.missing ? outward : inward;
      fixVerb = p.missing ? 'takes it' : 'gives it back';
    }
  }
  return { missing, extra, fixSig, fixVerb, text: `Almost. ${said[0].toUpperCase()}${said.slice(1)}.` };
}

/** What an edit did to a text: where, the text removed and the text put in. */
export function editDiff(before, after) {
  const max = Math.min(before.length, after.length);
  let p = 0;
  while (p < max && before[p] === after[p]) p++;
  let t = 0;
  while (t < max - p && before[before.length - 1 - t] === after[after.length - 1 - t]) t++;
  return { at: p, removed: before.slice(p, before.length - t), inserted: after.slice(p, after.length - t) };
}

const LOCKED = 'The text is locked for this goal: only moving and selecting count.';
const TYPED = { Space: ' ', Enter: '\n', Tab: '\t' };
/** The character a key's tap puts into a text field, or null. */
function typedBy(em) {
  const tap = tapOf(em);
  if (tap?.type !== 'key' || tap.mods?.length) return null;
  return tap.char ? tap.key : TYPED[tap.key] ?? null;
}

/**
 * What to say when a goal that only wants moving or selecting had its text changed (and put
 * back). A lone character is almost always the navigation layer not being on: the thumb was
 * tapped instead of held, or came up before the key went down, so the key sent its own letter.
 * `diff`: what editDiff returned, with `inserted` taken from the input event where the browser
 * gave it (the two texts alone cannot tell a space typed over a selection that starts with one).
 */
export function strayNote({ removed, inserted }) {
  const thumb = LAYER_HOLD.NAV;
  const hold = keyName(thumb);
  if (inserted.length === 1) {
    const shown = inserted === ' ' ? 'A space' : inserted === '\n' ? 'A line break' : q(inserted);
    const k = BINDINGS.BASE.findIndex((em) => typedBy(em) === inserted || typedBy(em) === inserted.toLowerCase());
    if (k === thumb) return `${shown} was typed and taken back: ${hold} was tapped, not held (it was let go too soon). ${LOCKED}`;
    const nav = k >= 0 ? BINDINGS.NAV?.[k] : null;
    if (nav) {
      // All the page can know: the layer was not on for this key. Which of the two it was, it cannot see.
      return `${shown} was typed and taken back. With ${hold} held, the ${keyName(k)} key is ${legendOf(nav).replace('\n', ' ')}: ${hold} was not holding the layer when ${keyName(k)} was pressed (it went down after ${keyName(k)}, or was let go before ${keyName(k)} came up). ${LOCKED}`;
    }
    return `${shown} was typed and taken back. ${LOCKED}`;
  }
  if (!inserted && removed) return `${removed.length === 1 ? 'A character was' : 'Text was'} deleted and put back. ${LOCKED}`;
  return `The change was undone. ${LOCKED}`;
}

/** A route as the learner reads it: '↓ · Shift + ↓ ×2'. */
export function routeText(sigs) {
  const runs = [];
  for (const sig of sigs) {
    const last = runs[runs.length - 1];
    if (last && last.sig === sig) last.n++;
    else runs.push({ sig, n: 1 });
  }
  return runs.map((r) => prettySig(r.sig) + (r.n > 1 ? ` \u00d7${r.n}` : '')).join(' \u00b7 ');
}

/**
 * Coaching from the session: keys the learner never pressed that would have shortened the
 * estimated best route. `done`: finished cursor/select tasks { text, from, start, end }.
 * `used`: Set of signatures pressed this session. Returns [{ sig, saved, tasks }], biggest first.
 */
export function unusedKeyAdvice(done, used, model = 'chromium') {
  const all = [...MOTIONS, ...MOTIONS.map(shiftSig)];
  const have = new Set([...used, 'ArrowLeft', 'ArrowRight', 'S-ArrowLeft', 'S-ArrowRight']);
  const unused = all.filter((s) => !have.has(s));
  const out = [];
  const baseline = done.map((t) => parPath(t.text, t.from, t.start, t.end, { model, allowedSigs: have }));
  const full = done.map((t) => parPath(t.text, t.from, t.start, t.end, { model }));
  for (const sig of unused) {
    let saved = 0;
    let tasks = 0;
    done.forEach((t, i) => {
      if (!full[i]?.sigs.includes(sig) || !baseline[i]) return;
      const withIt = parPath(t.text, t.from, t.start, t.end, { model, allowedSigs: new Set([...have, sig]) });
      const d = baseline[i].presses - (withIt?.presses ?? baseline[i].presses);
      if (d > 0) { saved += d; tasks++; }
    });
    if (saved > 0) out.push({ sig, saved, tasks });
  }
  return out.sort((a, b) => b.saved - a.saved);
}

// ------------------------------------------------------------------ the drill

const PAUSE_MS = 900;   // the result of a task stays on screen this long before the next one
const NOTE_MS = 4000;   // a note older than this is cleared by the next key press
const LINE_ROWS = 7;    // the field's height in lines; it grows when the text has more
const FLOW_GAP = 2000;  // a gap longer than this is a pause, not a measurement

export function createEditDrill(ctx, opts) {
  const { title = 'Edit text', minutes = 3, onDone } = opts;
  const plan = [...(opts.plan ?? [])];   // fixed kinds first (used by the scripted test), then random
  const model = wordModelFor(globalThis.navigator?.userAgent ?? '');
  const passages = opts.passages ?? PASSAGES.map((p) => p.text);

  const el = h('div.drill.edit');
  const sayEl = h('div.edit-say');
  const metaEl = h('div.edit-meta');
  const viewEl = h('div.edit-code.edit-view');
  const viewGutter = h('div.edit-gutter');
  const taGutter = h('div.edit-gutter');
  const ta = h('textarea.edit-code.edit-field', { spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', wrap: 'off', rows: 7, 'aria-label': 'Text to edit' });
  // Drawn over the field: a mark for every line break inside the selection. Browsers disagree on
  // how a selected line break looks (Chromium draws a narrow box, Firefox draws nothing), so the
  // field shows it the way the goal does.
  const marksEl = h('div.edit-code.edit-marks', { 'aria-hidden': 'true' });
  const fbEl = h('div.edit-feedback');
  const noteEl = h('div.edit-note');
  mount(el,
    h('div.edit-head', sayEl, metaEl),
    h('div.edit-label', 'Goal'),
    h('div.edit-pane', viewGutter, viewEl),
    h('div.edit-label', 'Your text'),
    h('div.edit-pane', taGutter, h('div.edit-field-wrap', ta, marksEl)),
    fbEl, noteEl);

  const stats = { tasks: [], used: new Set(), reversals: 0, revPairs: new Map(), levelUps: [], records: 0 };
  let cur = null;          // the task in progress
  let started = false;
  let finished = false;
  let lastIdx = -1;
  let startWall = 0;       // session start, wall clock (ctx.now)
  let pauseTimer = null;
  let hudTimer = null;
  let lastSel = { start: 0, end: 0, dir: 'none' };
  let restoring = false;
  let marksKey = null;
  let noteAt = 0;          // when the note line last changed (a key press clears an old note)
  let lastRoute = null;    // the finished goal's shortest route, when more presses were used
  let repeating = false;   // the last key-down was an auto-repeat: the key is being held
  let freshKey = false;    // a key has gone down since this goal appeared (not a repeat carried over)

  // ---------------------------------------------------------------- rendering
  function gutter(elx, n) {
    mount(elx, ...Array.from({ length: n }, (_, i) => h('div', String(i + 1))));
  }

  function renderView(task) {
    const { text, start, end, kind } = task;
    const cls = kind === 'delete' ? 'm-del' : kind === 'replace' ? 'm-fix' : kind === 'move' ? 'm-move' : 'm-sel';
    const caretAt = kind === 'cursor' ? start : kind === 'move' ? task.to : -1;
    const lines = text.split('\n');
    let off = 0;
    const rows = lines.map((line) => {
      const row = h('div.edit-line');
      let buf = '';
      let bufCls = null;
      const flush = () => { if (buf) row.append(bufCls ? h('span.' + bufCls, buf) : document.createTextNode(buf)); buf = ''; };
      for (let i = 0; i <= line.length; i++) {
        const p = off + i;
        if (p === caretAt) { flush(); row.append(h('span.m-caret')); }
        if (i === line.length) break;
        const c = p >= start && p < end ? cls : null;
        if (c !== bufCls) { flush(); bufCls = c; }
        buf += line[i];
      }
      flush();
      // A range that takes the line break: show it at the end of the line.
      const nl = off + line.length;
      if (nl < text.length && nl >= start && nl < end) row.append(h('span.' + cls + '.m-nl', NL_MARK));
      if (!line.length && !row.childNodes.length) row.append(document.createTextNode(' '));
      off += line.length + 1;
      return row;
    });
    mount(viewEl, ...rows);
    gutter(viewGutter, lines.length);
  }

  function syncGutter() {
    const rows = Math.max(1, ta.value.split('\n').length);
    gutter(taGutter, rows);
    // The numbers are a column of their own and do not scroll: the field is as tall as its text.
    ta.style.height = `calc(${Math.max(LINE_ROWS, rows)} * 1.6em + 1.2rem)`;
  }

  /** The line-break marks over the field, for the selection as it is now. */
  function renderMarks() {
    const value = ta.value;
    const s = ta.selectionStart;
    const e = ta.selectionEnd;
    const key = `${s}:${e}:${value}`;
    if (key !== marksKey) {
      marksKey = key;
      const taken = new Set(s === e ? [] : breaksIn(value, s, e));
      mount(marksEl, ...value.split('\n').map((line, i) => h('div.edit-line',
        h('span.m-ghost', line), taken.has(i) ? h('span.m-nl.m-live', NL_MARK) : null)));
    }
    marksEl.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`;
    // A line that reaches the pane's right edge has no room after it: its mark is drawn at the
    // edge instead of out of sight (a field scrolls no further than the end of its longest line).
    const edge = ta.getBoundingClientRect().left + ta.clientWidth;
    for (const mark of marksEl.querySelectorAll('.m-nl')) {
      mark.style.transform = '';
      const over = mark.getBoundingClientRect().right - edge;
      if (over > 0) mark.style.transform = `translateX(${-over}px)`;
    }
  }

  function setNote(text) {
    noteEl.textContent = text;
    noteAt = performance.now();
  }

  // ---------------------------------------------------------------- tasks
  function nextTask() {
    clearTimeout(pauseTimer);
    if (ctx.now() - startWall >= minutes * 60000 && stats.tasks.length) return finish();
    const index = stats.tasks.length;
    let task = null;
    for (let tries = 0; !task && tries < 40; tries++) {
      const kind = plan.length && tries < 20 ? plan[0] : pickKind(index, ctx.rand);
      let i = Math.floor(ctx.rand() * passages.length);
      if (i === lastIdx) i = (i + 1) % passages.length;
      task = makeTask(passages[i], kind, ctx.rand);
      if (task) lastIdx = i;
    }
    if (plan.length) plan.shift();
    if (!task) task = makeTask(passages[0], 'cursor', ctx.rand);
    cur = {
      ...task, presses: 0, firstT: null, lastT: null, prevSig: null, prevItem: null,
      reversals: 0, revPairs: [], undos: 0, locked: 0, par: null,
    };
    if (task.kind === 'cursor' || task.kind === 'select') cur.par = parPath(task.text, task.from, task.start, task.end, { model });
    restoring = true;
    // Emptied first: Firefox keeps the column it remembers for Up and Down until the text changes,
    // and two goals in a row can show the same text.
    ta.value = '';
    ta.value = task.text;
    ta.setSelectionRange(task.from, task.from);
    restoring = false;
    lastSel = { start: task.from, end: task.from, dir: 'none' };
    ta.scrollTop = 0;
    ta.scrollLeft = 0;
    syncGutter();
    renderMarks();
    renderView(task);
    sayEl.textContent = task.say;
    metaEl.textContent = cur.par ? `par ${cur.par.presses} press${cur.par.presses === 1 ? '' : 'es'} (estimate)` : 'no par for edits';
    freshKey = false;
    repeating = false;
    fbEl.textContent = '';
    fbEl.className = 'edit-feedback';
    // What the goal just finished could have cost, while the hands still remember it.
    setNote(lastRoute ? `Last goal: ${lastRoute.presses} presses. A ${lastRoute.par}-press route (estimate): ${routeText(lastRoute.sigs)}.` : '');
    lastRoute = null;
    el.dataset.expect = JSON.stringify(expectOf(task));
    el.dataset.kind = task.kind;
    el.dataset.route = cur.par ? cur.par.sigs.join(' ') : ''; // the route behind par, for the browser tests
    ta.focus();
    paintHud();
  }

  /** `settled`: the keys have stopped (a key came up), as opposed to a change seen in passing. */
  function check(settled = false) {
    if (restoring) return;
    renderMarks();
    if (!cur) return;
    const sel = { value: ta.value, selStart: ta.selectionStart, selEnd: ta.selectionEnd, selDir: ta.selectionDirection };
    if (ta.value === cur.text) lastSel = { start: sel.selStart, end: sel.selEnd, dir: sel.selDir };
    // A held key that repeats sweeps the caret through places it does not stop at: only where it
    // is when the key comes up counts.
    if (goalMet(cur, sel) && (settled || !repeating)) return complete();
    // Off by white space only: say what, since it may not show in the field.
    const near = nearMiss(cur, sel);
    fbEl.className = near ? 'edit-feedback near' : 'edit-feedback';
    fbEl.textContent = !near ? ''
      : near.fixSig ? `${near.text} ${prettySig(near.fixSig)} ${near.fixVerb} (${describePath(bestPath(near.fixSig, 'NAV'))}).`
        : near.text;
  }

  function complete() {
    const task = cur;
    cur = null;
    delete el.dataset.expect;
    // From the first key to the last: with fewer than two presses there is nothing to time.
    const ms = task.presses >= 2 && task.firstT != null ? task.lastT - task.firstT : null;
    const eff = task.par ? (task.presses ? Math.min(1, task.par.presses / task.presses) : 1) : null;
    // A route as short as the best one found is not a correction, whatever pairs it holds
    // (Ctrl+→ then Ctrl+← is the quickest way to the first word of an indented line).
    const withinPar = Boolean(task.par && task.presses <= task.par.presses);
    const reversals = withinPar ? 0 : task.reversals;
    if (reversals) {
      stats.reversals += reversals;
      for (const k of task.revPairs) stats.revPairs.set(k, (stats.revPairs.get(k) ?? 0) + 1);
    }
    const clean = reversals === 0 && task.undos === 0 && task.locked === 0;
    stats.tasks.push({ kind: task.kind, text: task.text, from: task.from, start: task.start, end: task.end, ms, presses: task.presses, par: task.par?.presses ?? null, eff, reversals, clean });
    fbEl.className = 'edit-feedback good';
    fbEl.textContent = `Done · ${task.presses === 0 ? 'no key pressed' : ms == null ? '' : fmtMs(ms) + ' from the first key · '}${task.presses ? `${task.presses} press${task.presses === 1 ? '' : 'es'}` : ''}`
      + (task.par ? ` · par ${task.par.presses} (estimate)` : '');
    setNote('');
    lastRoute = task.par && task.presses > task.par.presses ? { presses: task.presses, par: task.par.presses, sigs: task.par.sigs } : null;
    paintHud();
    pauseTimer = setTimeout(nextTask, PAUSE_MS);
  }

  // ---------------------------------------------------------------- keys
  function onKeyDown(ev) {
    if (!started) {
      // No field has the keyboard yet, so a key here would go to the browser (Firefox opens its
      // Quick Find on / and '): none does.
      ev.native?.preventDefault?.();
      if (!ev.repeat && (ev.sig === 'Space' || ev.sig === 'Enter')) begin();
      return;
    }
    if (ev.sig === 'Tab' || ev.sig === 'S-Tab') ev.native?.preventDefault?.();
    // A key still held from the goal before repeats into this one: it is not a press of this goal
    // and must not move its cursor.
    if (ev.repeat && !freshKey) { ev.native?.preventDefault?.(); return; }
    if (!ev.repeat) freshKey = true;
    repeating = Boolean(ev.repeat);
    if (!cur || ev.sig == null || ev.sig === 'Escape') return;
    if (noteEl.textContent && performance.now() - noteAt > NOTE_MS) setNote('');
    const t = ev.t;
    cur.presses++;
    stats.used.add(ev.sig);
    const gap = cur.lastT == null ? null : t - cur.lastT;
    if (cur.firstT == null) cur.firstT = t;
    cur.lastT = t;
    if (ev.sig === 'C-z' || ev.sig === 'C-y' || ev.sig === 'C-S-z') cur.undos++;
    if (isReversal(cur.prevSig, ev.sig)) {
      cur.reversals++;
      cur.revPairs.push(cur.prevSig.replace('S-', '') + '\u0001' + ev.sig.replace('S-', ''));
    }
    cur.prevSig = ev.sig;
    // A held key repeats: the repeats move the caret (and count as presses) but are not separate
    // acts of the hand, so they are not recorded against the item.
    const def = ev.repeat ? null : itemById('nav:' + ev.sig);
    if (def) {
      const ms = gap != null && gap <= FLOW_GAP ? gap : undefined;
      const res = ctx.record(def, ms != null ? { ok: true, mode: 'flow', ms } : { ok: true, mode: 'flow' });
      stats.records++;
      if (res?.levelAfter > res?.levelBefore) stats.levelUps.push({ def, from: res.levelBefore, to: res.levelAfter });
      if (cur.prevItem && ms != null) {
        recordBigram(ctx.state, cur.prevItem, def.id, ms);
        if (stats.records % 10 === 0) ctx.save?.();
      }
      cur.prevItem = def.id;
    } else {
      cur.prevItem = null;
    }
  }

  // ---------------------------------------------------------------- field events
  // Clicks must not move the caret: the drill is about the keyboard.
  const onMouseDown = (e) => { e.preventDefault(); ta.focus(); };
  const onBlur = () => { if (started && !finished) setTimeout(() => { if (!finished) ta.focus(); }, 0); };
  const onFieldKey = (e) => { if (e.key === 'Tab') e.preventDefault(); };
  const onDrop = (e) => e.preventDefault();
  const onInputEv = (e) => {
    if (restoring) return;
    syncGutter();
    if (!cur) return;
    // For a cursor or select goal the text is fixed: put it back and keep the caret where it was.
    if ((cur.kind === 'cursor' || cur.kind === 'select') && ta.value !== cur.text) {
      const diff = editDiff(cur.text, ta.value);
      // The browser says what was typed; the two texts cannot always (a space over "    b;").
      if (e?.inputType === 'insertText' && e.data?.length === 1) diff.inserted = e.data;
      else if (e?.inputType === 'insertLineBreak') diff.inserted = '\n';
      restoring = true;
      ta.value = cur.text;
      // The same selection, and the same end of it still the one that moves.
      ta.setSelectionRange(Math.min(lastSel.start, cur.text.length), Math.min(lastSel.end, cur.text.length), lastSel.dir);
      restoring = false;
      syncGutter();
      renderMarks();
      cur.locked++;
      setNote(strayNote(diff) + (cur.locked > 1 ? ` (${cur.locked} times in this goal.)` : ''));
      return;
    }
    check();
  };
  const onKeyUp = () => { repeating = false; check(true); };
  const onSelChange = () => { if (document.activeElement === ta) check(); };
  const onScroll = () => renderMarks();
  // On Linux the middle button pastes the last selection into a field, on release.
  const onMouseUp = (e) => { if (e.button === 1) e.preventDefault(); };
  ta.addEventListener('mousedown', onMouseDown);
  ta.addEventListener('mouseup', onMouseUp);
  ta.addEventListener('auxclick', onMouseUp);
  ta.addEventListener('dblclick', onMouseDown);
  ta.addEventListener('blur', onBlur);
  ta.addEventListener('keydown', onFieldKey);
  ta.addEventListener('drop', onDrop);
  ta.addEventListener('dragover', onDrop);
  ta.addEventListener('input', onInputEv);
  ta.addEventListener('keyup', onKeyUp);
  ta.addEventListener('scroll', onScroll);
  document.addEventListener('selectionchange', onSelChange);

  // ---------------------------------------------------------------- HUD, start, end
  function paintHud() {
    const done = stats.tasks;
    const effs = done.filter((x) => x.eff != null).map((x) => x.eff);
    const elapsed = started ? (ctx.now() - startWall) / 1000 : 0;
    ctx.hud?.({
      position: Math.min(elapsed, minutes * 60), length: minutes * 60,
      acc: done.length ? done.filter((x) => x.clean).length / done.length : null,
      ms: median(done.filter((x) => x.ms != null).map((x) => x.ms)),
      extra: `${done.length} edit${done.length === 1 ? '' : 's'}${effs.length ? ' · efficiency ' + fmtPct(median(effs)) : ''}`,
    });
  }

  function begin() {
    started = true;
    startWall = ctx.now();
    el.classList.remove('waiting');
    setNote('');
    ta.disabled = false;
    hudTimer = setInterval(paintHud, 500);
    nextTask();
  }

  function cleanup() {
    finished = true;
    cur = null;
    clearTimeout(pauseTimer);
    clearInterval(hudTimer);
    document.removeEventListener('selectionchange', onSelChange);
    ta.removeEventListener('blur', onBlur);
    delete el.dataset.expect;
    ctx.save?.();
  }

  function finish() {
    if (finished) return;
    cleanup();
    onDone?.(summary());
  }

  function summary() {
    const done = stats.tasks;
    const n = done.length;
    const clean = done.filter((x) => x.clean).length;
    const times = done.filter((x) => x.ms != null).map((x) => x.ms);
    const effs = done.filter((x) => x.eff != null).map((x) => x.eff);
    const lines = [];
    if (!n) lines.push('No edit was finished.');
    else {
      lines.push(`${n} edit${n === 1 ? '' : 's'}, median ${fmtMs(median(times))} from the first key${effs.length ? `, efficiency ${fmtPct(median(effs))} on the ${effs.length} cursor and select goal${effs.length === 1 ? '' : 's'} (fewest presses ÷ presses used; the fewest is an estimate)` : ''}`);
      lines.push(`${clean} of ${n} without a reversal, an undo or a locked-text edit`);
      if (stats.reversals) {
        const top = [...stats.revPairs.entries()].sort((a, b) => b[1] - a[1])[0];
        const [a, b] = top[0].split('\u0001');
        lines.push(`${stats.reversals} reversal${stats.reversals === 1 ? '' : 's'} (a move followed by its opposite, the mark of an overshoot or a correction); most often ${prettySig(a)} then ${prettySig(b)}`);
      }
    }
    const cards = [];
    const par = done.filter((x) => x.kind === 'cursor' || x.kind === 'select');
    if (par.length) {
      const advice = unusedKeyAdvice(par, stats.used, model).slice(0, 4);
      cards.push({
        title: 'Keys that would have helped',
        lines: advice.length
          ? [
            ...advice.map((a) => `${prettySig(a.sig)} (${describePath(bestPath(a.sig, 'NAV'))}) was not used; on ${a.tasks} of the ${par.length} cursor and select goals it would have cut the estimated best route by ${a.saved} press${a.saved === 1 ? '' : 'es'} in total.`),
            `Estimates from a model of how the cursor moves in a text field in ${MODEL_NAME[model]}${model === 'windows' ? ' (not measured)' : ' (measured key by key)'}.`,
          ]
          : ['Every key on the estimated best routes was used at least once this session.'],
      });
    }
    const byKind = KINDS.map((k) => [k, done.filter((x) => x.kind === k)]).filter(([, xs]) => xs.length);
    if (byKind.length) {
      cards.push({
        title: 'By kind',
        lines: byKind.map(([k, xs]) => {
          const e = xs.filter((x) => x.eff != null).map((x) => x.eff);
          return `${k}: ${xs.length}, median ${fmtMs(median(xs.filter((x) => x.ms != null).map((x) => x.ms)))}, median ${median(xs.map((x) => x.presses))} presses${e.length ? `, efficiency ${fmtPct(median(e))}` : ''}`;
        }),
      });
    }
    return {
      kind: 'edit', title,
      trials: n, clean,
      accuracy: n ? clean / n : null,
      medianMs: median(times),
      medianEfficiency: median(effs),
      reversals: stats.reversals,
      errors: {},
      levelUps: stats.levelUps,
      missed: [],
      lines, cards,
      tasks: done.map(({ text: _t, ...rest }) => rest),
    };
  }

  return {
    id: 'edit', title, el, native: true,
    start() {
      el.classList.add('waiting');
      sayEl.textContent = title;
      metaEl.textContent = '';
      const intro = 'Hold Space for the NAV layer: H J K L are the arrows, Y and O are Home and End, U and I are Page Down and Page Up. '
        + 'Add D for Ctrl and F for Shift. Each goal is checked on the text itself, not on the keys you used.';
      mount(viewEl, h('div.edit-line', intro));
      gutter(viewGutter, 0);
      ta.value = '';
      ta.disabled = true;
      syncGutter();
      renderMarks();
      fbEl.textContent = 'Tap Space to start';
      noteEl.textContent = `Mouse clicks in the text field do not move the cursor. Par is an estimate of the fewest presses, from a model of how the cursor moves in ${MODEL_NAME[model]} (${WORD_RULE[model]}). About ${minutes} min; the last goal is finished before it ends.`;
    },
    onInput(ev) {
      if (finished) return;
      if (ev.type === 'key' && ev.phase === 'down') onKeyDown(ev);
    },
    stop() {
      const s = summary();
      cleanup();
      return s;
    },
  };
}
