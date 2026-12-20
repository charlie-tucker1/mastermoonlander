// Home-row-mods lab. On this layout A S D F and J K L ; are letters when tapped and Win Alt Ctrl
// Shift when held. Two things go wrong while learning them: letters turn into shortcuts during
// fast typing, and shortcuts come out as letters. This drill provokes both, names every misfire
// by key and by kind (research/04-learning-science-and-scoring.md, the table of classes A to G),
// and trains the switch between typing and shortcuts.
//
//   Part 1, Rolls (about 40% of the time): lower-case words dense in home-row letters, stop on
//            error. Every key event goes through the misfire scanner.
//   Part 2, Type, then shortcut (about 60%): short pieces of real work, e.g. type "total" then
//            Save, with no pause between typing and the shortcut.
//
// What the page can and cannot know: without the USB link it sees only what the firmware sends
// after deciding tap or hold, so it can name a misfire from what arrives but cannot time how
// long a key was held. With the link it gets the physical presses and measures that too.

import { h, mount, fmtMs, fmtPct, median, showChar } from '../ui.js';
import { createBoard } from '../board.js';
import { bestPath, describePath } from '../resolve.js';
import { classify } from '../diagnose.js';
import { targetMs, recordBigram, priority, dayOf, weightedPick, PARAMS } from '../model.js';
import { prettySig } from '../signature.js';
import { itemById, itemForChar, available, deckById } from '../items.js';
import { HRM, KEYS, BINDINGS, tapOf, parseSig } from '../layout.js';
import { MOD_WORDS, MOD_PHRASES, MOD_SEQUENCES } from '../content/modwords.js';

// The layout's settings (layout/README.md section 10). Shown to the learner and used
// to judge hold times; if the layout changes, change these.
export const SETTINGS = { tappingTerm: 250, pinkyTerm: 300, tapFlow: 100 };

// letter -> { mod, hand, index } for the eight home-row mod keys, read from the layout.
export const HRM_LETTERS = {};
for (const [hand, mods] of Object.entries(HRM)) {
  for (const [mod, index] of Object.entries(mods)) {
    const tap = tapOf(BINDINGS.BASE[index]);
    if (tap?.key) HRM_LETTERS[tap.key] = { mod, hand, index };
  }
}
const MOD_NAME = { Control: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Meta: 'Win' };
const termFor = (letter) => (letter === 'a' || letter === ';' ? SETTINGS.pinkyTerm : SETTINGS.tappingTerm);

// Misfire classes. A to E follow the research table; R and H are two cases the table does not
// list but this drill can see (inferred from the same QMK rules).
export const MISFIRE_CLASSES = {
  A: 'A letter became a modifier: a key was pressed while it was still down.',
  B: 'A letter became a modifier by dwelling: held past the tapping term with no other key.',
  C: 'A shortcut came out as letters: the modifier was on the same hand as the letter.',
  D: 'A shortcut came out as letters: the modifier went down right after typing (tap flow).',
  R: 'A shortcut came out as letters: the modifier was let go before the letter (a roll).',
  E: 'Space rolled into the next letter and acted as the NAV layer.',
  H: 'A modifier from the previous shortcut was still down.',
};
const CLASS_ORDER = ['A', 'D', 'R', 'B', 'C', 'E', 'H'];
// The general error class (src/diagnose.js) recorded for a position lost to each misfire.
const DIAG_OF = { A: 'letter-as-mod', B: 'letter-as-mod', H: 'mod-extra', E: 'layer-miss', C: 'mod-as-letter', D: 'mod-as-letter', R: 'mod-as-letter' };

// The page timestamps a home-row key when the firmware has decided, which for a tap-flow tap is
// at the press. 50 ms on top of the 100 ms rule allows for USB and browser delivery (a judgement).
const FLOW_WINDOW = SETTINGS.tapFlow + 50;
const FAST_MISS_MS = 300;      // "shortcut tried straight after typing" for the separate count
const PAUSE_MS = 2000;         // a gap longer than this is a pause, not a typing interval
const NAV_OUT = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
const MOD_KEYS = new Set(['Control', 'Alt', 'Meta', 'Shift']);

export const charSig = (ch) => (ch === ' ' ? 'Space' : ch);

/** "D (Ctrl)", "; (Win)", "D or K (Ctrl)" for a misfire's key. */
export function keyLabel(key) {
  if (key === 'Space') return 'Space';
  if (key && key.endsWith('?')) {
    const mod = key.slice(0, -1);
    const pair = Object.entries(HRM_LETTERS).filter(([, v]) => v.mod === mod).map(([l]) => l.toUpperCase());
    return `${pair.join(' or ')} (${MOD_NAME[mod] ?? mod})`;
  }
  const info = HRM_LETTERS[key];
  return info ? `${key.toUpperCase()} (${MOD_NAME[info.mod]})` : String(key);
}

// ---------------------------------------------------------------- the misfire scanner (pure)

/** The home-row key most likely behind a misfire of modifier `mod` at `pos` in `text`. */
function attribute(text, pos, mod) {
  for (const i of [pos, pos - 1]) {
    const c = i >= 0 && i < text.length ? text[i] : null;
    if (c && HRM_LETTERS[c] && (!mod || HRM_LETTERS[c].mod === mod)) return c;
  }
  return mod ? `${mod}?` : '?';
}

/**
 * A scanner for one stretch of typing. Feed it every event in order with push(ev); it keeps its
 * own cursor (advanced by each correct key, as the drill's stop-on-error cursor is) and returns
 * the misfires each event reveals: { cls, key, mod, pos, t, got }.
 *   events: { type: 'key', phase: 'down'|'up', key, sig, repeat, t } and { type: 'focus', on, t }
 *   held:   modifiers already down when the stretch began (left over from a shortcut)
 */
export function createMisfireScanner(text, { held = [] } = {}) {
  let pos = 0;
  const open = new Map(); // modifier -> { used, carried }: a bare modifier down that is not yet up
  let lastCapital = false; // the previous key-down was an unwanted capital
  for (const m of held) open.set(m, { used: false, carried: true });
  const found = [];
  const add = (cls, mod, t, got) => {
    const m = { cls, key: cls === 'E' ? 'Space' : attribute(text, pos, mod), mod: mod ?? null, pos, t, got };
    found.push(m);
    return m;
  };
  // A modified character: one misfire per modifier hold, however many characters it spoils.
  const modified = (mod, t, got) => {
    const ep = open.get(mod);
    if (!ep) return [add('A', mod, t, got)]; // the modifier's own key-down was not seen
    if (ep.used) return [];
    ep.used = true;
    return [add(ep.carried ? 'H' : 'A', mod, t, got)];
  };
  return {
    get pos() { return pos; },
    get misfires() { return found; },
    push(ev) {
      if (ev.type === 'focus') {
        // The key-up of any modifier that was down may have gone to another window: forget them,
        // or the next one would be read as a lone modifier or as one "still held".
        open.clear();
        lastCapital = false;
        // A lone Win (A or ; held alone) opens the OS menu and the page loses focus. Switching
        // windows does the same, so it counts only when A or ; is the letter at hand.
        if (ev.on === false && pos < text.length) {
          const near = [text[pos], text[pos - 1]].find((c) => c === 'a' || c === ';');
          if (near) return [add('B', 'Meta', ev.t, '[focus lost]')];
        }
        return [];
      }
      if (ev.type !== 'key' || ev.repeat) return [];
      if (ev.phase === 'up') {
        const ep = MOD_KEYS.has(ev.key) ? open.get(ev.key) : null;
        if (!ep) return [];
        open.delete(ev.key);
        return !ep.used && !ep.carried && pos < text.length ? [add('B', ev.key, ev.t, MOD_NAME[ev.key])] : [];
      }
      if (ev.sig == null) {
        if (MOD_KEYS.has(ev.key) && !open.has(ev.key)) open.set(ev.key, { used: false, carried: false });
        return [];
      }
      if (pos >= text.length) return [];
      const want = charSig(text[pos]);
      if (ev.sig === want) { pos++; return []; }
      const { key, mods } = parseSig(ev.sig);
      const hard = mods.filter((m) => m !== 'Shift');
      if (hard.length) return modified(hard.find((m) => open.has(m)) ?? hard[0], ev.t, ev.sig);
      if (/^[A-Z]$/.test(ev.sig)) {
        // Nothing here is typed in capitals, so a capital usually means a home-row Shift fired.
        // Not when CapsLock is on (no Shift is down then), and not for the second and later
        // capitals of a run, which is Caps Word or CapsLock still doing its job.
        const capsLock = Boolean(ev.native?.getModifierState?.('CapsLock'));
        const shiftDown = ev.mods == null ? true : Boolean(ev.mods & 4);
        const run = lastCapital;
        lastCapital = true;
        if (capsLock || !shiftDown || run) return [];
        return modified('Shift', ev.t, ev.sig);
      }
      lastCapital = false;
      if (want === 'Space' && NAV_OUT.has(key) && !mods.length) return [add('E', null, ev.t, ev.sig)];
      return []; // an ordinary typo
    },
  };
}

/** Run the scanner over a whole event log. */
export function scanMisfires(text, events, opts) {
  const s = createMisfireScanner(text, opts);
  for (const ev of events) s.push(ev);
  return s.misfires;
}

/**
 * A wrong first press on a shortcut step: was it a home-row mod coming out as its letter?
 * `gapMs` is the time since the previous typed letter (null if the step did not follow typing).
 * Returns { cls: 'C'|'D'|'R', key, mod } or null.
 */
export function shortcutMisfire(wantSig, gotSig, { gapMs = null } = {}) {
  const info = HRM_LETTERS[gotSig];
  if (!info) return null;
  const { mods } = parseSig(wantSig);
  if (!mods.includes(info.mod)) return null;
  const path = bestPath(wantSig, 'BASE');
  const tapKey = path ? KEYS[path.tap] : null;
  // Chordal hold forces a tap when the modifier and the key are on the same hand; thumbs are
  // excluded from that rule, so a thumb tap key (Space, Enter) is never "same hand".
  if (tapKey && !tapKey.thumb && tapKey.hand === info.hand) return { cls: 'C', key: gotSig, mod: info.mod };
  if (gapMs != null && gapMs <= FLOW_WINDOW) return { cls: 'D', key: gotSig, mod: info.mod };
  return { cls: 'R', key: gotSig, mod: info.mod };
}

// ---------------------------------------------------------------- the verdict (pure)

/**
 * At most one recommendation: only when one class repeats at least `min` times on the same key.
 * `tally`: { key: { cls: count } }. Returns { key, cls, n, text } or null.
 */
export function recommend(tally, { min = 3 } = {}) {
  let best = null;
  for (const [key, byCls] of Object.entries(tally ?? {})) {
    for (const [cls, n] of Object.entries(byCls)) {
      if (n < min) continue;
      const better = !best || n > best.n || (n === best.n && CLASS_ORDER.indexOf(cls) < CLASS_ORDER.indexOf(best.cls));
      if (better) best = { key, cls, n };
    }
  }
  if (!best) return null;
  const k = keyLabel(best.key);
  const n = best.n;
  const text = {
    A: `${k} turned into a modifier ${n} times while typing. Raise Tap flow from ${SETTINGS.tapFlow} to 150 ms (Oryx, the layout's settings). Change only that, then test again.`,
    B: `${k} was held long enough to send a lone modifier ${n} times. Tap it more briskly; if that keeps happening on later days, raise the tapping term on that key by 50 ms (Oryx, the key's own settings).`,
    C: `Shortcuts came out as letters ${n} times because ${k} was on the same hand as the letter. Use the modifier on the other hand. No setting needs changing.`,
    D: `Shortcuts came out as letters ${n} times on ${k}: it went down within the tap-flow window after typing. Leave a short pause before the shortcut. The setting behind this is Tap flow (${SETTINGS.tapFlow} ms); lowering it makes letters-into-shortcuts more likely, so leave it unless this keeps happening on later days.`,
    R: `Shortcuts came out as letters ${n} times on ${k}: it was let go before the letter. Use the opposite hand and hold a beat longer. Only if it persists, lower the tapping term from ${SETTINGS.tappingTerm} to 220 ms (Oryx, the layout's settings).`,
    E: `Space acted as the NAV layer ${n} times when a space was wanted. Let go of Space before the next letter.`,
    H: `The modifier from the previous shortcut was still down ${n} times. Lift it as soon as the shortcut lands. No setting needs changing.`,
  }[best.cls];
  return { ...best, text };
}

export const NOTHING_TO_CHANGE = 'No kind of misfire repeated 3 times on one key in this session: nothing needs changing.';

// ---------------------------------------------------------------- hold times from the USB link (pure)

/**
 * Physical presses of the home-row keys that came out as their letter, with how long each was
 * held (dwell) and how far it overlapped the next key.
 *   hidEvents: [{ kind: 'down'|'up', key, t }]  (key = trainer key index)
 *   pageDowns: [{ sig, t }]                      every key-down the page saw
 * A press counts as a letter if the page saw that letter between the press and 250 ms after
 * the release (a tap is sent when the firmware decides, at the latest on release).
 */
export function letterPresses(hidEvents, pageDowns) {
  const byIndex = Object.fromEntries(Object.entries(HRM_LETTERS).map(([l, v]) => [v.index, l]));
  const used = new Set();
  const out = [];
  for (let i = 0; i < hidEvents.length; i++) {
    const d = hidEvents[i];
    if (d.kind !== 'down' || byIndex[d.key] == null) continue;
    const letter = byIndex[d.key];
    let up = null;
    let next = null;
    for (let j = i + 1; j < hidEvents.length; j++) {
      const e = hidEvents[j];
      if (!next && e.kind === 'down' && e.key !== d.key) next = e;
      if (e.kind === 'up' && e.key === d.key) { up = e; break; }
      if (e.kind === 'down' && e.key === d.key) break; // a second press: this one never came up
    }
    if (!up) continue;
    const k = pageDowns.findIndex((p, idx) => !used.has(idx) && p.sig === letter && p.t >= d.t - 5 && p.t <= up.t + 250);
    if (k < 0) continue;
    used.add(k);
    out.push({ letter, dwell: up.t - d.t, overlap: next && next.t < up.t ? up.t - next.t : 0 });
  }
  return out;
}

/** Nearest-rank percentile. */
export function percentile(xs, p) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

/** Per letter: { n, median, p95, term, over, overlapped, overlapMedian }. */
export function dwellStats(presses) {
  const out = {};
  for (const letter of Object.keys(HRM_LETTERS)) {
    const mine = presses.filter((p) => p.letter === letter);
    if (!mine.length) continue;
    const d = mine.map((p) => p.dwell);
    const ov = mine.filter((p) => p.overlap > 0).map((p) => p.overlap);
    out[letter] = {
      n: mine.length, median: median(d), p95: percentile(d, 95), term: termFor(letter),
      over: d.filter((x) => x > termFor(letter)).length, overlapped: ov.length, overlapMedian: median(ov),
    };
  }
  return out;
}

// ---------------------------------------------------------------- content (pure)

/** One line of roll practice, about `len` characters, from words and phrases. */
export function rollLine(rand, len = 38) {
  const parts = [];
  let n = 0;
  while (n - 1 < len) { // n counts a space after each part
    const p = rand() < 0.3
      ? MOD_PHRASES[Math.floor(rand() * MOD_PHRASES.length)]
      : MOD_WORDS[Math.floor(rand() * MOD_WORDS.length)];
    if (parts[parts.length - 1] === p) continue;
    parts.push(p);
    n += p.length + 1;
  }
  return parts.join(' ');
}

/** 'total{C-s}' -> [{ kind: 'text', text: 'total' }, { kind: 'chord', sig: 'C-s' }]. */
export function parseSequence(seq) {
  const steps = [];
  const re = /\{([^}]+)\}|([^{]+)/g;
  let m;
  while ((m = re.exec(seq))) steps.push(m[1] ? { kind: 'chord', sig: m[1] } : { kind: 'text', text: m[2] });
  return steps;
}

/**
 * The next piece of work. Half the time a written sequence, weighted by how much its shortcuts
 * need practice; half the time a word and one shortcut chosen by priority, so every available
 * item of the deck comes round. `defs` are the hrm items the page can check now.
 */
export function pickSequence({ rand, defs, weightOf = () => 1, last = null }) {
  const ok = new Set(defs.map((d) => d.sig));
  const written = MOD_SEQUENCES.filter((s) => s.seq !== last && parseSequence(s.seq).every((st) => st.kind === 'text' || ok.has(st.sig)));
  if (written.length && rand() < 0.5) {
    const ws = written.map((s) => parseSequence(s.seq).filter((st) => st.kind === 'chord').reduce((a, st) => a + weightOf(st.sig), 0));
    const s = weightedPick(written, ws, rand);
    return { seq: s.seq, what: s.what, steps: parseSequence(s.seq) };
  }
  const def = weightedPick(defs, defs.map((d) => weightOf(d.sig)), rand);
  const short = MOD_WORDS.filter((w) => w.length >= 3 && w.length <= 6);
  const word = short[Math.floor(rand() * short.length)];
  const before = rand() < 0.6;
  const seq = before ? `${word}{${def.sig}}` : `{${def.sig}}${word}`;
  return { seq, what: before ? `type, then ${def.name}` : `${def.name}, then type`, steps: parseSequence(seq) };
}

// ---------------------------------------------------------------- the drill

export function createModsDrill(ctx, opts) {
  const { title = 'Mods lab', minutes = 3, onDone } = opts;
  const params = ctx.params ?? PARAMS;
  const totalMs = Math.max(0.1, minutes) * 60000;
  const rollsMs = totalMs * 0.4;
  const deck = deckById('hrm');
  const allDefs = deck?.items ?? [];
  const defs = allDefs.filter((d) => available(d, ctx.caps()));
  const leftOut = allDefs.length - defs.length;

  const el = h('div.drill.mods');
  const partEl = h('div.part');
  const lineEl = h('div.line');
  const subEl = h('div.sub');
  const routeEl = h('div.route');
  const fbEl = h('div.feedback');
  const boardWrap = h('div.board-wrap');
  mount(el, h('div.stage', partEl, lineEl, subEl, routeEl, fbEl), boardWrap);
  const board = createBoard(boardWrap);

  const stats = {
    roll: { trials: 0, clean: 0 },
    seq: { trials: 0, clean: 0, shortcuts: 0, shortcutsOk: 0, shortcutsHinted: 0, shortcutsClean: 0, times: [], afterText: 0, fastMiss: 0, done: 0 },
    errors: {}, levelUps: [], missed: new Map(), misfires: [],
    tally: {}, presses: {}, flowTimes: [],
  };
  const hidLog = [];
  const pageDowns = [];
  let phase = 'intro';       // 'intro' | 'rolls' | 'seq' | 'done'
  let t0 = null;             // performance time the timed part began
  let seg = null;            // the typing stretch in progress: { text, pos, scanner, wrongHere }
  let seq = null;            // Part 2: { steps, i, what, seq }
  let step = null;           // Part 2 shortcut step: { def, t0, failed, hinted, got, cls }
  let lastOkT = null;        // time of the previous correct key
  let lastTextT = null;      // time of the previous correct typed character
  let prevItem = null;       // item id of the previous correct character (for transitions)
  let noTime = true;         // the next correct key's interval is not a typing interval
  let lastSeq = null;
  let hintTimer = null;
  let gapTimer = null;
  let tick = null;
  let persisted = false;
  let finished = false;
  const modsDown = new Set();

  const elapsed = () => (t0 == null ? 0 : performance.now() - t0);
  const misfireCount = () => stats.misfires.length;

  function hud() {
    const trials = stats.roll.trials + stats.seq.trials;
    const clean = stats.roll.clean + stats.seq.clean;
    ctx.hud?.({
      position: Math.min(totalMs, elapsed()) / 1000, length: totalMs / 1000,
      acc: trials ? clean / trials : null, ms: median(stats.seq.times),
      extra: `${phase === 'seq' ? 'Part 2 · type, then shortcut' : 'Part 1 · rolls'} · ${misfireCount()} misfire${misfireCount() === 1 ? '' : 's'}`,
    });
  }

  function setExpect(s) {
    if (s == null) delete el.dataset.expect;
    else el.dataset.expect = s;
  }

  function hideHint() {
    clearTimeout(hintTimer);
    routeEl.textContent = '';
    routeEl.classList.remove('on');
    board.show({ layer: 'BASE', quiet: true, pressed: ctx.hid?.linked ? ctx.hid.pressed : null });
  }

  function showHint() {
    if (!step) return;
    const path = bestPath(step.def.sig, 'BASE');
    step.hinted = true;
    board.show({ layer: 'BASE', path });
    routeEl.textContent = describePath(path);
    routeEl.classList.add('on');
  }

  // ------------------------------------------------------------ misfires
  function noteMisfire(m, segText) {
    stats.misfires.push(m);
    const byCls = (stats.tally[m.key] ??= {});
    byCls[m.cls] = (byCls[m.cls] ?? 0) + 1;
    if (HRM_LETTERS[m.key]) stats.presses[m.key] = (stats.presses[m.key] ?? 0) + 1;
    fbEl.className = 'feedback bad';
    fbEl.textContent = misfireText(m, segText);
  }

  function misfireText(m, segText) {
    const want = segText != null && m.pos < segText.length ? showChar(segText[m.pos]) : null;
    const k = keyLabel(m.key);
    switch (m.cls) {
      case 'A': return `${prettySig(m.got)} arrived${want ? ` where ${want} was expected` : ''}: ${k} acted as ${MOD_NAME[m.mod] ?? m.mod}. (${m.cls})`;
      case 'B': return m.got === '[focus lost]'
        ? `The page lost focus while ${k} was the key at hand: a lone Win press does this (so does switching windows). (B)`
        : `A lone ${MOD_NAME[m.mod]} arrived and no letter: ${k} was held past the tapping term. (B)`;
      case 'E': return `${prettySig(m.got)} arrived where a space was expected: Space acted as the NAV layer. (E)`;
      case 'H': return `${prettySig(m.got)} arrived: the ${MOD_NAME[m.mod] ?? m.mod} from the shortcut was still down. (H)`;
      case 'C': return `${m.got} arrived: ${k} came out as its letter, on the same hand as the key. (C)`;
      case 'D': return `${m.got} arrived ${Math.round(m.gap)} ms after the last letter: ${k} came out as its letter (tap flow). (D)`;
      default: return `${m.got} arrived: ${k} came out as its letter; it was let go too soon. (R)`;
    }
  }

  // ------------------------------------------------------------ typing (both parts)
  function startSegment(text) {
    seg = { text, pos: 0, wrongHere: false, scanner: createMisfireScanner(text, { held: [...modsDown].filter((m) => m !== 'Shift') }) };
    noTime = true;
  }

  function paintRoll() {
    const { text, pos, wrongHere } = seg;
    mount(lineEl,
      h('span.done', text.slice(0, pos)),
      h('span.cur' + (wrongHere ? '.bad' : ''), showChar(text[pos] ?? '')),
      h('span.rest', text.slice(pos + 1)));
  }

  function missAt(def, got, cls, part) {
    seg.wrongHere = true;
    stats[part].trials++;
    stats.errors[cls] = (stats.errors[cls] ?? 0) + 1;
    if (def) ctx.record(def, { ok: false, mode: 'flow', got, cls });
    noTime = true;
  }

  /** One event while typing. Returns true when the stretch is complete. */
  function typeEvent(ev, part) {
    const fresh = seg.scanner.push(ev);
    for (const m of fresh) {
      noteMisfire(m, seg.text);
      if (!seg.wrongHere && m.pos === seg.pos) missAt(itemForChar(seg.text[seg.pos]), m.got, DIAG_OF[m.cls], part);
    }
    if (ev.type !== 'key' || ev.phase !== 'down' || ev.repeat || ev.sig == null) return false;
    const ch = seg.text[seg.pos];
    const want = charSig(ch);
    const def = itemForChar(ch);
    if (ev.sig === want) {
      if (!seg.wrongHere) {
        stats[part].trials++;
        stats[part].clean++;
        if (def) {
          const gap = lastOkT == null ? null : ev.t - lastOkT;
          const timed = !noTime && gap != null && gap <= PAUSE_MS;
          ctx.record(def, timed ? { ok: true, ms: gap, mode: 'flow' } : { ok: true, mode: 'flow' });
          // Plain letters are the speed baseline here, not something being learned: not listed.
          if (timed) {
            stats.flowTimes.push(gap);
            if (prevItem) recordBigram(ctx.state, prevItem, def.id, gap, params);
          }
        }
      }
      if (HRM_LETTERS[ch]) stats.presses[ch] = (stats.presses[ch] ?? 0) + 1;
      prevItem = def?.id ?? null;
      lastOkT = ev.t;
      lastTextT = ev.t;
      noTime = false;
      seg.pos++;
      seg.wrongHere = false;
      if (!fresh.length) { fbEl.className = 'feedback'; fbEl.textContent = ''; }
      return seg.pos >= seg.text.length;
    }
    if (!seg.wrongHere) {
      const cls = classify(want, ev.sig, 'BASE');
      missAt(def, ev.sig, cls.cls, part);
      if (!fresh.length) {
        fbEl.className = 'feedback bad';
        fbEl.textContent = `${showChar(ev.sig === 'Space' ? ' ' : ev.sig)} for ${showChar(ch)}`;
      }
    }
    prevItem = null;
    return false;
  }

  // ------------------------------------------------------------ Part 1
  function nextRoll() {
    if (elapsed() >= rollsMs) return startPart2();
    startSegment(rollLine(ctx.rand));
    paintRoll();
    setExpect(charSig(seg.text[0]));
    hud();
  }

  function onRollEvent(ev) {
    const done = typeEvent(ev, 'roll');
    paintRoll();
    if (done) { maybeSave(); nextRoll(); return; }
    setExpect(charSig(seg.text[seg.pos]));
    hud();
  }

  // ------------------------------------------------------------ Part 2
  function startPart2() {
    phase = 'seq';
    partEl.textContent = 'Part 2 · type, then shortcut';
    subEl.textContent = '';
    noTime = true;
    nextSequence();
  }

  function nextSequence() {
    clearTimeout(gapTimer);
    if (elapsed() >= totalMs || !defs.length) return finish();
    const weightOf = (sig) => { const d = itemById('hrm:' + sig); return d ? priority(ctx.state, d, ctx.now(), params) : 1; };
    seq = { ...pickSequence({ rand: ctx.rand, defs, weightOf, last: lastSeq }), i: 0 };
    lastSeq = seq.seq;
    seq.steps = seq.steps.map((st) => (st.kind === 'chord' ? { ...st, def: itemById('hrm:' + st.sig) } : st));
    enterStep(performance.now(), false);
  }

  function paintSeq() {
    const chips = seq.steps.map((st, i) => {
      const state = i < seq.i ? '.done' : i === seq.i ? '.now' : '';
      if (st.kind === 'text') {
        const inner = i === seq.i && seg
          ? [h('span.done', st.text.slice(0, seg.pos)), h('span.cur' + (seg.wrongHere ? '.bad' : ''), showChar(st.text[seg.pos] ?? '')), h('span.rest', st.text.slice(seg.pos + 1))]
          : [st.text];
        return h('div.step.text' + state, h('div.what', 'type'), h('div.keys', ...inner));
      }
      return h('div.step.chord' + state + (i === seq.i && step?.failed ? '.bad' : ''), h('div.what', st.def.name), h('div.keys', prettySig(st.sig)));
    });
    mount(lineEl, h('div.steps', ...chips));
  }

  function enterStep(t, afterText) {
    hideHint();
    if (seq.i >= seq.steps.length) {
      stats.seq.done++;
      maybeSave();
      setExpect(null);
      seq.i = seq.steps.length;
      paintSeq();
      gapTimer = setTimeout(nextSequence, 260);
      return;
    }
    const st = seq.steps[seq.i];
    subEl.textContent = seq.what;
    if (st.kind === 'text') {
      step = null;
      startSegment(st.text);
      setExpect(charSig(st.text[0]));
    } else {
      seg = null;
      step = { def: st.def, t0: t, failed: false, hinted: false, got: null, cls: null, afterText };
      setExpect(st.sig);
      const seen = ctx.state.items[st.def.id]?.n ?? 0;
      if (seen < 2) showHint();
      else hintTimer = setTimeout(showHint, Math.max(2000, targetMs(ctx.state, st.def, 'rx', params) * 2.5));
      if (afterText) stats.seq.afterText++;
    }
    paintSeq();
    hud();
  }

  function onSeqEvent(ev) {
    if (!seq || seq.i >= seq.steps.length) return;
    if (seg) {
      const done = typeEvent(ev, 'seq');
      if (done) {
        seq.i++;
        return enterStep(ev.t, true);
      }
      if (seg) setExpect(charSig(seg.text[seg.pos]));
      paintSeq();
      hud();
      return;
    }
    if (ev.type !== 'key' || ev.phase !== 'down' || ev.repeat || ev.sig == null || !step) return;
    const want = step.def.sig;
    if (ev.sig === want) {
      settleShortcut(ev.t);
      lastOkT = ev.t;
      noTime = true; // a letter right after a shortcut is not a typing interval
      prevItem = null;
      seq.i++;
      return enterStep(ev.t, false);
    }
    if (!step.failed) {
      step.failed = true;
      step.got = ev.sig;
      step.cls = classify(want, ev.sig, 'BASE').cls;
      const gap = step.afterText && lastTextT != null ? ev.t - lastTextT : null;
      if (gap != null && gap <= FAST_MISS_MS) stats.seq.fastMiss++;
      const mf = shortcutMisfire(want, ev.sig, { gapMs: gap });
      if (mf) noteMisfire({ ...mf, pos: 0, t: ev.t, got: ev.sig, gap }, null);
      else {
        fbEl.className = 'feedback bad';
        fbEl.textContent = `${prettySig(ev.sig)} arrived, not ${prettySig(want)}`;
      }
      showHint();
      paintSeq();
    }
  }

  function settleShortcut(t) {
    const ok = !step.failed;
    const ms = t - step.t0;
    const def = step.def;
    const res = ctx.record(def, { ok, ms, mode: 'rx', hinted: step.hinted && ok, got: step.got, cls: step.cls });
    if (res?.levelAfter > res?.levelBefore) stats.levelUps.push({ def, from: res.levelBefore, to: res.levelAfter });
    stats.seq.trials++;
    stats.seq.shortcuts++;
    if (ok) stats.seq.shortcutsOk++;
    if (ok && step.hinted) stats.seq.shortcutsHinted++;
    if (ok && !step.hinted) { stats.seq.clean++; stats.seq.shortcutsClean++; stats.seq.times.push(ms); }
    if (!ok) {
      stats.errors[step.cls ?? 'other'] = (stats.errors[step.cls ?? 'other'] ?? 0) + 1;
      stats.missed.set(def.id, def);
    } else {
      fbEl.className = 'feedback good';
      fbEl.textContent = step.hinted ? 'with the hint' : fmtMs(ms);
    }
    step = null;
  }

  // ------------------------------------------------------------ the USB link
  function onHid(ev) {
    if (ev.kind === 'down' || ev.kind === 'up') hidLog.push({ kind: ev.kind, key: ev.key, t: ev.t });
    if (ctx.hid?.linked) board.press?.(ctx.hid.pressed);
  }

  // ------------------------------------------------------------ start, finish, summary
  function begin() {
    phase = 'rolls';
    t0 = performance.now();
    el.classList.remove('waiting');
    partEl.textContent = 'Part 1 · rolls';
    subEl.textContent = 'Lower case, no capitals. Type what is shown.';
    routeEl.textContent = '';
    routeEl.classList.remove('on');
    hideHint();
    tick = setInterval(() => {
      hud();
      // A safety stop: the timed part never runs more than 30 s past its length.
      if (elapsed() > totalMs + 30000) finish();
    }, 500);
    nextRoll();
  }

  function maybeSave() {
    if ((stats.roll.trials + stats.seq.trials) % 40 < 6) ctx.save?.();
  }

  function persist() {
    if (persisted) return;
    persisted = true;
    const lab = (ctx.state.settings.modsLab ??= {});
    const day = dayOf(ctx.now(), params);
    const d = (lab[day] ??= { presses: 0, keys: {}, misfires: {} });
    for (const [k, n] of Object.entries(stats.presses)) {
      d.presses += n;
      d.keys[k] = (d.keys[k] ?? 0) + n;
    }
    for (const [k, byCls] of Object.entries(stats.tally)) {
      const row = (d.misfires[k] ??= {});
      for (const [c, n] of Object.entries(byCls)) row[c] = (row[c] ?? 0) + n;
    }
    const days = Object.keys(lab).sort();
    for (const old of days.slice(0, Math.max(0, days.length - 60))) delete lab[old];
    ctx.save?.();
  }

  function finish() {
    if (finished) return;
    finished = true;
    cleanup();
    persist();
    onDone?.(summary());
  }

  function cleanup() {
    clearTimeout(hintTimer);
    clearTimeout(gapTimer);
    clearInterval(tick);
    phase = 'done';
    setExpect(null);
  }

  function keyTable() {
    const lines = [];
    const keys = [...Object.keys(HRM_LETTERS), 'Space', ...Object.keys(stats.tally).filter((k) => !HRM_LETTERS[k] && k !== 'Space')];
    const quiet = [];
    for (const k of keys) {
      const byCls = stats.tally[k];
      const presses = stats.presses[k] ?? 0;
      if (!byCls) { if (HRM_LETTERS[k]) quiet.push(k.toUpperCase()); continue; }
      const parts = CLASS_ORDER.filter((c) => byCls[c]).map((c) => `${c} ${byCls[c]}`);
      lines.push(`${keyLabel(k)}: ${parts.join(' · ')}${HRM_LETTERS[k] ? ` (of ${presses} presses)` : ''}`);
    }
    if (quiet.length) lines.push(`No misfires on ${quiet.join(' ')}.`);
    const seen = CLASS_ORDER.filter((c) => stats.misfires.some((m) => m.cls === c));
    for (const c of seen) lines.push(`${c}: ${MISFIRE_CLASSES[c]}`);
    return lines;
  }

  function holdLines() {
    if (!ctx.hid?.linked && !hidLog.length) {
      return ['Hold times: not available. The keyboard is not linked, and without the link the page sees a home-row key only after the firmware has decided tap or hold, so how long it was held cannot be measured here.'];
    }
    const st = dwellStats(letterPresses(hidLog, pageDowns));
    const rows = Object.entries(st).map(([l, s]) => `${l.toUpperCase()}: ${fmtMs(s.median)} / ${fmtMs(s.p95)} in ${s.n} presses; ${s.over} past ${s.term} ms; ${s.overlapped} overlapped the next key${s.overlapped ? ` (by ${fmtMs(s.overlapMedian)} median)` : ''}.`);
    return rows.length
      ? ['Hold times from the keyboard link, home-row keys typed as letters (median / 95th percentile, against the tapping term):', ...rows]
      : ['The keyboard is linked, but no home-row letter press was matched to what the page received.'];
  }

  function summary() {
    const r = stats.roll;
    const s = stats.seq;
    const trials = r.trials + s.trials;
    const clean = r.clean + s.clean;
    const rec = recommend(stats.tally);
    const flowMed = median(stats.flowTimes);
    const lines = [
      `Rolls: ${r.trials} characters, ${fmtPct(r.trials ? r.clean / r.trials : null)} right first time${flowMed ? `, ${fmtMs(flowMed)} median between keys` : ''}.`,
      s.shortcuts
        ? `Type, then shortcut: ${s.shortcutsOk} of ${s.shortcuts} shortcuts right first time${s.shortcutsHinted ? ` (${s.shortcutsHinted} with the route showing)` : ''}; unaided ones took ${fmtMs(median(s.times))} median from the step appearing.`
        : 'Type, then shortcut: no shortcut was completed.',
      `Misfires: ${stats.misfires.length}${s.afterText ? `; ${s.fastMiss} of ${s.afterText} shortcuts tried straight after typing went wrong within ${FAST_MISS_MS} ms of the last letter` : ''}.`,
    ];
    if (leftOut) lines.push(`${leftOut} shortcuts need fullscreen or the keyboard link and were left out.`);
    return {
      kind: 'mods', title,
      trials, clean,
      accuracy: trials ? clean / trials : null,
      medianMs: median(s.times),
      errors: stats.errors,
      levelUps: stats.levelUps,
      missed: [...stats.missed.values()],
      misfires: stats.misfires.map(({ cls, key, mod, pos, got }) => ({ cls, key, mod, pos, got })),
      tally: stats.tally,
      fastMiss: s.fastMiss, afterText: s.afterText,
      recommendation: rec,
      lines,
      cards: [{ title: 'Home-row mods', lines: [...keyTable(), ...holdLines(), rec ? `Verdict: ${rec.text}` : `Verdict: ${NOTHING_TO_CHANGE}`] }],
    };
  }

  return {
    id: 'mods', title, el,
    start() {
      el.classList.add('waiting');
      partEl.textContent = title;
      mount(lineEl, h('span.title', 'Home-row mods'));
      subEl.textContent = `Part 1: type lower-case words while the page watches for letters turning into modifiers. Part 2: switch between typing and shortcuts. About ${Math.round(minutes * 10) / 10} min.`;
      fbEl.className = 'feedback';
      fbEl.textContent = ctx.hid?.linked
        ? 'Keyboard linked: hold times are measured too.'
        : 'The keyboard is not linked, so the page sees keys only after the firmware has decided tap or hold: misfires are named, hold times are not measured.';
      routeEl.textContent = 'Tap Space to start';
      routeEl.classList.add('on');
      board.show({ layer: 'BASE' });
      setExpect('Space');
    },
    onInput(ev) {
      if (finished) return;
      if (ev.type === 'hid') { onHid(ev); return; }
      // The first of two Esc presses (which end the drill) is not a typing mistake.
      if (ev.type === 'key' && ev.key === 'Escape') return;
      if (ev.type === 'focus') modsDown.clear(); // a modifier's key-up may have gone to another window
      if (ev.type === 'key') {
        if (MOD_KEYS.has(ev.key)) { if (ev.phase === 'down') modsDown.add(ev.key); else modsDown.delete(ev.key); }
        if (ev.phase === 'down' && ev.sig != null && (ctx.hid?.linked || hidLog.length)) pageDowns.push({ sig: ev.sig, t: ev.t });
      }
      if (phase === 'intro') {
        if (ev.type === 'key' && ev.phase === 'down' && !ev.repeat && (ev.sig === 'Space' || ev.sig === 'Enter')) begin();
        return;
      }
      if (phase === 'rolls') onRollEvent(ev);
      else if (phase === 'seq') onSeqEvent(ev);
    },
    stop() {
      const s = summary();
      finished = true;
      cleanup();
      persist();
      return s;
    },
  };
}
