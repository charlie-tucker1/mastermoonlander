// The things to learn, grouped into decks, in the order the cheat sheet teaches them.
//
// An item: { id, sig, layer, cls, weight, prompt, name?, needs, modes }
//   sig     the signature the page must see ('{', 'C-ArrowRight', 'M-1')
//   layer   the layer the item is taught on (pins the route used for hints and for naming slips)
//   cls     speed class (see CLASS_TARGET in model.js), derived from the route
//   weight  how often real work needs it (symbols: measured per 1,000 characters of code;
//           everything else: a judgement on a 1-10 scale)
//   needs   'hid'         only the USB link can check it
//           'page'        any browser sees it
//           'fullscreen'  the browser keeps it for itself unless the page is fullscreen (Chrome, Edge)
//           'os'          the operating system takes it: needs fullscreen + keyboard lock, the USB
//                         link, or self-report

import { BINDINGS, ACTION_NAMES, tapOf } from './layout.js';
import { bestPath } from './resolve.js';
import { prettySig } from './signature.js';
import { FREQ } from './content/freq.js';

function classOf(sig, layer) {
  const path = bestPath(sig, layer);
  if (!path) return 'layer';
  const mods = path.holds.filter((h) => h.role === 'mod').length;
  if (path.layer !== 'BASE') return mods === 0 ? 'layer' : mods === 1 ? 'layerMod' : 'layerMod2';
  if (mods === 0) return /^[a-z]$/.test(sig) ? 'letter' : 'punct';
  if (mods === 1) return /^[A-Z]$/.test(sig) ? 'shift' : 'chord';
  return 'chord2';
}

const BROWSER_KEPT = new Set(['C-w', 'C-t', 'C-n', 'C-S-t', 'C-S-n', 'C-S-w', 'C-Tab', 'C-S-Tab', 'C-PageUp', 'C-PageDown', 'C-1', 'C-9', 'A-ArrowLeft', 'A-ArrowRight', 'C-S-Delete']);
function needsOf(sig) {
  if (sig === 'F11') return 'hid'; // the browser's own fullscreen toggle: never handed to a page
  if (/(^|-)M-/.test(sig) || sig === 'A-Tab' || sig === 'A-F4' || sig === 'PrintScreen' || /^(Audio|Media)/.test(sig) || sig === 'Meta') return 'os';
  if (BROWSER_KEPT.has(sig)) return 'fullscreen';
  return 'page';
}

function item(deck, sig, layer, weight, name, extra = {}) {
  const pretty = prettySig(sig);
  return {
    id: `${deck}:${sig}`, deck, sig, layer, weight,
    cls: classOf(sig, layer),
    name: name ?? ACTION_NAMES[sig] ?? null,
    prompt: name ? name : pretty,
    sub: name ? pretty : null,
    needs: needsOf(sig),
    modes: ['rx'],
    ...extra,
  };
}

// ---------------------------------------------------------------- NAV
const NAV_ITEMS = [
  ['ArrowLeft', 10, 'left'], ['ArrowRight', 10, 'right'], ['ArrowDown', 10, 'down'], ['ArrowUp', 10, 'up'],
  ['Home', 8, 'line start'], ['End', 8, 'line end'],
  ['Backspace', 6, 'delete back'], ['Delete', 6, 'delete forward'],
  ['C-ArrowLeft', 8, 'word left'], ['C-ArrowRight', 8, 'word right'],
  ['S-ArrowLeft', 6, 'select left'], ['S-ArrowRight', 6, 'select right'],
  ['S-ArrowDown', 5, 'select down'], ['S-ArrowUp', 5, 'select up'],
  ['C-S-ArrowLeft', 6, 'select word left'], ['C-S-ArrowRight', 6, 'select word right'],
  ['S-Home', 5, 'select to line start'], ['S-End', 5, 'select to line end'],
  ['PageDown', 4, 'page down'], ['PageUp', 4, 'page up'],
  ['C-Home', 4, 'top of document'], ['C-End', 4, 'end of document'],
  ['C-Backspace', 5, 'delete word back'], ['C-Delete', 4, 'delete word forward'],
  ['C-z', 6, 'undo'], ['C-c', 7, 'copy'], ['C-v', 7, 'paste'], ['C-x', 5, 'cut'], ['C-y', 3, 'redo'],
  ['A-Tab', 8, 'switch app'], ['C-Tab', 6, 'next tab'], ['C-S-Tab', 5, 'previous tab'],
].map(([sig, w, name]) => item('nav', sig, 'NAV', w, name));

// ---------------------------------------------------------------- SYM, punctuation, capitals
const symChars = [];
for (const em of BINDINGS.SYM) {
  const tap = tapOf(em);
  if (tap && tap.type === 'key' && tap.char && !symChars.includes(tap.key)) symChars.push(tap.key);
}
// These five have a good key of their own on BASE; the SYM copies exist so a run of symbols
// need not leave the layer. They are taught as base punctuation, not as SYM items.
const SYM_ALSO_BASE = [',', '.', ';', '-', '/'];
const SYM_ITEMS = symChars
  .filter((ch) => !SYM_ALSO_BASE.includes(ch))
  .map((ch) => item('sym', ch, 'SYM', Math.max(0.15, FREQ.per1000[ch] ?? 0.1), null, { modes: ['rx', 'flow'] }))
  .sort((a, b) => b.weight - a.weight);

// BASE punctuation that has its own key (no layer): taught as plain typing.
// '_' is counted as part of identifiers in the measurement, so its weight is a judgement:
// snake_case makes it one of the most typed non-letters in Python.
const PUNCT_ITEMS = [',', '.', '_', '-', "'", '/', ';']
  .map((ch) => item('punct', ch, 'BASE', Math.max(0.3, ch === '_' ? 12 : FREQ.per1000[ch] ?? 0.3), null, { modes: ['rx', 'flow'] }))
  .sort((a, b) => b.weight - a.weight);

// Letter frequencies in English (per 100 letters), for weighting capitals.
const LETTER_FREQ = { e: 12.7, t: 9.1, a: 8.2, o: 7.5, i: 7.0, n: 6.7, s: 6.3, h: 6.1, r: 6.0, d: 4.3, l: 4.0, c: 2.8, u: 2.8, m: 2.4, w: 2.4, f: 2.2, g: 2.0, y: 2.0, p: 1.9, b: 1.5, v: 1.0, k: 0.8, j: 0.15, x: 0.15, q: 0.1, z: 0.07 };
const CAPS_ITEMS = Object.entries(LETTER_FREQ)
  .map(([l, f]) => item('caps', l.toUpperCase(), 'BASE', Math.max(0.3, f / 3), null, { modes: ['rx', 'flow'] }));

// ---------------------------------------------------------------- home-row mods (shortcuts on BASE)
const HRM_ITEMS = [
  ['C-c', 9, 'copy'], ['C-v', 9, 'paste'], ['C-z', 8, 'undo'], ['C-s', 9, 'save'], ['C-x', 6, 'cut'],
  ['C-a', 7, 'select all'], ['C-f', 8, 'find'], ['C-l', 6, 'address bar / select line'],
  ['C-p', 6, 'quick open / print'], ['C-/', 6, 'toggle comment'], ['C-d', 4, 'next match / bookmark'],
  ['C-b', 4, 'toggle sidebar / bold'], ['C-k', 4, 'chord prefix (VS Code)'], ['C-r', 4, 'reload / history search'],
  ['C-Enter', 5, 'run cell / send'], ['S-Enter', 6, 'run cell and advance'], ['S-Tab', 6, 'dedent / previous field'],
  ['C-S-p', 7, 'command palette'], ['C-S-f', 5, 'find in files'], ['C-S-k', 3, 'delete line'], ['C-S-z', 5, 'redo'],
  ['C-`', 5, 'toggle terminal'], ['C-Space', 4, 'trigger suggest / select column'], ['S-Space', 3, 'select row'],
  ['A-ArrowUp', 3, 'move line up'], ['A-ArrowDown', 3, 'move line down'],
  ['C-t', 7, 'new tab'], ['C-w', 7, 'close tab'], ['C-S-t', 6, 'reopen closed tab'], ['C-n', 4, 'new window'],
].map(([sig, w, name]) => item('hrm', sig, 'BASE', w, name));

// ---------------------------------------------------------------- NUM
const NUM_ITEMS = [
  ...['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => item('num', d, 'NUM', d === '0' ? 9 : 6, null, { modes: ['rx', 'flow'] })),
  ...[['.', 6], ['-', 4], [',', 3], ['+', 3], ['*', 3], ['/', 3], ['=', 3], [':', 2]].map(([c, w]) => item('num', c, 'NUM', w, null, { id: `num:${c}`, modes: ['rx', 'flow'] })),
];
const FN_ITEMS = [
  ['F2', 8, 'edit cell / rename'], ['F4', 6, 'toggle $ / repeat'], ['F5', 5, 'run / refresh'], ['F12', 5, 'go to definition'],
  ['F1', 3, 'help / commands'], ['F3', 3, 'find next'], ['F9', 3, 'recalculate / breakpoint'], ['F10', 3, 'step over'],
  ['F11', 3, 'fullscreen / step into'], ['F6', 2, 'next pane'], ['F7', 2, 'F7'], ['F8', 2, 'F8'],
].map(([sig, w, name]) => item('fn', sig, 'NUM', w, name));

// ---------------------------------------------------------------- SYS
const SYS_ITEMS = [
  ['M-1', 8], ['M-2', 8], ['M-3', 7], ['M-4', 6], ['M-5', 5],
  ['M-ArrowLeft', 8], ['M-ArrowRight', 8], ['M-ArrowUp', 6], ['M-ArrowDown', 4],
  ['C-M-ArrowLeft', 6], ['C-M-ArrowRight', 6], ['S-M-ArrowLeft', 4], ['S-M-ArrowRight', 4],
  ['A-F4', 5], ['M-Tab', 4],
  ['AudioVolumeMute', 3, 'mute'], ['AudioVolumeDown', 3, 'volume down'], ['AudioVolumeUp', 3, 'volume up'],
  ['MediaPlayPause', 3, 'play / pause'], ['MediaTrackNext', 2, 'next track'], ['MediaTrackPrevious', 2, 'previous track'],
].map(([sig, w, name]) => item('sys', sig, 'SYS', w, name ?? ACTION_NAMES[sig]));

// Plain letters: not something to learn here, but timing them gives the personal baseline that
// every other target is a multiple of, and running text records them per letter.
const LETTER_ITEMS = Object.entries(LETTER_FREQ)
  .map(([l, f]) => item('letters', l, 'BASE', f, null, { modes: ['flow'] }));

// ---------------------------------------------------------------- combos and the mouse layer
// Combos: two keys pressed at the same instant. The page only sees the result, so without the
// USB link a combo cannot be told apart from the ordinary key.
const comboRoute = (keys) => ({ layer: 'BASE', holds: [], tap: keys[0], taps: keys });
const COMBO_ITEMS = [
  { id: 'combo:Escape', deck: 'combo', sig: 'Escape', layer: 'BASE', weight: 8, cls: 'combo', name: 'Esc', prompt: 'Esc',
    sub: 'with the combo, not the Esc key', needs: 'page', modes: ['rx'], combo: [52, 53], route: [comboRoute([52, 53])], routeText: ['press J and K at the same instant'] },
  { id: 'combo:capsword', deck: 'combo', sig: 'M', steps: ['M', 'A', 'X'], layer: 'BASE', weight: 4, cls: 'combo', name: 'Caps Word', prompt: 'MAX',
    sub: 'with Caps Word, not Shift', needs: 'page', modes: ['rx'], combo: [18, 52],
    route: [comboRoute([18, 52]), null, null],
    routeText: ['press F and J at the same instant, then type m (no Shift)', 'type a (no Shift)', 'type x (no Shift)'] },
];

// The mouse layer is practised in the pointer drill, not by prompt-and-press.
const MOUSE_ITEMS = [
  ['~move', 6, 'move the pointer'], ['~btn-left', 8, 'left click'], ['~btn-right', 4, 'right click'],
  ['~btn-middle', 2, 'middle click'], ['~wheel', 6, 'scroll'],
].map(([sig, weight, name]) => ({ id: `mouse:${sig.slice(1)}`, deck: 'mouse', sig, layer: 'MOUSE', weight, cls: 'mouse', name, prompt: name, sub: null, needs: 'page', modes: ['flow'] }));

// ---------------------------------------------------------------- decks and stages
export const DECKS = [
  { id: 'letters', title: 'Letters (baseline)', layer: 'BASE', stage: 0, items: LETTER_ITEMS, hidden: true,
    blurb: 'Plain letters. Their speed is the yardstick for everything else.' },
  { id: 'nav', title: 'Navigation', layer: 'NAV', stage: 1, items: NAV_ITEMS, context: [{ kind: 'edit', title: 'Edit text' }],
    blurb: 'Hold Space: arrows on H J K L, Home/End, delete, and the left home row as plain modifiers.' },
  { id: 'sym', title: 'Symbols', layer: 'SYM', stage: 2, items: SYM_ITEMS, context: [{ kind: 'text', title: 'Type code', opts: { corpus: 'code' } }],
    blurb: 'Hold Enter: every programming symbol, weighted by how often real Python and C++ use it.' },
  { id: 'punct', title: 'Base punctuation', layer: 'BASE', stage: 2, items: PUNCT_ITEMS, context: [{ kind: 'text', title: 'Type prose', opts: { corpus: 'prose' } }],
    blurb: 'Punctuation with its own key: comma, period, underscore, hyphen, quote, slash.' },
  { id: 'caps', title: 'Capitals', layer: 'BASE', stage: 3, items: CAPS_ITEMS, context: [{ kind: 'text', title: 'Type prose', opts: { corpus: 'prose' } }],
    blurb: 'Capital letters with the Shift under the other hand: F for right-hand letters, J for left.' },
  { id: 'hrm', title: 'Shortcuts (home-row mods)', layer: 'BASE', stage: 3, items: HRM_ITEMS, context: [{ kind: 'mods', title: 'Mods lab' }],
    blurb: 'Ctrl, Shift and Alt under the home row. Always the hand opposite the letter.' },
  { id: 'num', title: 'Numpad', layer: 'NUM', stage: 4, items: NUM_ITEMS, context: [{ kind: 'numpad', title: 'Number entry' }],
    blurb: 'Hold Backspace: a numpad under the right hand, 4 5 6 on the home row.' },
  { id: 'fn', title: 'Function keys', layer: 'NUM', stage: 4, items: FN_ITEMS,
    blurb: 'Hold Backspace: F1 to F11 on the number row, F12 on the \\ key.' },
  { id: 'sys', title: 'Windows and desktops', layer: 'SYS', stage: 4, items: SYS_ITEMS,
    blurb: 'Hold Tab: app slots, window snapping, desktops, media.' },
  { id: 'combo', title: 'Combos', layer: 'BASE', stage: 5, items: COMBO_ITEMS,
    blurb: 'Two keys at the same instant: J+K is Esc, F+J is Caps Word.' },
  { id: 'mouse', title: 'Mouse layer', layer: 'MOUSE', stage: 5, items: MOUSE_ITEMS, recall: false, context: [{ kind: 'mouse', title: 'Pointer drill', opts: { minutes: null } }],
    blurb: 'Hold the left red thumb key: H J K L move the pointer, N M , . scroll, F D S click.' },
];

export const STAGES = [
  { n: 1, title: 'Navigation', decks: ['nav'], why: 'Stop reaching for the arrow keys.' },
  { n: 2, title: 'Symbols', decks: ['sym', 'punct'], why: 'Type code without looking.' },
  { n: 3, title: 'Home-row mods', decks: ['hrm', 'caps'], why: 'Shortcuts and capitals without leaving the home row.' },
  { n: 4, title: 'Numbers and windows', decks: ['num', 'fn', 'sys'], why: 'Number entry, function keys, window control.' },
];

const BY_ID = new Map();
for (const deck of DECKS) for (const it of deck.items) BY_ID.set(it.id, it);

export const ALL_ITEMS = [...BY_ID.values()];
export const itemById = (id) => BY_ID.get(id) ?? null;
export const deckById = (id) => DECKS.find((d) => d.id === id) ?? null;

/** Register items defined elsewhere (application decks, sequences) so records can be looked up. */
export function registerDeck(deck) {
  if (!DECKS.some((d) => d.id === deck.id)) DECKS.push(deck);
  for (const it of deck.items) {
    if (!BY_ID.has(it.id)) ALL_ITEMS.push(it); // the same array everyone imported: keep it current
    BY_ID.set(it.id, it);
  }
}

/** Can this item be verified with what the page currently has? */
// Shortcuts that must never be asked for live: the operating system acts on them whatever the
// page does (Alt+F4 closes the trainer's own window; Win+L locks the screen and no page can stop it).
export const NEVER_LIVE = new Set(['A-F4', 'M-l', 'C-A-Delete', 'C-S-Escape', 'C-S-q', 'C-q']);

export function available(def, caps) {
  if ((def.steps ?? [def.sig]).some((s) => NEVER_LIVE.has(s))) return false;
  // A key this browser was found never to deliver (settings.unseen) is left out unless linked.
  if (caps.unseen?.[def.sig] && !caps.hid) return false;
  if (def.needs === 'hid') return Boolean(caps.hid);
  if (def.needs === 'page') return true;
  // Chrome and Edge hand their own tab shortcuts to a fullscreen page; Firefox never does.
  // Key lock exists exactly in the browsers that do, so it stands in for "is this one of them".
  if (def.needs === 'fullscreen') return Boolean(caps.fullscreen && caps.canLock);
  if (def.needs === 'os') return Boolean(caps.keyboardLock || caps.hid);
  return true;
}

/** Find the item (in a preferred deck first) that a typed character belongs to. */
export function itemForChar(ch, prefer = ['sym', 'punct', 'caps', 'letters', 'num']) {
  for (const d of prefer) {
    const it = BY_ID.get(`${d}:${ch}`);
    if (it) return it;
  }
  return null;
}
