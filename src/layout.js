// The Moonlander layout "quant driver" as data.
//
// Source: the layout in ZSA's Oryx configurator (layout XQbmx), written out in layout/README.md.
// layout/oryx.json is that layout as Oryx's public API returned it.
// When the layout changes in Oryx, change it here and in layout/wallpapers/make_wallpapers.py:
//   npm run layout:fetch -- XQbmx   saves the layout from Oryx as layout/oryx.json
//   npm run layout:check            lists the keys where these tables no longer match that file
//   npm test                        fails if this file disagrees with layout/oryx.json
//                                   (tests/oryx.test.js) or with the wallpaper script (tests/layout.test.js)
//
// Key order is Oryx's: left half rows of 7, 7, 7, 6, 5 keys, then its 4 thumb keys (0..35);
// the right half the same way (36..71), each right-hand row listed from the inner column outwards.

export const LAYERS = ['BASE', 'NAV', 'SYM', 'NUM', 'SYS', 'MOUSE'];

// The same layers in the order the keyboard itself numbers them: their order in Oryx, 0 first.
// The USB link reports the active layer by this number (src/hid.js); LAYERS above is only the
// order the trainer shows and teaches them in. `npm run layout:check` compares this with Oryx.
export const BOARD_LAYERS = ['BASE', 'NUM', 'MOUSE', 'SYM', 'NAV', 'SYS'];

export const LAYER_COLOUR = {
  BASE: '#d3dbe8', MOD: '#6ea8fe',
  NAV: '#4cc9f0', SYM: '#f6b756', NUM: '#6fdc8c', SYS: '#b69cff', MOUSE: '#ff7da6',
};

// ---------------------------------------------------------------- emissions
// What a key sends, written compactly:
//   'a' '{'                 a printing character (whatever Shift the firmware needs is implied)
//   '<ArrowLeft>'           a named key (KeyboardEvent.key)
//   'C-S-<Tab>' 'M-1'       a chord the firmware sends as one key (C Ctrl, A Alt, S Shift, M Win/Super)
//   '@Control'              a plain modifier
//   '>NAV'                  holds a layer
//   '~move-left' '~wheel-down' '~btn-left'   mouse keys
//   '!capsword' '!numlock' '!reset'          firmware features
//   { tap: ..., hold: ... } a tap-hold key
// A key missing from an upper layer is transparent: it does what BASE does.

const hrm = (tap, mod) => ({ tap, hold: '@' + mod });

const BASE = [
  // left half
  '<Escape>', '1', '2', '3', '4', '5', '<Delete>',
  '<Tab>', 'q', 'w', 'e', 'r', 't', '!numlock',
  '@Control', hrm('a', 'Meta'), hrm('s', 'Alt'), hrm('d', 'Control'), hrm('f', 'Shift'), 'g', '-',
  '@Shift', 'z', 'x', 'c', 'v', 'b',
  '`', '!capsword', '@Alt', '<ArrowLeft>', '<ArrowRight>',
  { tap: '<ContextMenu>', hold: '>MOUSE' }, { tap: '<Space>', hold: '>NAV' }, { tap: '<Backspace>', hold: '>NUM' }, '@Meta',
  // right half
  '=', '6', '7', '8', '9', '0', '-',
  '<PrintScreen>', 'y', 'u', 'i', 'o', 'p', '\\',
  '_', 'h', hrm('j', 'Shift'), hrm('k', 'Control'), hrm('l', 'Alt'), hrm(';', 'Meta'), "'",
  'n', 'm', ',', '.', '/', '@Shift',
  '<ArrowUp>', '<ArrowDown>', '[', ']', 'M-l',
  { tap: '<Escape>', hold: '@Control' }, '@Alt', { tap: '<Tab>', hold: '>SYS' }, { tap: '<Enter>', hold: '>SYM' },
];

const seq = (start, list) => Object.fromEntries(list.map((v, i) => [start + i, v]));

const UPPER = {
  NAV: {
    11: 'C-S-<Tab>', 12: 'C-<Tab>',
    ...seq(15, ['@Meta', '@Alt', '@Control', '@Shift', 'A-<Tab>']),
    ...seq(22, ['C-z', 'C-x', 'C-c', 'C-v', 'C-y']),
    ...seq(44, ['<Home>', '<PageDown>', '<PageUp>', '<End>']),
    ...seq(51, ['<ArrowLeft>', '<ArrowDown>', '<ArrowUp>', '<ArrowRight>', '<Backspace>', '<Delete>']),
    ...seq(57, ['~wheel-left', '~wheel-down', '~wheel-up', '~wheel-right']),
  },
  SYM: {
    ...seq(8, ['`', '<', '>', '-', '|']),
    ...seq(15, ['!', '*', '/', '=', '&']),
    ...seq(22, ['~', '+', '[', ']', '%']),
    ...seq(44, ['^', '{', '}', '$', '\\']),
    ...seq(51, ['#', '(', ')', ':', '"']),
    ...seq(57, ['@', ';', ',', '.', '?']),
  },
  NUM: {
    ...seq(1, ['<F1>', '<F2>', '<F3>', '<F4>', '<F5>']),
    13: '!numlock',
    ...seq(37, ['<F6>', '<F7>', '<F8>', '<F9>', '<F10>', '<F11>']),
    ...seq(43, [':', '*', '7', '8', '9', '+', '<F12>']),
    ...seq(50, [',', '0', '4', '5', '6', '-', '=']),
    ...seq(57, ['.', '1', '2', '3', '/']),
  },
  SYS: {
    8: 'A-<F4>', 9: 'M-<Tab>',
    ...seq(15, ['M-1', 'M-2', 'M-3', 'M-4', 'M-5']),
    42: '!reset',
    ...seq(44, ['C-M-<ArrowLeft>', 'S-M-<ArrowLeft>', 'S-M-<ArrowRight>', 'C-M-<ArrowRight>']),
    ...seq(51, ['M-<ArrowLeft>', 'M-<ArrowDown>', 'M-<ArrowUp>', 'M-<ArrowRight>', '<AudioVolumeMute>']),
    ...seq(57, ['<MediaTrackPrevious>', '<AudioVolumeDown>', '<AudioVolumeUp>', '<MediaTrackNext>', '<MediaPlayPause>']),
  },
  MOUSE: {
    16: '~btn-middle', 17: '~btn-right', 18: '~btn-left',
    ...seq(51, ['~move-left', '~move-down', '~move-up', '~move-right']),
    ...seq(57, ['~wheel-left', '~wheel-down', '~wheel-up', '~wheel-right']),
    71: '~btn-left',
  },
};

// On NUM, * and + are the numeric-keypad keys. They type the same character, but applications
// bind shortcuts to the main-block keys (Alt+Shift+= is not Alt+keypad-plus), so the route finder
// never uses these two for a shortcut.
export const KEYPAD = { NUM: [44, 48] };

// The thumb key that holds each layer, and the toggle for NUM.
export const LAYER_HOLD = { NAV: 33, NUM: 34, MOUSE: 32, SYS: 70, SYM: 71 };
export const NUM_LOCK_KEY = 13;

// Friendly names for what the firmware-sent chords do (used in prompts and hints).
export const ACTION_NAMES = {
  'C-S-Tab': 'previous tab', 'C-Tab': 'next tab', 'A-Tab': 'switch app',
  'C-z': 'undo', 'C-x': 'cut', 'C-c': 'copy', 'C-v': 'paste', 'C-y': 'redo',
  'A-F4': 'close window', 'M-Tab': 'task view',
  'M-1': 'app 1', 'M-2': 'app 2', 'M-3': 'app 3', 'M-4': 'app 4', 'M-5': 'app 5',
  'C-M-ArrowLeft': 'desktop left', 'C-M-ArrowRight': 'desktop right',
  'S-M-ArrowLeft': 'window to left screen', 'S-M-ArrowRight': 'window to right screen',
  'M-ArrowLeft': 'snap left', 'M-ArrowRight': 'snap right', 'M-ArrowUp': 'maximise', 'M-ArrowDown': 'restore',
  'M-l': 'lock screen',
};

// ---------------------------------------------------------------- geometry
const STAGGER = [0.42, 0.28, 0.14, 0.0, 0.14, 0.28, 0.42]; // column offset below the middle-finger column, outer first
const ROWS = [7, 7, 7, 6, 5];
const THUMB_ANGLE = 35;
export const BOARD_W = 18.3;
export const BOARD_H = 7.75;
const FINGER_BY_COL = ['pinky', 'pinky', 'ring', 'middle', 'index', 'index', 'index'];

function buildKeys() {
  const left = [];
  let idx = 0;
  ROWS.forEach((ncols, row) => {
    for (let col = 0; col < ncols; col++) {
      left[idx] = { index: idx, hand: 'L', row, col, finger: FINGER_BY_COL[col], thumb: false,
        x: col + 0.5, y: STAGGER[col] + row + 0.5, w: 0.92, h: 0.92, rot: 0 };
      idx++;
    }
  });
  const a = (THUMB_ANGLE * Math.PI) / 180;
  left[32] = { index: 32, hand: 'L', row: 5, col: 6, finger: 'thumb', thumb: true, x: 7.44, y: 4.33, w: 0.95, h: 1.45, rot: THUMB_ANGLE };
  [33, 34, 35].forEach((ix, i) => {
    left[ix] = { index: ix, hand: 'L', row: 5, col: 3 + i, finger: 'thumb', thumb: true,
      x: 6.39 + i * 1.04 * Math.cos(a), y: 5.64 + i * 1.04 * Math.sin(a), w: 0.95, h: 1.45, rot: THUMB_ANGLE };
  });
  // Right half: the mirror image. Its rows are indexed from the inner column outwards.
  const mirror = {};
  let li = 0, ri = 36;
  for (const ncols of ROWS) {
    for (let j = 0; j < ncols; j++) mirror[ri + j] = li + ncols - 1 - j;
    li += ncols; ri += ncols;
  }
  Object.assign(mirror, { 68: 32, 69: 35, 70: 34, 71: 33 });
  const keys = left.slice();
  for (const [r, l] of Object.entries(mirror)) {
    const k = left[l];
    keys[+r] = { ...k, index: +r, hand: 'R', x: BOARD_W - k.x, rot: -k.rot, mirror: l };
    left[l].mirror = +r;
  }
  return keys;
}

export const KEYS = buildKeys();

// ---------------------------------------------------------------- parsing emissions
const MOD_LETTER = { C: 'Control', A: 'Alt', S: 'Shift', M: 'Meta' };
export const MOD_ORDER = ['Control', 'Alt', 'Shift', 'Meta'];
const MOD_PREFIX = { Control: 'C', Alt: 'A', Shift: 'S', Meta: 'M' };

/** Signature of a key plus modifiers, e.g. sig('ArrowLeft', ['Control','Shift']) -> 'C-S-ArrowLeft'. */
export function sig(key, mods = []) {
  const set = new Set(mods);
  return MOD_ORDER.filter((m) => set.has(m)).map((m) => MOD_PREFIX[m] + '-').join('') + key;
}

/** Split a signature back into { key, mods }. A lone '-' or a key ending in '-' is handled. */
export function parseSig(s) {
  const mods = [];
  let rest = s;
  while (rest.length > 2 && rest[1] === '-' && MOD_LETTER[rest[0]]) {
    mods.push(MOD_LETTER[rest[0]]);
    rest = rest.slice(2);
  }
  return { key: rest, mods };
}

/** True when the signature is a single printing character with no Ctrl/Alt/Win. */
export function isCharSig(s) {
  return [...s].length === 1;
}

function parseSimple(spec) {
  if (spec == null) return null;
  if (spec[0] === '@' && spec.length > 1) return { type: 'mod', mod: spec.slice(1) };
  if (spec[0] === '>' && spec.length > 1) return { type: 'layer', layer: spec.slice(1) };
  if (spec[0] === '~' && spec.length > 1) {
    const [kind, dir] = spec.slice(1).split('-');
    return { type: 'mouse', kind, dir };
  }
  if (spec[0] === '!' && spec.length > 1) return { type: 'special', id: spec.slice(1) };
  if ([...spec].length === 1) return { type: 'key', sig: spec, key: spec, mods: [], char: true };
  // chord or named key: optional 'C-' 'A-' 'S-' 'M-' prefixes, then a char or <Name>
  const mods = [];
  let rest = spec;
  while (rest.length > 2 && rest[1] === '-' && MOD_LETTER[rest[0]]) {
    mods.push(MOD_LETTER[rest[0]]);
    rest = rest.slice(2);
  }
  const named = rest.startsWith('<') && rest.endsWith('>') && rest.length > 2;
  const key = named ? rest.slice(1, -1) : rest;
  return { type: 'key', sig: sig(key, mods), key, mods, char: !named && mods.length === 0 };
}

function parseEmission(spec) {
  if (spec == null) return null;
  if (typeof spec === 'object') return { type: 'taphold', tap: parseSimple(spec.tap), hold: parseSimple(spec.hold) };
  return parseSimple(spec);
}

/** BINDINGS[layer][keyIndex] -> parsed emission, or undefined where the layer is transparent. */
export const BINDINGS = { BASE: BASE.map(parseEmission) };
for (const [layer, table] of Object.entries(UPPER)) {
  BINDINGS[layer] = [];
  for (const [k, spec] of Object.entries(table)) BINDINGS[layer][+k] = parseEmission(spec);
}

/** What key `index` does on `layer`, following transparency down to BASE. */
export function binding(layer, index) {
  return BINDINGS[layer]?.[index] ?? BINDINGS.BASE[index];
}

/** The emission a key sends when tapped (for tap-hold keys, the tap side). */
export function tapOf(em) {
  return em && em.type === 'taphold' ? em.tap : em;
}

// Short legend for a key on a layer (for the on-screen board).
const LEGEND = {
  Escape: 'Esc', Delete: 'Del', Backspace: 'Bksp', Space: 'Space', Enter: 'Enter', Tab: 'Tab',
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ContextMenu: 'Menu', PrintScreen: 'PrtSc',
  PageUp: 'PgUp', PageDown: 'PgDn', Home: 'Home', End: 'End',
  AudioVolumeMute: 'mute', AudioVolumeDown: 'vol −', AudioVolumeUp: 'vol +',
  MediaTrackPrevious: 'prev', MediaTrackNext: 'next', MediaPlayPause: 'play',
  Control: 'Ctrl', Meta: 'Win', Alt: 'Alt', Shift: 'Shift',
};
const SPECIAL_LEGEND = { capsword: 'Caps\nWord', numlock: 'NUM\nlock', reset: 'RESET' };
const MOUSE_LEGEND = { move: 'move', wheel: 'scroll', btn: 'click' };
const ARROW = { left: '←', right: '→', up: '↑', down: '↓' };

export function legendOf(em) {
  if (!em) return '';
  switch (em.type) {
    case 'taphold': return legendOf(em.tap);
    case 'mod': return LEGEND[em.mod];
    case 'layer': return em.layer;
    case 'special': return SPECIAL_LEGEND[em.id] ?? em.id;
    case 'mouse': return em.kind === 'btn' ? `${em.dir}\nclick` : `${MOUSE_LEGEND[em.kind]}\n${ARROW[em.dir]}`;
    case 'key': {
      if (ACTION_NAMES[em.sig] && em.mods.length) return ACTION_NAMES[em.sig].replace(' ', '\n');
      if (em.char) return /[a-z]/.test(em.key) ? em.key.toUpperCase() : em.key;
      return LEGEND[em.key] ?? em.key;
    }
    default: return '';
  }
}

/** Human-readable name of a key position, by its BASE legend ("U", "Enter", "Space"). */
export function keyName(index) {
  return legendOf(BINDINGS.BASE[index]).replace('\n', ' ');
}

// US-ANSI Shift pairs: the character a key gives with Shift held on BASE.
export const SHIFT_PAIRS = {
  '1': '!', '2': '@', '3': '#', '4': '$', '5': '%', '6': '^', '7': '&', '8': '*', '9': '(', '0': ')',
  '-': '_', '=': '+', '[': '{', ']': '}', '\\': '|', ';': ':', "'": '"', ',': '<', '.': '>', '/': '?', '`': '~',
};
export const UNSHIFT = Object.fromEntries(Object.entries(SHIFT_PAIRS).map(([k, v]) => [v, k]));

// Modifier keys available on each kind of layer.
// hrm: the home-row tap-hold modifiers (BASE only; the firmware's chordal hold makes them work
// only with a key on the other hand). plain: keys that are a modifier and nothing else.
export const HRM = { L: { Meta: 15, Alt: 16, Control: 17, Shift: 18 }, R: { Shift: 52, Control: 53, Alt: 54, Meta: 55 } };
export const PLAIN_MODS = [
  { key: 14, mod: 'Control' }, { key: 21, mod: 'Shift' }, { key: 62, mod: 'Shift' },
  { key: 29, mod: 'Alt' }, { key: 69, mod: 'Alt' }, { key: 35, mod: 'Meta' },
  { key: 68, mod: 'Control' }, // tap = Esc, hold = Ctrl (a thumb, so the same-hand rule does not apply)
];
export const NAV_MODS = { Meta: 15, Alt: 16, Control: 17, Shift: 18 };

// Combos: keys pressed at the same instant.
export const COMBOS = [
  { id: 'jk-esc', keys: [52, 53], sends: '<Escape>', name: 'Esc (J+K together)' },
  { id: 'fj-capsword', keys: [18, 52], sends: '!capsword', name: 'Caps Word (F+J together)' },
];
