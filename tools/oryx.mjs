#!/usr/bin/env node
// Keeps src/layout.js in step with the layout as it is stored in ZSA's Oryx configurator.
//
//   node tools/oryx.mjs fetch <hashId>   save the layout as Oryx's public API returns it
//   node tools/oryx.mjs check            compare it, key by key and layer by layer, with src/layout.js
//   node tools/oryx.mjs print            print it in the notation src/layout.js is written in
//
// Node 22 or later, no dependencies. `node tools/oryx.mjs --help` repeats the lists below.
//
// VERIFIED against real answers from https://oryx.zsa.io/graphql (fetched 2026-12-20 and 2026-12-21)
//   - Key order. A layer has 72 keys: the left half in rows of 7, 7, 7, 6 and 5 keys, then its 4
//     thumb keys (0..35), then the right half the same way (36..71), each right-hand row from the
//     inner column outwards. This is the order src/layout.js uses. Checked against the keymap.c
//     that Oryx generated for the same revision of ZSA's default Moonlander layout (the source
//     download of revision x9m4dK): its LAYOUT_moonlander lists the same 72 keys row by row, left
//     and right halves side by side, which is this order with the halves pulled apart.
//   - Key shape. A key has "tap" and/or "hold", each { code, layer, modifiers, ... }. A key with
//     neither is compiled by Oryx to KC_TRANSPARENT (seen in that keymap.c), so it is read as
//     transparent. A hold-only modifier is a plain modifier key; tap plus hold MO is QMK's LT.
//   - The codes present in ZSA's default Moonlander and Voyager layouts: letters, digits,
//     punctuation, the shifted-symbol names, F1-F12, arrows, Home/End/PageUp/PageDown, Delete,
//     KC_KP_PLUS, media and volume keys, KC_WWW_BACK, KC_APPLICATION, left and right modifiers,
//     KC_MS_UP/DOWN/LEFT/RIGHT, KC_MS_BTN1/2, MO, TG, CW_TOGG, QK_BOOT, ALL_T, MEH_T, RGB and audio.
//   - Chords. "modifiers" is an object of eight booleans: leftCtrl, leftShift, leftAlt, leftGui and
//     rightCtrl, rightShift, rightAlt, rightGui. Seen on two keys of ZSA's default Voyager layout
//     (Ctrl+Shift+Tab and Ctrl+Tab), which its generated keymap.c compiles to LCTL(LSFT(KC_TAB)) and
//     LCTL(KC_TAB).
//   - This project's own layout (layout/oryx.json, fetched 2026-12-21), which adds:
//       - Layer order. The file lists layers in Oryx's order, which is not the order src/layout.js
//         lists them in, and a key names a layer by its number in the file: MO with layer 4 is the
//         file's fifth layer. So layers are paired by title where the titles allow it.
//       - Combos: { keyIndices, layerIdx, name, trigger }, where keyIndices are key numbers in the
//         order above and trigger is a whole key object ({ tap: { code, ... }, hold: null, ... }).
//       - The codes it uses: TG, the mouse wheel (KC_MS_WH_UP and the other three), KC_MS_BTN3,
//         KC_KP_ASTERISK, KC_PSCR, the short shifted-symbol names (KC_EXLM, KC_LCBR, ...).
//
// NOT VERIFIED (no real answer containing them has been seen)
//   - Other shapes for a combo's "trigger" (a code as a string, a bare action) are accepted
//     because they are plausible, not because they were seen.
//   - Code names that were not in those layouts: mouse buttons 4 and up, TO, TT, OSL, OSM, the
//     rest of the keypad, F13-F24 and others. They are QMK's names (long and short spellings,
//     from quantum/keycodes.h); whether Oryx spells them the same way is assumed.
//   - Other shapes for "modifiers" (a list of names, or a string) are accepted because they are
//     plausible, not because they were seen. Anything else is reported as unmapped.
//   - "macro", "doubleTap", "tapHold" and "modifier" were always null. A macro key is reported as
//     unmapped. A double-tap or tap-then-hold action is named in a note and not compared.
//   - The per-key "tappingTerm" (a number of milliseconds on two keys of this project's layout) and
//     the revision's "config" (tapping term, chordal hold, ...) are saved by fetch and not read.
//   - KeyboardEvent.key names for keys this project's own layout does not use (BrowserBack,
//     LaunchMail and the like) are from the UI Events key list and were not checked in a browser.
//   - What the API answers for a private layout.

import { readFile as fsReadFile, writeFile as fsWriteFile, mkdir as fsMkdir } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as layout from '../src/layout.js';
import { sig, MOD_ORDER, SHIFT_PAIRS, UNSHIFT } from '../src/layout.js';

export const ENDPOINT = 'https://oryx.zsa.io/graphql';
export const GEOMETRY = 'moonlander';
export const KEY_COUNT = 72;
export const QUERY = 'query($h:String!,$g:String,$r:String!){layout(hashId:$h,geometry:$g,revisionId:$r)'
  + '{title geometry hashId privacy revision{hashId qmkVersion title createdAt layers{title position keys}'
  + ' combos{keyIndices layerIdx name trigger} config}}}';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_FILE = path.join(ROOT, 'layout', 'oryx.json');
const HALF_ROWS = [7, 7, 7, 6, 5, 4]; // keys per row in one half, thumb keys last

/** The project's special id for "toggle this layer" (src/layout.js writes TG of NUM as '!numlock'). */
export const TOGGLE_ID = { NUM: 'numlock' };

// ---------------------------------------------------------------- QMK code names
// What each code sends. Names: QMK's quantum/keycodes.h, quantum_keycodes.h, keymap_us.h and
// quantum_keycodes_legacy.h (long and short spellings), read from ZSA's fork on 2026-12-20.

const CODES = new Map();
const def = (entry, ...names) => { for (const n of names) CODES.set(n, entry); };
const char = (key) => ({ kind: 'char', key });
const named = (key) => ({ kind: 'named', key });
const keypad = (entry) => ({ ...entry, keypad: true });
const mod = (...mods) => ({ kind: 'mod', mods });
const mouse = (kind, dir) => ({ kind: 'mouse', mouse: kind, dir });
const special = (id) => ({ kind: 'special', id });
const C = 'Control', A = 'Alt', S = 'Shift', M = 'Meta';

for (const c of 'abcdefghijklmnopqrstuvwxyz') def(char(c), 'KC_' + c.toUpperCase());
for (const d of '1234567890') {
  def(char(d), 'KC_' + d);
  def(keypad(char(d)), 'KC_KP_' + d, 'KC_P' + d);
}
for (let n = 1; n <= 24; n++) def(named('F' + n), 'KC_F' + n);

// punctuation
def(char('-'), 'KC_MINUS', 'KC_MINS');
def(char('='), 'KC_EQUAL', 'KC_EQL');
def(char('['), 'KC_LEFT_BRACKET', 'KC_LBRC');
def(char(']'), 'KC_RIGHT_BRACKET', 'KC_RBRC');
def(char('\\'), 'KC_BACKSLASH', 'KC_BSLS');
def(char(';'), 'KC_SEMICOLON', 'KC_SCLN');
def(char("'"), 'KC_QUOTE', 'KC_QUOT');
def(char('`'), 'KC_GRAVE', 'KC_GRV');
def(char(','), 'KC_COMMA', 'KC_COMM');
def(char('.'), 'KC_DOT');
def(char('/'), 'KC_SLASH', 'KC_SLSH');

// the shifted-symbol names (the firmware sends Shift with the key; the trainer writes the character)
def(char('~'), 'KC_TILDE', 'KC_TILD');
def(char('!'), 'KC_EXCLAIM', 'KC_EXLM');
def(char('@'), 'KC_AT');
def(char('#'), 'KC_HASH');
def(char('$'), 'KC_DOLLAR', 'KC_DLR');
def(char('%'), 'KC_PERCENT', 'KC_PERC');
def(char('^'), 'KC_CIRCUMFLEX', 'KC_CIRC');
def(char('&'), 'KC_AMPERSAND', 'KC_AMPR');
def(char('*'), 'KC_ASTERISK', 'KC_ASTR');
def(char('('), 'KC_LEFT_PAREN', 'KC_LPRN');
def(char(')'), 'KC_RIGHT_PAREN', 'KC_RPRN');
def(char('_'), 'KC_UNDERSCORE', 'KC_UNDS');
def(char('+'), 'KC_PLUS');
def(char('{'), 'KC_LEFT_CURLY_BRACE', 'KC_LCBR');
def(char('}'), 'KC_RIGHT_CURLY_BRACE', 'KC_RCBR');
def(char('|'), 'KC_PIPE');
def(char(':'), 'KC_COLON', 'KC_COLN');
def(char('"'), 'KC_DOUBLE_QUOTE', 'KC_DQUO', 'KC_DQT');
def(char('<'), 'KC_LEFT_ANGLE_BRACKET', 'KC_LABK', 'KC_LT');
def(char('>'), 'KC_RIGHT_ANGLE_BRACKET', 'KC_RABK', 'KC_GT');
def(char('?'), 'KC_QUESTION', 'KC_QUES');

// named keys, as KeyboardEvent.key gives them (Space is the trainer's own name for ' ')
def(named('Enter'), 'KC_ENTER', 'KC_ENT');
def(named('Escape'), 'KC_ESCAPE', 'KC_ESC');
def(named('Backspace'), 'KC_BACKSPACE', 'KC_BSPC');
def(named('Tab'), 'KC_TAB');
def(named('Space'), 'KC_SPACE', 'KC_SPC');
def(named('CapsLock'), 'KC_CAPS_LOCK', 'KC_CAPS');
def(named('PrintScreen'), 'KC_PRINT_SCREEN', 'KC_PSCR');
def(named('ScrollLock'), 'KC_SCROLL_LOCK', 'KC_SCRL', 'KC_BRMD');
def(named('Pause'), 'KC_PAUSE', 'KC_PAUS', 'KC_BRK', 'KC_BRMU');
def(named('Insert'), 'KC_INSERT', 'KC_INS');
def(named('Home'), 'KC_HOME');
def(named('PageUp'), 'KC_PAGE_UP', 'KC_PGUP');
def(named('Delete'), 'KC_DELETE', 'KC_DEL');
def(named('End'), 'KC_END');
def(named('PageDown'), 'KC_PAGE_DOWN', 'KC_PGDN');
def(named('ArrowRight'), 'KC_RIGHT', 'KC_RGHT');
def(named('ArrowLeft'), 'KC_LEFT');
def(named('ArrowDown'), 'KC_DOWN');
def(named('ArrowUp'), 'KC_UP');
def(named('NumLock'), 'KC_NUM_LOCK', 'KC_NUM');
def(named('ContextMenu'), 'KC_APPLICATION', 'KC_APP');
def(named('Help'), 'KC_HELP');
def(named('Undo'), 'KC_UNDO');
def(named('Cut'), 'KC_CUT');
def(named('Copy'), 'KC_COPY');
def(named('Paste'), 'KC_PASTE', 'KC_PSTE');
def(named('Find'), 'KC_FIND');
def(named('Again'), 'KC_AGAIN', 'KC_AGIN');

// numeric keypad: the character is the same as the main block's; keypad: true keeps the difference
def(keypad(char('/')), 'KC_KP_SLASH', 'KC_PSLS');
def(keypad(char('*')), 'KC_KP_ASTERISK', 'KC_PAST');
def(keypad(char('-')), 'KC_KP_MINUS', 'KC_PMNS');
def(keypad(char('+')), 'KC_KP_PLUS', 'KC_PPLS');
def(keypad(char('.')), 'KC_KP_DOT', 'KC_PDOT');
def(keypad(char('=')), 'KC_KP_EQUAL', 'KC_PEQL', 'KC_KP_EQUAL_AS400');
def(keypad(char(',')), 'KC_KP_COMMA', 'KC_PCMM');
def(keypad(named('Enter')), 'KC_KP_ENTER', 'KC_PENT');

// media, volume, browser and system keys
def(named('AudioVolumeMute'), 'KC_AUDIO_MUTE', 'KC_MUTE', 'KC_KB_MUTE');
def(named('AudioVolumeUp'), 'KC_AUDIO_VOL_UP', 'KC_VOLU', 'KC_KB_VOLUME_UP');
def(named('AudioVolumeDown'), 'KC_AUDIO_VOL_DOWN', 'KC_VOLD', 'KC_KB_VOLUME_DOWN');
def(named('MediaTrackNext'), 'KC_MEDIA_NEXT_TRACK', 'KC_MNXT');
def(named('MediaTrackPrevious'), 'KC_MEDIA_PREV_TRACK', 'KC_MPRV');
def(named('MediaStop'), 'KC_MEDIA_STOP', 'KC_MSTP');
def(named('MediaPlayPause'), 'KC_MEDIA_PLAY_PAUSE', 'KC_MPLY');
def(named('MediaFastForward'), 'KC_MEDIA_FAST_FORWARD', 'KC_MFFD');
def(named('MediaRewind'), 'KC_MEDIA_REWIND', 'KC_MRWD');
def(named('LaunchMediaPlayer'), 'KC_MEDIA_SELECT', 'KC_MSEL');
def(named('Eject'), 'KC_MEDIA_EJECT', 'KC_EJCT');
def(named('LaunchMail'), 'KC_MAIL');
def(named('LaunchApplication2'), 'KC_CALCULATOR', 'KC_CALC');
def(named('LaunchApplication1'), 'KC_MY_COMPUTER', 'KC_MYCM');
def(named('BrowserSearch'), 'KC_WWW_SEARCH', 'KC_WSCH');
def(named('BrowserHome'), 'KC_WWW_HOME', 'KC_WHOM');
def(named('BrowserBack'), 'KC_WWW_BACK', 'KC_WBAK');
def(named('BrowserForward'), 'KC_WWW_FORWARD', 'KC_WFWD');
def(named('BrowserStop'), 'KC_WWW_STOP', 'KC_WSTP');
def(named('BrowserRefresh'), 'KC_WWW_REFRESH', 'KC_WREF');
def(named('BrowserFavorites'), 'KC_WWW_FAVORITES', 'KC_WFAV');
def(named('BrightnessUp'), 'KC_BRIGHTNESS_UP', 'KC_BRIU');
def(named('BrightnessDown'), 'KC_BRIGHTNESS_DOWN', 'KC_BRID');
def(named('Power'), 'KC_SYSTEM_POWER', 'KC_PWR', 'KC_KB_POWER');
def(named('Standby'), 'KC_SYSTEM_SLEEP', 'KC_SLEP');
def(named('WakeUp'), 'KC_SYSTEM_WAKE', 'KC_WAKE');

// modifiers: left and right are the same modifier to a web page and to the trainer
def(mod(C), 'KC_LEFT_CTRL', 'KC_LCTL', 'KC_LCTRL', 'KC_RIGHT_CTRL', 'KC_RCTL', 'KC_RCTRL', 'LCTL_T', 'RCTL_T', 'CTL_T');
def(mod(S), 'KC_LEFT_SHIFT', 'KC_LSFT', 'KC_LSHIFT', 'KC_RIGHT_SHIFT', 'KC_RSFT', 'KC_RSHIFT', 'LSFT_T', 'RSFT_T', 'SFT_T');
def(mod(A), 'KC_LEFT_ALT', 'KC_LALT', 'KC_LOPT', 'KC_RIGHT_ALT', 'KC_RALT', 'KC_ROPT', 'KC_ALGR',
  'LALT_T', 'RALT_T', 'ALT_T', 'LOPT_T', 'ROPT_T', 'OPT_T', 'ALGR_T');
def(mod(M), 'KC_LEFT_GUI', 'KC_LGUI', 'KC_LCMD', 'KC_LWIN', 'KC_RIGHT_GUI', 'KC_RGUI', 'KC_RCMD', 'KC_RWIN',
  'LGUI_T', 'RGUI_T', 'GUI_T', 'LCMD_T', 'RCMD_T', 'CMD_T', 'LWIN_T', 'RWIN_T', 'WIN_T');
def(mod(C, A, S, M), 'ALL_T', 'HYPR_T', 'KC_HYPR');
def(mod(C, A, S), 'MEH_T', 'KC_MEH');
def(mod(C, S), 'C_S_T', 'RCS_T');
def(mod(C, A, M), 'LCAG_T', 'RCAG_T');
def(mod(S, M), 'LSG_T', 'RSG_T', 'SGUI_T', 'SCMD_T', 'SWIN_T');
def(mod(A, M), 'LAG_T', 'RAG_T');
def(mod(C, A), 'LCA_T');
def(mod(A, S), 'LSA_T', 'RSA_T', 'SAGR_T');

// mouse keys: Oryx's long names, QMK's older short names and QMK's current names
for (const [dir, long, short, now] of [['up', 'UP', 'U', 'UP'], ['down', 'DOWN', 'D', 'DOWN'], ['left', 'LEFT', 'L', 'LEFT'], ['right', 'RIGHT', 'R', 'RGHT']]) {
  def(mouse('move', dir), 'KC_MS_' + long, 'KC_MS_' + short, 'QK_MOUSE_CURSOR_' + long, 'MS_' + now);
  def(mouse('wheel', dir), 'KC_MS_WH_' + long, 'KC_WH_' + short, 'QK_MOUSE_WHEEL_' + long, 'MS_WHL' + short);
}
['left', 'right', 'middle', 'back', 'forward'].forEach((button, i) => {
  const n = i + 1;
  def(mouse('btn', button), 'KC_MS_BTN' + n, 'KC_BTN' + n, 'QK_MOUSE_BUTTON_' + n, 'MS_BTN' + n);
});

// firmware features the trainer knows
def(special('capsword'), 'CW_TOGG', 'QK_CAPS_WORD_TOGGLE', 'CAPS_WORD', 'CAPSWRD');
def(special('reset'), 'QK_BOOT', 'QK_BOOTLOADER', 'RESET');

def({ kind: 'none' }, 'KC_NO', 'XXXXXXX');
def({ kind: 'transparent' }, 'KC_TRANSPARENT', 'KC_TRNS', '_______');

/** Layer keys: the code, with the layer number in the action's "layer". */
const LAYER_CODES = {
  MO: (name) => ({ type: 'layer', layer: name }),
  TG: (name) => ({ type: 'special', id: TOGGLE_ID[name] ?? 'toggle-' + name }),
  TO: (name) => ({ type: 'special', id: 'to-' + name }),
  TT: (name) => ({ type: 'special', id: 'tt-' + name }),
  OSL: (name) => ({ type: 'special', id: 'osl-' + name }),
};

/** Codes that change something inside the keyboard and send nothing a web page can see. */
const IGNORED = [
  [/^(RGB($|_)|RM_|UG_|LM_|QK_RGB_MATRIX_|QK_UNDERGLOW_|QK_LED_MATRIX_|HSV_|TOGGLE_LAYER_COLOR$|LED_LEVEL$)/, 'RGB lighting'],
  [/^(BL_|QK_BACKLIGHT_)/, 'backlight'],
  [/^(AU_|MU_|CK_|QK_AUDIO_|QK_MUSIC_)/, 'keyboard speaker'],
  [/^(HF_|QK_HAPTIC_)/, 'haptic feedback'],
  [/^(KC_MS_ACCEL|KC_ACL|MS_ACL|QK_MOUSE_ACCELERATION_)[012]$/, 'mouse key speed'],
  [/^(EE_CLR|QK_CLEAR_EEPROM|QK_RBT|QK_REBOOT|DB_TOGG|QK_DEBUG_TOGGLE|NK_ON|NK_OFF|NK_TOGG|WEBUSB_PAIR)$/, 'keyboard setting'],
];

/** Codes this tool recognises and declines to translate, with the reason. */
const DECLINED = [
  [/^(KC_NONUS_HASH|KC_NUHS|KC_NONUS_BACKSLASH|KC_NUBS)$/, 'what this key types depends on the keyboard layout set in the operating system'],
  [/^KC_(INTERNATIONAL_|INT|LANGUAGE_|LNG)[1-9]$/, 'what this key does depends on the keyboard layout set in the operating system'],
  [/^(KC_MS_BTN|KC_BTN|MS_BTN|QK_MOUSE_BUTTON_)[678]$/, 'mouse buttons 6 to 8 have no name in the trainer'],
  [/^(LT|LM|MT|DF|PDF)$/, 'this layer or mod-tap code was not seen in a real Oryx layout; its fields are not known'],
];

// ---------------------------------------------------------------- translation

const MOD_WORDS = [
  [/hyper|hypr/i, [C, A, S, M]],
  [/meh/i, [C, A, S]],
  [/ctrl|ctl|control/i, [C]],
  [/shift|sft/i, [S]],
  [/alt|opt|algr/i, [A]],
  [/gui|cmd|command|win|meta|super/i, [M]],
];
const modsInName = (name) => MOD_WORDS.flatMap(([re, mods]) => (re.test(name) ? mods : []));
const ordered = (mods) => MOD_ORDER.filter((m) => mods.includes(m));

/**
 * Reads the "modifiers" of an Oryx action. Returns { mods: [...] } in the trainer's order
 * (Control, Alt, Shift, Meta), or { error } for a shape this tool does not know.
 * Verified shape: an object of booleans named leftCtrl, rightShift and so on. Also accepted:
 * a list of names, or one string of names ('MOD_LCTL|MOD_LSFT', 'ctrl+shift').
 */
export function readModifiers(value) {
  if (value == null) return { mods: [] };
  const found = [];
  const add = (name) => {
    const mods = modsInName(name);
    found.push(...mods);
    return mods.length > 0;
  };
  if (typeof value === 'string') {
    for (const word of value.split(/[^A-Za-z0-9_]+/).filter(Boolean)) {
      if (!add(word)) return { error: `"${word}" is not a modifier name this tool knows` };
    }
  } else if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item !== 'string' || !add(item)) return { error: `${JSON.stringify(item)} is not a modifier name this tool knows` };
    }
  } else if (typeof value === 'object') {
    for (const [name, on] of Object.entries(value)) {
      if (on == null || on === false) continue;
      if (on !== true) return { error: `"${name}" is ${JSON.stringify(on)}, not true or false` };
      if (!add(name)) return { error: `"${name}" is not a modifier name this tool knows` };
    }
  } else {
    return { error: `it is ${JSON.stringify(value)}` };
  }
  return { mods: ordered(found) };
}

function keyEmission(entry, mods) {
  let key = entry.key;
  const set = new Set(mods);
  const isChar = entry.kind === 'char';
  if (isChar && set.has(S) && !entry.keypad) {
    // The trainer writes what arrives: Shift+1 is '!', Shift+a is 'A', Ctrl+Shift+t is 'C-S-t'
    // and Ctrl+Shift+1 is 'C-!' (the same rules as sigFromEvent in src/signature.js).
    if (/^[a-z]$/.test(key)) {
      if (set.size === 1) { key = key.toUpperCase(); set.delete(S); }
    } else if (SHIFT_PAIRS[key]) {
      key = SHIFT_PAIRS[key];
      set.delete(S);
    } else if (UNSHIFT[key]) {
      set.delete(S); // a name such as KC_LCBR already includes Shift
    }
  }
  const list = ordered([...set]);
  const em = { type: 'key', sig: sig(key, list), key, mods: list, char: isChar && list.length === 0 };
  if (entry.keypad) em.keypad = true;
  return em;
}

function modEmission(mods) {
  const list = ordered(mods);
  if (list.length === 1) return { type: 'mod', mod: list[0] };
  const joined = list.join('+');
  const name = list.length === 4 ? 'Hyper' : joined === 'Control+Alt+Shift' ? 'Meh' : joined;
  return { type: 'mod', mod: name, mods: list };
}

/**
 * One Oryx action ({ code, layer, modifiers, ... }: a key's "tap" or "hold") as a parsed emission.
 * Returns the shapes src/layout.js keeps in BINDINGS (key, mod, layer, mouse, special), or
 * { type: 'transparent' }, { type: 'none' }, { type: 'ignored', what, code } or
 * { type: 'unmapped', raw, why }.
 */
export function translateAction(action, layerNames = layout.LAYERS) {
  const unmapped = (why) => ({ type: 'unmapped', raw: action, why });
  if (action == null || typeof action !== 'object' || Array.isArray(action)) return unmapped('this is not an action object');
  if (typeof action.code !== 'string' || !action.code.trim()) return unmapped('the action has no "code"');
  const code = action.code.trim();
  if (action.macro != null) return unmapped('a macro: the trainer has no notation for a key that types a sequence');

  const read = readModifiers(action.modifiers);
  if (read.error) return unmapped(`"modifiers" is ${JSON.stringify(action.modifiers)}: ${read.error}`);
  const mods = read.mods;

  if (code === 'OSM') { // one-shot modifier; this shape was not seen in a real layout
    const one = readModifiers(action.modifier ?? action.modifiers);
    if (one.error || !one.mods.length) return unmapped('a one-shot modifier whose modifier this tool cannot read');
    return { type: 'special', id: 'osm-' + modEmission(one.mods).mod };
  }
  if (action.modifier != null) return unmapped(`"modifier" is ${JSON.stringify(action.modifier)}: what Oryx means by it was not seen in a real layout`);

  if (Object.hasOwn(LAYER_CODES, code)) {
    if (!Number.isInteger(action.layer) || action.layer < 0) return unmapped(`${code} without a layer number`);
    if (mods.length) return unmapped(`${code} with modifiers: the trainer has no notation for it`);
    return LAYER_CODES[code](layerNames[action.layer] ?? 'L' + action.layer);
  }

  const entry = CODES.get(code) ?? CODES.get(code.toUpperCase());
  if (!entry) {
    for (const [re, what] of IGNORED) {
      if (!re.test(code)) continue;
      return mods.length ? unmapped(`${code} with modifiers`) : { type: 'ignored', what, code };
    }
    for (const [re, why] of DECLINED) if (re.test(code)) return unmapped(why);
    return unmapped('this tool does not know the code ' + code);
  }
  switch (entry.kind) {
    case 'char':
    case 'named':
      return keyEmission(entry, mods);
    case 'mod':
      return modEmission([...entry.mods, ...mods]);
    case 'mouse':
      if (mods.length) return unmapped('a mouse key with modifiers: the trainer has no notation for it');
      return { type: 'mouse', kind: entry.mouse, dir: entry.dir };
    case 'special':
      if (mods.length) return unmapped(`${code} with modifiers`);
      return { type: 'special', id: entry.id };
    default: // 'transparent' or 'none'
      return { type: entry.kind };
  }
}

/**
 * One Oryx key object as the parsed emission src/layout.js would hold for it.
 *
 * key         the key as Oryx stores it: { tap, hold, doubleTap, tapHold, ... }
 * layerIndex  the position of the layer the key is on. No rule depends on it today; it is part of
 *             the call so that one can be added without changing the callers.
 * layerNames  the project's layer names by position (LAYERS): MO with layer 1 becomes
 *             { type: 'layer', layer: layerNames[1] }
 *
 * Returns a BINDINGS shape (key / mod / layer / taphold / mouse / special), or
 * { type: 'transparent' } (KC_TRANSPARENT, or a key with no tap and no hold),
 * { type: 'none' } (KC_NO), { type: 'ignored', what, code } (lighting, speaker: nothing a web
 * page can see) or { type: 'unmapped', raw, why }. A key on the numeric keypad carries
 * keypad: true. A double-tap or tap-then-hold action is returned beside the result as `also`.
 */
export function translateKey(key, layerIndex = 0, layerNames = layout.LAYERS) {
  const unmapped = (why) => ({ type: 'unmapped', raw: key, why });
  if (key == null || typeof key !== 'object' || Array.isArray(key)) return unmapped('this is not a key object');
  const tap = key.tap ?? null;
  const hold = key.hold ?? null;
  let out;
  if (!tap && !hold) {
    out = { type: 'transparent' }; // Oryx compiles a key with nothing on it to KC_TRANSPARENT
  } else if (!hold) {
    out = translateAction(tap, layerNames);
    if (out.type === 'unmapped') out = unmapped(out.why);
  } else {
    const h = translateAction(hold, layerNames);
    const t = tap ? translateAction(tap, layerNames) : null;
    if (t?.type === 'unmapped') out = unmapped('tap: ' + t.why);
    else if (h.type === 'unmapped') out = unmapped('hold: ' + h.why);
    else if (!t) {
      // Hold only. Oryx compiles a modifier to the plain modifier key and MO to MO.
      out = h.type === 'mod' || h.type === 'layer' ? h : unmapped('a hold with no tap that is neither a modifier nor a layer: not seen in a real layout');
    } else if (['transparent', 'none', 'ignored'].includes(t.type) || ['transparent', 'none', 'ignored'].includes(h.type)) {
      out = unmapped('a tap-hold key with a side that sends nothing: the trainer has no notation for it');
    } else {
      out = { type: 'taphold', tap: t, hold: h };
    }
  }
  if (out.type !== 'unmapped') {
    const also = {};
    for (const field of ['doubleTap', 'tapHold']) if (key[field] != null) also[field] = translateAction(key[field], layerNames);
    if (Object.keys(also).length) out = { ...out, also };
  }
  return out;
}

// ---------------------------------------------------------------- the notation of src/layout.js

/** An emission in the compact notation of src/layout.js: 'a', '<Home>', 'C-S-<Tab>', '@Shift', { tap, hold }. */
export function specOf(em) {
  if (em == null) return null;
  switch (em.type) {
    case 'key': {
      const body = [...em.key].length === 1 ? em.key : `<${em.key}>`;
      return ordered(em.mods ?? []).map((m) => m[0] + '-').join('') + body; // C- A- S- M-
    }
    case 'mod': return '@' + em.mod;
    case 'layer': return '>' + em.layer;
    case 'mouse': return `~${em.kind}-${em.dir}`;
    case 'special': return '!' + em.id;
    case 'taphold': return { tap: specOf(em.tap), hold: specOf(em.hold) };
    default: return null; // transparent, none, ignored, unmapped: the notation has no word for them
  }
}

const quote = (s) => {
  const body = s.replace(/\\/g, '\\\\');
  if (!s.includes("'")) return `'${body}'`;
  if (!s.includes('"')) return `"${body}"`;
  return `'${body.replace(/'/g, "\\'")}'`;
};

/** A spec as JavaScript source. With hrm: true a character with a modifier hold is written hrm('a', 'Meta'). */
function literal(spec, { hrm = false } = {}) {
  if (spec == null) return 'null';
  if (typeof spec === 'string') return quote(spec);
  if (hrm && typeof spec.tap === 'string' && [...spec.tap].length === 1 && /^@[A-Z][a-z]+$/.test(spec.hold ?? '')) {
    return `hrm(${quote(spec.tap)}, ${quote(spec.hold.slice(1))})`;
  }
  return `{ tap: ${literal(spec.tap)}, hold: ${literal(spec.hold)} }`;
}

const tapSide = (em) => (em?.type === 'taphold' ? em.tap : em);
const isKeypad = (em) => tapSide(em)?.keypad === true;
const isReal = (em) => em != null && ['key', 'mod', 'layer', 'mouse', 'special', 'taphold'].includes(em.type);
const canon = (em) => JSON.stringify(specOf(em));

/** How one side of a difference is written out. */
function show(em, { keypad = false, base = false } = {}) {
  if (em == null) return base ? '(nothing)' : '(transparent)';
  switch (em.type) {
    case 'transparent': return base ? '(nothing)' : '(transparent)';
    case 'none': return base ? '(nothing)' : '(no key: KC_NO)';
    case 'ignored': return `(${em.what}: ${em.code})`;
    case 'unmapped': return '(unmapped)';
    default: return literal(specOf(em)) + (keypad ? ' (keypad key)' : '');
  }
}

// ---------------------------------------------------------------- reading an Oryx file

class OryxFileError extends Error {}

/**
 * Finds the layout in what Oryx returned. Accepts the whole GraphQL answer ({ data: { layout } }),
 * a layout ({ revision }) or a revision ({ layers }). Layers come back sorted by position.
 * keyCount: the number of keys every layer must have (null to skip the check).
 */
export function readExport(json, { keyCount = KEY_COUNT } = {}) {
  if (json == null || typeof json !== 'object') throw new OryxFileError('The file does not hold a JSON object.');
  const said = Array.isArray(json.errors) ? ' Oryx said: ' + json.errors.map((e) => e?.message ?? JSON.stringify(e)).join('; ') : '';
  const found = json.data !== undefined ? json.data?.layout : json.layout !== undefined ? json.layout : json;
  const bare = found === json && json.revision === undefined && !Array.isArray(json.layers);
  if (found == null || (bare && said)) {
    throw new OryxFileError('Oryx returned no layout: the id does not exist, or the layout is private.' + said);
  }
  if (found.revision === null) throw new OryxFileError('Oryx returned the layout without a revision: the revision id may not exist.');
  const revision = found.revision !== undefined ? found.revision : Array.isArray(found.layers) ? found : null;
  if (revision == null || !Array.isArray(revision.layers) || !revision.layers.length) {
    throw new OryxFileError('No layers found. Expected Oryx\'s answer: data.layout.revision.layers.');
  }
  const layers = revision.layers.map((l, i) => {
    let keys = l?.keys;
    if (typeof keys === 'string') { try { keys = JSON.parse(keys); } catch { keys = null; } }
    if (!Array.isArray(keys)) throw new OryxFileError(`Layer ${i} has no list of keys.`);
    return { title: typeof l.title === 'string' ? l.title : '', position: Number.isInteger(l.position) ? l.position : i, keys };
  }).sort((a, b) => a.position - b.position);
  if (keyCount != null) {
    const geometry = found.geometry;
    if (typeof geometry === 'string' && geometry !== GEOMETRY) {
      throw new OryxFileError(`This file is a layout for "${geometry}". The trainer's tables are for the Moonlander ("${GEOMETRY}").`);
    }
    for (const [i, l] of layers.entries()) {
      if (l.keys.length !== keyCount) throw new OryxFileError(`Layer ${i} has ${l.keys.length} keys; a Moonlander layer has ${keyCount}.`);
    }
  }
  return {
    title: found.title ?? null, hashId: found.hashId ?? null, geometry: found.geometry ?? null,
    revisionId: revision.hashId ?? null, createdAt: revision.createdAt ?? null,
    layers, combos: revision.combos ?? null,
  };
}

/** A sentence for a file whose layer positions are not 0, 1, 2, ...; null when they are. */
function oddPositions(file) {
  const positions = file.layers.map((l) => l.position);
  if (positions.every((p, i) => p === i)) return null;
  return `The layer positions in the Oryx file are ${positions.join(', ')}, not 0 to ${positions.length - 1}. The layers were taken in that order; a key that names a layer by number may name the wrong one.`;
}

function defaultProject() {
  return {
    LAYERS: layout.LAYERS, BOARD_LAYERS: layout.BOARD_LAYERS ?? null,
    BINDINGS: layout.BINDINGS, COMBOS: layout.COMBOS ?? [], KEYPAD: layout.KEYPAD ?? {},
    keyName: layout.keyName,
  };
}

/**
 * Which of the project's layers each layer of the file is. Oryx keeps layers in the order the
 * keyboard numbers them, which need not be the order the project lists them in, so:
 *   by title        a layer whose title is the name of a project layer (case and surrounding
 *                   spaces aside), and is no other layer's title in the file, is that layer;
 *   by elimination  every other layer takes the next project layer that no title claimed, in the
 *                   keyboard's order (BOARD_LAYERS, or LAYERS for a project without that table).
 *                   With no usable title at all, this is pairing by position.
 * Returns { by, names, how }:
 *   names[i]  the project's name for the file's layer i, or 'L<i>' when the project has none left.
 *             It is also what a key that names layer i by number means, so it runs on past the
 *             file's last layer with the project layers still unclaimed.
 *   how[i]    'title', 'order' (by elimination) or null (no project layer), per layer of the file.
 *   by        'title' when every layer of the file was paired by title, 'position' when none was,
 *             'both' otherwise.
 */
function nameLayers(file, project) {
  const known = new Map(project.LAYERS.map((name) => [name.toLowerCase(), name]));
  const order = Array.isArray(project.BOARD_LAYERS) ? project.BOARD_LAYERS : project.LAYERS;
  const titleOf = (l) => l.title.trim().toLowerCase();
  const count = new Map();
  for (const l of file.layers) count.set(titleOf(l), (count.get(titleOf(l)) ?? 0) + 1);
  const names = file.layers.map((l) => (count.get(titleOf(l)) === 1 ? known.get(titleOf(l)) ?? null : null));
  const how = names.map((name) => (name ? 'title' : null));
  const free = order.filter((name) => !names.includes(name));
  names.forEach((name, i) => {
    if (name) return;
    if (free.length) { names[i] = free.shift(); how[i] = 'order'; } else names[i] = 'L' + i;
  });
  names.push(...free); // layer numbers past the end of the file
  const titled = how.filter((h) => h === 'title').length;
  return { by: titled === file.layers.length ? 'title' : titled ? 'both' : 'position', names, how };
}

/** Every layer of the file, translated; `names` as nameLayers gives them. */
function translateAll(file, names) {
  return file.layers.map((l, i) => ({
    index: i, name: names[i] ?? 'L' + i, title: l.title, position: l.position,
    keys: l.keys.map((k) => translateKey(k, i, names)),
  }));
}

/**
 * One row per layer of the file, in the file's order, then one per project layer the file has no
 * layer for: { index, name, title, how, warning }. index is the layer's number in the file (null for a
 * project layer without one); name is the project's layer (null when it has none); how is 'title',
 * 'order' (by elimination) or null, as nameLayers gives it.
 */
function pairLayers(file, project, naming = nameLayers(file, project)) {
  const pairing = file.layers.map((oryx, i) => {
    const name = project.LAYERS.includes(naming.names[i]) ? naming.names[i] : null;
    const title = oryx.title.trim();
    const warning = name && title.toLowerCase() !== name.toLowerCase()
      ? `Oryx's title is ${title ? `"${title}"` : 'empty'}, the trainer's name is ${name}` : null;
    return { index: i, name, title: oryx.title, how: name ? naming.how[i] : null, warning };
  });
  const paired = new Set(pairing.map((p) => p.name));
  for (const name of project.LAYERS) if (!paired.has(name)) pairing.push({ index: null, name, title: null, how: null, warning: null });
  return pairing;
}

const combosOf = (file) => (Array.isArray(file.combos) ? file.combos : []);

function translateCombo(combo, names) {
  const keys = Array.isArray(combo?.keyIndices) && combo.keyIndices.every((k) => Number.isInteger(k) && k >= 0 && k < KEY_COUNT)
    ? [...combo.keyIndices].sort((a, b) => a - b) : null;
  const trigger = combo?.trigger;
  let em;
  if (typeof trigger === 'string') em = translateAction({ code: trigger }, names);
  else if (trigger && typeof trigger === 'object' && typeof trigger.code === 'string') em = translateAction(trigger, names);
  else if (trigger && typeof trigger === 'object' && (trigger.tap || trigger.hold)) em = translateKey(trigger, combo?.layerIdx ?? 0, names);
  else em = { type: 'unmapped', raw: trigger, why: 'the combo\'s "trigger" has a shape this tool does not know' };
  if (!keys) em = { type: 'unmapped', raw: combo, why: 'the combo\'s "keyIndices" is not a list of key numbers 0 to 71' };
  else if (em.type !== 'unmapped' && !isReal(em)) em = { type: 'unmapped', raw: combo, why: 'the combo sends nothing the trainer can write' };
  return { keys, em, name: typeof combo?.name === 'string' ? combo.name : '', layerIdx: combo?.layerIdx ?? null, raw: combo };
}

// ---------------------------------------------------------------- check

/**
 * Compares an Oryx answer with the project's tables. Nothing is printed; see formatCheck.
 * Returns { meta, pairing, differences, unmapped, ignored, notes, layersCompared }.
 * `project` defaults to src/layout.js: { LAYERS, BINDINGS, COMBOS, KEYPAD, keyName }.
 */
export function check(json, project = defaultProject()) {
  const file = readExport(json);
  const naming = nameLayers(file, project);
  const { names } = naming;
  const layers = translateAll(file, names);
  const differences = [], unmapped = [], ignored = [], notes = [];
  if (oddPositions(file)) notes.push(oddPositions(file));
  const baseName = project.LAYERS[0];
  const baseT = project.BINDINGS[baseName] ?? [];
  const baseO = layers[0]?.keys ?? [];
  const keyName = (k) => project.keyName?.(k) ?? '';
  const setKeys = (keys) => keys.filter((em) => em.type !== 'transparent' && em.type !== 'none').length;

  // The keyboard starts on the file's first layer, and a transparent key falls through to it.
  if (layers.length && layers[0].name !== baseName) {
    differences.push({
      kind: 'layer', layer: baseName, layerIndex: 0, key: null,
      text: `Oryx's first layer is "${layers[0].title}", which pairs with ${project.LAYERS.includes(layers[0].name) ? layers[0].name : 'no layer of the trainer'}; the trainer's first layer is ${baseName}. Transparent keys are compared against the wrong layer until this is put right.`,
    });
  }

  let compared = 0;
  for (let i = 0; i < layers.length; i++) {
    const layerName = layers[i].name;
    if (!project.LAYERS.includes(layerName)) {
      differences.push({
        kind: 'layer', layer: layerName, layerIndex: i, key: null,
        text: `Oryx has a layer at position ${i} ("${layers[i].title}", ${plural(setKeys(layers[i].keys), 'key')} set); the trainer has no layer for it`,
      });
      continue;
    }
    compared++;
    const table = project.BINDINGS[layerName] ?? [];
    const kpList = project.KEYPAD?.[layerName] ?? [];
    const off = [], sameEffect = [];
    for (let k = 0; k < KEY_COUNT; k++) {
      const o = layers[i].keys[k];
      const t = table[k] ?? null;
      const tKeypad = kpList.includes(k);
      const differ = () => differences.push({
        kind: 'key', layer: layerName, layerIndex: i, key: k, name: keyName(k),
        oryx: show(o, { keypad: isKeypad(o), base: i === 0 }), trainer: show(t, { keypad: tKeypad, base: i === 0 }),
      });
      if (o.type === 'unmapped') {
        unmapped.push({ layer: layerName, layerIndex: i, key: k, name: keyName(k), why: o.why, raw: o.raw });
        continue;
      }
      if (o.also) {
        const extra = Object.entries(o.also).map(([field, em]) => `${field} ${em.type === 'unmapped' ? '(unmapped)' : show(em)}`).join(', ');
        notes.push(`${layerName} key ${k} (${keyName(k)}) also has ${extra} in Oryx. The trainer's tables describe tap and hold only; this is not compared.`);
      }
      if (isReal(o)) {
        if (t != null) { if (canon(o) !== canon(t) || isKeypad(o) !== tKeypad) differ(); continue; }
        // Oryx has a key where the trainer is transparent: the same thing if it repeats BASE's key.
        const below = i > 0 ? baseT[k] ?? null : null;
        if (below != null && canon(o) === canon(below) && isKeypad(o) === (project.KEYPAD?.[baseName] ?? []).includes(k)) sameEffect.push(k);
        else differ();
        continue;
      }
      if (o.type === 'ignored') {
        if (t == null) ignored.push({ layer: layerName, key: k, what: o.what, code: o.code });
        else differ();
        continue;
      }
      // transparent or none
      if (t == null) { if (o.type === 'none' && i > 0) off.push(k); continue; }
      const below = i > 0 && o.type === 'transparent' ? baseO[k] : null;
      if (isReal(below) && canon(below) === canon(t) && isKeypad(below) === tKeypad) sameEffect.push(k);
      else differ();
    }
    if (off.length) {
      notes.push(`${layerName}: Oryx switches off ${plural(off.length, 'key')} (KC_NO): ${off.join(' ')}. src/layout.js cannot write a switched-off key and treats ${off.length === 1 ? 'it' : 'them'} as transparent. Not counted.`);
    }
    if (sameEffect.length) {
      notes.push(`${layerName}: ${plural(sameEffect.length, 'key')} (${sameEffect.join(' ')}) ${sameEffect.length === 1 ? 'is' : 'are'} transparent on one side and written out as the same key as BASE on the other. Same effect. Not counted.`);
    }
  }
  const inFile = new Set(layers.map((l) => l.name));
  for (const name of project.LAYERS) {
    if (inFile.has(name)) continue;
    const set = (project.BINDINGS[name] ?? []).filter((em) => em != null).length;
    differences.push({
      kind: 'layer', layer: name, layerIndex: null, key: null,
      text: `the trainer lists ${plural(set, 'key')} on this layer; the Oryx file has no layer for it`,
    });
  }

  // The keyboard reports a layer by its number, which is the layer's place in Oryx. A layer
  // paired by its title says what that place is; one paired by elimination was only assumed.
  if (Array.isArray(project.BOARD_LAYERS)) {
    const moved = layers.some((l, i) => naming.how[i] === 'title' && project.BOARD_LAYERS[i] !== l.name);
    if (moved) {
      const theirs = layers.map((l) => (project.LAYERS.includes(l.name) ? l.name : `"${l.title}"`));
      differences.push({
        kind: 'order', layer: 'BOARD_LAYERS', layerIndex: null, key: null,
        text: `Oryx's order is ${theirs.join(', ')}; BOARD_LAYERS in src/layout.js is ${project.BOARD_LAYERS.join(', ')}. The keyboard reports a layer by its number in Oryx's order, and the USB link names it from BOARD_LAYERS.`,
      });
    }
  }

  // combos
  const oryxCombos = combosOf(file).map((c) => translateCombo(c, names));
  const ours = project.COMBOS ?? [];
  if (!oryxCombos.length) {
    if (ours.length) notes.push(`Combos: the Oryx file has none; src/layout.js lists ${ours.length} (${ours.map((c) => c.id).join(', ')}). Not compared.`);
  } else {
    const keyOf = (keys) => [...keys].sort((a, b) => a - b).join('+');
    const label = (keys) => `${keys.join('+')} (${keys.map(keyName).join(' + ')})`;
    const seen = new Set();
    for (const c of oryxCombos) {
      if (c.layerIdx != null && c.layerIdx !== 0) {
        notes.push(`Combo ${JSON.stringify(c.name)} has layerIdx ${JSON.stringify(c.layerIdx)} in Oryx. COMBOS in src/layout.js has no layer; this is not compared.`);
      }
      if (c.em.type === 'unmapped') {
        unmapped.push({ layer: 'combo', layerIndex: null, key: null, name: c.name, why: c.em.why, raw: c.raw });
        if (c.keys) seen.add(keyOf(c.keys));
        continue;
      }
      seen.add(keyOf(c.keys));
      const mine = ours.find((x) => keyOf(x.keys) === keyOf(c.keys));
      const sends = literal(specOf(c.em));
      if (!mine) differences.push({ kind: 'combo', layer: 'combo', key: null, text: `keys ${label(c.keys)}: Oryx sends ${sends}; the trainer has no combo on these keys` });
      else if (JSON.stringify(mine.sends) !== canon(c.em)) differences.push({ kind: 'combo', layer: 'combo', key: null, text: `keys ${label(c.keys)}: Oryx sends ${sends}; the trainer sends ${literal(mine.sends)}` });
    }
    for (const mine of ours) {
      if (!seen.has(keyOf(mine.keys))) differences.push({ kind: 'combo', layer: 'combo', key: null, text: `keys ${label([...mine.keys].sort((a, b) => a - b))}: the trainer sends ${literal(mine.sends)}; Oryx has no combo on these keys` });
    }
  }

  return {
    meta: { title: file.title, hashId: file.hashId, revisionId: file.revisionId, createdAt: file.createdAt },
    pairing: pairLayers(file, project, naming), pairedBy: naming.by,
    differences, unmapped, ignored, notes, layersCompared: compared,
  };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function describeFile(meta) {
  const parts = [`Oryx layout ${meta.title ? `"${meta.title}"` : '(no title)'}`];
  if (meta.hashId) parts.push(`(${meta.hashId})`);
  if (meta.revisionId) parts.push(`revision ${meta.revisionId}`);
  if (meta.createdAt) parts.push(`of ${meta.createdAt}`);
  return parts.join(' ');
}

const PAIRED = {
  title: 'Layers, paired by title (the number is the layer\'s place in Oryx, which is the number the keyboard reports):',
  both: 'Layers, paired by title where the title is the name of one trainer layer; the rest took the trainer layers left over, in the keyboard\'s order:',
  position: 'Layers, paired by position (no title in the Oryx file is the name of one trainer layer):',
};

function pairingLines(pairing, by = 'position') {
  const lines = [PAIRED[by] ?? PAIRED.position];
  const w = Math.max(...pairing.map((p) => (p.name ?? '(none)').length));
  for (const p of pairing) {
    const oryx = p.title == null ? 'no layer for it in the Oryx file' : `Oryx "${p.title}"`;
    lines.push(`  ${p.index ?? '-'}  ${(p.name ?? '(none)').padEnd(w)}  ${oryx}${by === 'both' && p.how === 'order' ? '  (left over)' : ''}`);
  }
  for (const p of pairing) if (p.warning) lines.push(`  warning: layer ${p.index}: ${p.warning}`);
  return lines;
}

const compactRaw = (raw) => JSON.stringify(raw, (_, v) => (v === null ? undefined : v));

/** The text `check` prints for a result of check(). */
export function formatCheck(result) {
  const lines = [describeFile(result.meta), '', ...pairingLines(result.pairing, result.pairedBy), ''];
  const { differences, unmapped, ignored, notes } = result;
  if (differences.length) {
    lines.push(`Differences (${differences.length}): layer, key number, the key's BASE legend, what Oryx has, what the trainer (src/layout.js) has`);
    const keyed = differences.filter((d) => d.kind === 'key');
    const lw = Math.max(0, ...keyed.map((d) => d.layer.length));
    const nw = Math.max(0, ...keyed.map((d) => d.name.length));
    const ow = Math.min(44, Math.max(0, ...keyed.map((d) => d.oryx.length)));
    for (const d of differences) {
      if (d.kind === 'key') {
        lines.push(`  ${d.layer.padEnd(lw)}  key ${String(d.key).padStart(2)}  ${d.name.padEnd(nw)}  Oryx: ${d.oryx.padEnd(ow)}  trainer: ${d.trainer}`);
      } else {
        lines.push(`  ${d.layer}: ${d.text}`);
      }
    }
    lines.push('');
  }
  if (unmapped.length) {
    lines.push(`Unmapped (${unmapped.length}): keys in the Oryx file that this tool cannot translate`);
    for (const u of unmapped) {
      const where = u.key == null ? `combo "${u.name}"` : `${u.layer} key ${u.key} (${u.name})`;
      lines.push(`  ${where}: ${u.why}`);
      lines.push(`    ${compactRaw(u.raw)}`);
    }
    lines.push('');
  }
  if (ignored.length) {
    const byWhat = new Map();
    for (const g of ignored) byWhat.set(g.what, [...(byWhat.get(g.what) ?? []), `${g.layer} ${g.key}`]);
    lines.push(`Not compared (${plural(ignored.length, 'key')}): these change something inside the keyboard and send nothing a web page can see.`);
    lines.push('  ' + [...byWhat].map(([what, keys]) => `${what}: ${keys.join(', ')}`).join('; '));
    lines.push('');
  }
  if (notes.length) {
    lines.push('Notes:');
    for (const n of notes) lines.push('  ' + n);
    lines.push('');
  }
  if (differences.length || unmapped.length) {
    lines.push(`Result: ${plural(differences.length, 'difference')}, ${unmapped.length} unmapped.`);
    if (differences.some((d) => d.kind === 'key')) {
      lines.push('After editing BASE or UPPER in src/layout.js, also review the tables there that repeat facts about');
      lines.push('single keys: LAYER_HOLD, NUM_LOCK_KEY, KEYPAD, HRM, PLAIN_MODS, NAV_MODS and COMBOS.');
      lines.push('`node tools/oryx.mjs print` writes the tables out from the Oryx file.');
    }
  } else {
    lines.push(`Result: no differences. src/layout.js agrees with the Oryx file on ${plural(result.layersCompared, 'layer')} of ${KEY_COUNT} keys.`);
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- print

const ROW_STARTS = (() => {
  const starts = [];
  let at = 0;
  for (let half = 0; half < 2; half++) for (const n of HALF_ROWS) { starts.push(at); at += n; }
  return [...starts, at];
})();

/** The file's layers as BASE and UPPER tables in the notation of src/layout.js, ready to paste. */
export function printTables(json, project = defaultProject()) {
  const file = readExport(json);
  const naming = nameLayers(file, project);
  const { names } = naming;
  const layers = translateAll(file, names);
  const lines = [
    `// ${describeFile({ title: file.title, hashId: file.hashId, revisionId: file.revisionId, createdAt: file.createdAt })}.`,
    '// Written by `node tools/oryx.mjs print`. Paste BASE and UPPER over the ones in src/layout.js;',
    '// hrm() and seq() are the helpers defined there.',
    ...pairingLines(pairLayers(file, project, naming), naming.by).map((l) => '// ' + l),
    ...(oddPositions(file) ? ['// ' + oddPositions(file)] : []),
    '',
  ];
  const comment = (em) => {
    if (em.type === 'ignored') return `Oryx: ${em.code} (${em.what}; nothing a web page can see)`;
    if (em.type === 'unmapped') return `Oryx: ${compactRaw(em.raw)} (unmapped: ${em.why})`;
    if (em.type === 'none') return 'Oryx: KC_NO (switched off)';
    return 'Oryx: nothing on this key';
  };

  // BASE: all 72 keys, in the board's rows
  const base = layers[0];
  lines.push('const BASE = [');
  ROW_STARTS.slice(0, -1).forEach((start, r) => {
    if (r === 0) lines.push('  // left half');
    if (r === HALF_ROWS.length) lines.push('  // right half');
    const cells = [];
    for (let k = start; k < ROW_STARTS[r + 1]; k++) {
      const em = base.keys[k];
      cells.push(isReal(em) ? literal(specOf(em), { hrm: true }) : `null /* ${k}: ${comment(em).replace(/\*\//g, '* /')} */`);
    }
    lines.push('  ' + cells.join(', ') + ',');
  });
  lines.push('];', '');

  // UPPER: only the keys a layer sets, in runs
  // in the order src/layout.js lists its layers, whatever the order of the file
  const rank = (layer) => { const at = project.LAYERS.indexOf(layer.name); return at < 0 ? Infinity : at; };
  const upper = layers.slice(1).sort((a, b) => rank(a) - rank(b) || a.index - b.index);
  lines.push('const UPPER = {');
  for (const layer of upper) {
    lines.push(`  ${/^[A-Za-z_$][\w$]*$/.test(layer.name) ? layer.name : quote(layer.name)}: {`);
    const asides = [];
    for (let r = 0; r < ROW_STARTS.length - 1; r++) {
      const pairs = [];
      const flush = () => { if (pairs.length) lines.push('    ' + pairs.join(', ') + ','); pairs.length = 0; };
      let k = ROW_STARTS[r];
      while (k < ROW_STARTS[r + 1]) {
        const em = layer.keys[k];
        if (!isReal(em)) {
          if (em.type !== 'transparent') asides.push(`    // ${k}: ${comment(em)}`);
          k++;
          continue;
        }
        let end = k;
        while (end + 1 < ROW_STARTS[r + 1] && isReal(layer.keys[end + 1])) end++;
        const run = [];
        for (let j = k; j <= end; j++) run.push(literal(specOf(layer.keys[j])));
        if (run.length >= 4) { flush(); lines.push(`    ...seq(${k}, [${run.join(', ')}]),`); }
        else run.forEach((text, j) => pairs.push(`${k + j}: ${text}`));
        k = end + 1;
      }
      flush();
    }
    lines.push(...asides, '  },');
  }
  lines.push('};', '');

  // tables that repeat facts about single keys
  const keypadTable = {};
  const holds = {};
  let numLock = null;
  for (const layer of layers) {
    const kp = layer.keys.map((em, k) => (isReal(em) && isKeypad(em) ? k : null)).filter((k) => k != null);
    if (kp.length) keypadTable[layer.name] = kp;
  }
  base.keys.forEach((em, k) => {
    const hold = em.type === 'taphold' ? em.hold : em;
    if (hold?.type === 'layer') (holds[hold.layer] ??= []).push(k);
    if (tapSide(em)?.type === 'special' && tapSide(em).id === TOGGLE_ID.NUM && numLock == null) numLock = k;
  });
  const objectText = (o, value) => '{ ' + Object.entries(o).map(([name, v]) => `${name}: ${value(v)}`).join(', ') + ' }';
  lines.push(
    '// The layers in the keyboard\'s own order (the order of the Oryx file). From this file it would be:',
    `//   export const BOARD_LAYERS = [${layers.map((l) => quote(l.name)).join(', ')}];`,
    '// Tables further down src/layout.js that repeat facts about single keys. From this file they would be:',
    `//   export const KEYPAD = ${objectText(keypadTable, (v) => `[${v.join(', ')}]`)};`,
    `//   export const LAYER_HOLD = ${objectText(holds, (v) => (v.length === 1 ? String(v[0]) : `${v[0]} /* also ${v.slice(1).join(', ')} */`))};`,
    `//   export const NUM_LOCK_KEY = ${numLock ?? 'null'};`,
    '// HRM, PLAIN_MODS and NAV_MODS are not worked out here: review them by hand.',
  );
  const combos = combosOf(file).map((c) => translateCombo(c, names));
  if (combos.length) {
    lines.push('// Combos in the Oryx file:');
    for (const c of combos) {
      lines.push(c.em.type === 'unmapped'
        ? `//   unmapped: ${compactRaw(c.raw)} (${c.em.why})`
        : `//   { keys: [${c.keys.join(', ')}], sends: ${literal(specOf(c.em))} }  // Oryx's name: ${JSON.stringify(c.name)}`);
    }
  } else {
    lines.push('// The Oryx file has no combos.');
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- fetch

const ID = /^[A-Za-z0-9_-]{1,64}$/;

const requestBody = (hashId, revision) => JSON.stringify({ query: QUERY, variables: { h: hashId, g: GEOMETRY, r: revision } });
const shellQuote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

/** The curl command that makes the same request as fetchLayout and saves the answer in `out`. */
export function curlCommand({ hashId, revision = 'latest', out }) {
  if (!ID.test(hashId) || !ID.test(revision)) throw new Error('The layout id and the revision may hold only letters, digits, - and _.');
  return `curl -sS ${ENDPOINT} -H 'Content-Type: application/json' --data ${shellQuote(requestBody(hashId, revision))} -o ${shellQuote(out)}`;
}

/** Asks Oryx's public API for a layout. Returns the parsed answer; throws if the request fails. */
export async function fetchLayout({ hashId, revision = 'latest', fetchImpl = globalThis.fetch }) {
  if (!ID.test(hashId) || !ID.test(revision)) throw new Error('The layout id and the revision may hold only letters, digits, - and _.');
  const response = await fetchImpl(ENDPOINT, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: requestBody(hashId, revision),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

// ---------------------------------------------------------------- command line

export const HELP = `Compare the trainer's layout tables (src/layout.js) with a layout stored in ZSA's Oryx configurator.

Usage
  node tools/oryx.mjs fetch <hashId> [--revision latest] [--out layout/oryx.json]
      Ask Oryx's public API (${ENDPOINT}) for the layout and save the answer.
      <hashId> is the short id in the layout's address: configure.zsa.io/moonlander/layouts/<hashId>/latest/0
      ("default" is ZSA's own default layout). If the request fails, for example behind a proxy,
      the exact curl command that does the same is printed and the exit code is 2.
      The saved file holds the layout's title, its Oryx ids and its keys; nothing about the account.
      A private layout: the public API refuses it (it answers "PrivateLayout" and no layout).
      Make the layout public in Oryx, or save the answer your signed-in browser gets from
      /graphql (developer tools, Network tab) as the file.

  node tools/oryx.mjs check [--file layout/oryx.json]
      Compare the file with src/layout.js. Prints how the layers pair up, then one line per
      difference: layer, key number, the key's BASE legend, what Oryx has, what the trainer has.
      Exit code 0 if the two agree, 1 if anything differs or cannot be translated, 2 if the file
      cannot be read.

  node tools/oryx.mjs print [--file layout/oryx.json]
      Print the file's layers as BASE and UPPER tables in the notation of src/layout.js, ready to paste.

How keys are compared
  - Layers pair by title: a layer in Oryx titled with the name of a trainer layer (capitals aside)
    is that layer, wherever Oryx keeps it. Its place is then compared with BOARD_LAYERS, the order
    the keyboard numbers its layers in, which the USB link relies on.
  - A layer with any other title, or a title two layers share, takes the next trainer layer no
    title claimed, in BOARD_LAYERS order, and its title is a warning. With no usable title at
    all, that is pairing by position.
  - A key that is transparent in Oryx equals a key src/layout.js does not list on that layer.
    So does a key one side leaves transparent and the other writes out as the same key as BASE.
  - Left and right Ctrl, Shift, Alt and Win are the same modifier.
  - TG of the layer called NUM equals '!numlock'.
  - A key on the numeric keypad equals the same character only if src/layout.js lists it in KEYPAD.
  - Lighting, speaker and other keys that send nothing a web page can see are listed once and not compared.
  - Combos are compared with COMBOS only when the Oryx file has any.

Verified against real answers from Oryx (2026-12-20 and 2026-12-21)
  - The key order (72 keys: left half rows of 7, 7, 7, 6, 5 then 4 thumb keys, then the right half
    the same way from the inner column outwards), against ZSA's default Moonlander layout and the
    firmware source Oryx generated for the same revision.
  - The key shapes and codes present in ZSA's default Moonlander and Voyager layouts, including an
    empty key (Oryx compiles it to KC_TRANSPARENT) and chord modifiers (an object of eight
    true/false values: leftCtrl, leftShift, leftAlt, leftGui and the four right-hand ones).
  - This project's own layout (layout/oryx.json): layers stored in an order of their own and named
    by number in that order, combos (keyIndices are key numbers, trigger is a whole key), TG, the
    mouse wheel and the other codes it uses.

Not verified
  - A combo whose trigger is written as a bare code or a bare action.
  - Code names absent from those layouts (TO, TT, OSL, most of the keypad, F13-F24, ...): taken
    from QMK's keycode list. A code this tool does not know is reported as unmapped, never guessed.
  - Macros, double-tap and tap-then-hold actions, one-shot modifiers.
  - Per-key tapping terms and the layout's settings (tapping term, chordal hold) are not read.
  - What Oryx answers for a private layout.`;

class UsageError extends Error {}

function parseArgs(argv, allowed) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) { positional.push(arg); continue; }
    const eq = arg.indexOf('=');
    const name = eq > 0 ? arg.slice(2, eq) : arg.slice(2);
    if (!allowed.includes(name)) throw new UsageError(`Unknown option --${name}.`);
    const value = eq > 0 ? arg.slice(eq + 1) : argv[++i];
    if (value === undefined || value === '') throw new UsageError(`--${name} needs a value.`);
    options[name] = value;
  }
  return { positional, options };
}

/**
 * The command line. Returns the exit code. `io` replaces the outside world in tests:
 * { log, err, readFile, writeFile, fetch, cwd }.
 */
export async function main(argv, io = {}) {
  const log = io.log ?? ((text) => process.stdout.write(text + '\n'));
  const err = io.err ?? ((text) => process.stderr.write(text + '\n'));
  const cwd = io.cwd ?? process.cwd();
  const readFile = io.readFile ?? ((file) => fsReadFile(file, 'utf8'));
  const writeFile = io.writeFile ?? (async (file, text) => {
    await fsMkdir(path.dirname(file), { recursive: true });
    await fsWriteFile(file, text);
  });
  const shown = (file) => {
    const rel = path.relative(cwd, file);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : file;
  };
  const command = argv[0];
  if (!command || command === 'help' || argv.includes('--help') || argv.includes('-h')) {
    log(HELP);
    return command ? 0 : 2;
  }
  try {
    if (command === 'fetch') {
      const { positional, options } = parseArgs(argv.slice(1), ['revision', 'out']);
      if (positional.length !== 1) throw new UsageError('fetch needs one layout id: node tools/oryx.mjs fetch <hashId>');
      const hashId = positional[0];
      const revision = options.revision ?? 'latest';
      if (!ID.test(hashId) || !ID.test(revision)) throw new UsageError('The layout id and the revision may hold only letters, digits, - and _.');
      const file = options.out ? path.resolve(cwd, options.out) : DEFAULT_FILE;
      const checkCommand = 'node tools/oryx.mjs check' + (options.out ? ' --file ' + shown(file) : '');
      let json;
      try {
        json = await fetchLayout({ hashId, revision, fetchImpl: io.fetch ?? globalThis.fetch });
      } catch (e) {
        const cause = e?.cause?.code ?? e?.cause?.message;
        err(`The request to ${ENDPOINT} failed: ${e?.message ?? e}${cause ? ` (${cause})` : ''}.`);
        err('Nothing was saved. This curl command makes the same request (curl uses a proxy set in the environment; Node\'s fetch may not):');
        err('');
        err('  ' + curlCommand({ hashId, revision, out: shown(file) }));
        err('');
        err('Then run: ' + checkCommand);
        return 2;
      }
      let info;
      try {
        info = readExport(json);
      } catch (e) {
        if (!(e instanceof OryxFileError)) throw e;
        err(e.message);
        err('Nothing was saved.' + (/no layout/.test(e.message) ? ' For a private layout, see --help.' : ''));
        return 2;
      }
      await writeFile(file, JSON.stringify(json, null, 1) + '\n');
      log(`Saved ${shown(file)}: ${describeFile(info)}, ${plural(info.layers.length, 'layer')}.`);
      log('Next: ' + checkCommand);
      return 0;
    }
    if (command === 'check' || command === 'print') {
      const { positional, options } = parseArgs(argv.slice(1), ['file']);
      if (positional.length) throw new UsageError(`${command} takes no argument besides --file.`);
      const file = options.file ? path.resolve(cwd, options.file) : DEFAULT_FILE;
      let text;
      try {
        text = await readFile(file);
      } catch (e) {
        err(`Cannot read ${shown(file)}: ${e?.code ?? e?.message ?? e}.`);
        err('Save a layout there first: node tools/oryx.mjs fetch <hashId>');
        return 2;
      }
      let json;
      try {
        json = JSON.parse(text);
      } catch (e) {
        err(`${shown(file)} is not JSON: ${e.message}`);
        return 2;
      }
      try {
        if (command === 'print') {
          log(printTables(json));
          return 0;
        }
        const result = check(json);
        log(`File: ${shown(file)}`);
        log(formatCheck(result));
        return result.differences.length || result.unmapped.length ? 1 : 0;
      } catch (e) {
        if (!(e instanceof OryxFileError)) throw e;
        err(`${shown(file)}: ${e.message}`);
        return 2;
      }
    }
    throw new UsageError(`Unknown command "${command}".`);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    err(e.message);
    err('Run node tools/oryx.mjs --help for the commands.');
    return 2;
  }
}

const invoked = (() => {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (invoked) process.exitCode = await main(process.argv.slice(2));
