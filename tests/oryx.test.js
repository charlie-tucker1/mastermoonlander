// tools/oryx.mjs: reading a layout as ZSA's Oryx stores it and comparing it with src/layout.js.
//
// Three kinds of test:
//   1. translation of hand-written key objects, one group per shape;
//   2. real answers from Oryx's API (tests/fixtures): ZSA's default Moonlander and Voyager layouts;
//   3. a round trip: an Oryx file is built FROM src/layout.js by an inverse translator written here
//      (it shares no table with the tool), `check` must find no difference, and a changed key and a
//      changed layer hold must be reported, and nothing else;
//   4. this project's own layout as Oryx returned it (layout/oryx.json): src/layout.js must agree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { LAYERS, BOARD_LAYERS, BINDINGS, COMBOS, KEYPAD, LAYER_HOLD, NUM_LOCK_KEY, UNSHIFT, keyName } from '../src/layout.js';
import {
  translateKey, translateAction, readModifiers, specOf, readExport, check, formatCheck, printTables,
  curlCommand, fetchLayout, main, HELP, QUERY, ENDPOINT, GEOMETRY, KEY_COUNT,
} from '../tools/oryx.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => JSON.parse(readFileSync(path.join(here, 'fixtures', name), 'utf8'));
const moonlander = fixture('oryx-default-moonlander.json');
const voyager = fixture('oryx-default-voyager.json');

// An action and a key the way Oryx writes them (the null fields are the ones seen in real answers).
const action = (code, extra = {}) => ({ code, color: null, layer: null, macro: null, modifiers: null, description: null, ...extra });
const tapKey = (code, extra) => ({ tap: action(code, extra), about: null, glowColor: null, customLabel: null, aboutPosition: null });
const NAMES = ['BASE', 'NAV', 'SYM', 'NUM', 'SYS', 'MOUSE'];
const t = (code, extra) => translateKey(tapKey(code, extra), 0, NAMES);

const charKey = (c) => ({ type: 'key', sig: c, key: c, mods: [], char: true });
const namedKey = (name) => ({ type: 'key', sig: name, key: name, mods: [], char: false });
const chord = (sigText, key, mods) => ({ type: 'key', sig: sigText, key, mods, char: false });

// ================================================================ 1. translation, shape by shape

test('letters and digits', () => {
  for (const c of 'abcdefghijklmnopqrstuvwxyz') assert.deepEqual(t('KC_' + c.toUpperCase()), charKey(c));
  for (const d of '0123456789') assert.deepEqual(t('KC_' + d), charKey(d));
});

test('punctuation, in QMK\'s long and short spellings', () => {
  const want = {
    '-': ['KC_MINUS', 'KC_MINS'], '=': ['KC_EQUAL', 'KC_EQL'], '[': ['KC_LEFT_BRACKET', 'KC_LBRC'], ']': ['KC_RIGHT_BRACKET', 'KC_RBRC'],
    '\\': ['KC_BACKSLASH', 'KC_BSLS'], ';': ['KC_SEMICOLON', 'KC_SCLN'], "'": ['KC_QUOTE', 'KC_QUOT'], '`': ['KC_GRAVE', 'KC_GRV'],
    ',': ['KC_COMMA', 'KC_COMM'], '.': ['KC_DOT'], '/': ['KC_SLASH', 'KC_SLSH'],
  };
  for (const [c, codes] of Object.entries(want)) for (const code of codes) assert.deepEqual(t(code), charKey(c), code);
});

test('the shifted-symbol names give the character, with Shift implied', () => {
  const want = {
    '!': ['KC_EXLM', 'KC_EXCLAIM'], '@': ['KC_AT'], '#': ['KC_HASH'], '$': ['KC_DLR', 'KC_DOLLAR'], '%': ['KC_PERC', 'KC_PERCENT'],
    '^': ['KC_CIRC', 'KC_CIRCUMFLEX'], '&': ['KC_AMPR', 'KC_AMPERSAND'], '*': ['KC_ASTR', 'KC_ASTERISK'],
    '(': ['KC_LPRN', 'KC_LEFT_PAREN'], ')': ['KC_RPRN', 'KC_RIGHT_PAREN'], '_': ['KC_UNDS', 'KC_UNDERSCORE'], '+': ['KC_PLUS'],
    '{': ['KC_LCBR', 'KC_LEFT_CURLY_BRACE'], '}': ['KC_RCBR', 'KC_RIGHT_CURLY_BRACE'], '|': ['KC_PIPE'], ':': ['KC_COLN', 'KC_COLON'],
    '"': ['KC_DQUO', 'KC_DOUBLE_QUOTE', 'KC_DQT'], '<': ['KC_LABK', 'KC_LEFT_ANGLE_BRACKET', 'KC_LT'],
    '>': ['KC_RABK', 'KC_RIGHT_ANGLE_BRACKET', 'KC_GT'], '?': ['KC_QUES', 'KC_QUESTION'], '~': ['KC_TILD', 'KC_TILDE'],
  };
  for (const [c, codes] of Object.entries(want)) for (const code of codes) assert.deepEqual(t(code), charKey(c), code);
  assert.equal(Object.keys(want).length, 21);
});

test('F1 to F24', () => {
  for (let n = 1; n <= 24; n++) assert.deepEqual(t('KC_F' + n), namedKey('F' + n));
});

test('navigation and editing keys, named as KeyboardEvent.key names them', () => {
  const want = {
    Enter: ['KC_ENTER', 'KC_ENT'], Escape: ['KC_ESCAPE', 'KC_ESC'], Backspace: ['KC_BACKSPACE', 'KC_BSPC'], Tab: ['KC_TAB'],
    Space: ['KC_SPACE', 'KC_SPC'], Delete: ['KC_DELETE', 'KC_DEL'], Insert: ['KC_INSERT', 'KC_INS'], Home: ['KC_HOME'], End: ['KC_END'],
    PageUp: ['KC_PAGE_UP', 'KC_PGUP'], PageDown: ['KC_PAGE_DOWN', 'KC_PGDN'],
    ArrowLeft: ['KC_LEFT'], ArrowRight: ['KC_RIGHT', 'KC_RGHT'], ArrowUp: ['KC_UP'], ArrowDown: ['KC_DOWN'],
    CapsLock: ['KC_CAPS_LOCK', 'KC_CAPS'], ScrollLock: ['KC_SCROLL_LOCK', 'KC_SCRL'], NumLock: ['KC_NUM_LOCK', 'KC_NUM'], Pause: ['KC_PAUSE', 'KC_PAUS', 'KC_BRK'],
    PrintScreen: ['KC_PRINT_SCREEN', 'KC_PSCR'], ContextMenu: ['KC_APPLICATION', 'KC_APP'],
  };
  for (const [name, codes] of Object.entries(want)) for (const code of codes) assert.deepEqual(t(code), namedKey(name), code);
});

test('the numeric keypad sends the same character and carries keypad: true', () => {
  for (const d of '0123456789') {
    assert.deepEqual(t('KC_KP_' + d), { ...charKey(d), keypad: true });
    assert.deepEqual(t('KC_P' + d), { ...charKey(d), keypad: true });
  }
  const want = {
    '/': ['KC_KP_SLASH', 'KC_PSLS'], '*': ['KC_KP_ASTERISK', 'KC_PAST'], '-': ['KC_KP_MINUS', 'KC_PMNS'], '+': ['KC_KP_PLUS', 'KC_PPLS'],
    '.': ['KC_KP_DOT', 'KC_PDOT'], '=': ['KC_KP_EQUAL', 'KC_PEQL'], ',': ['KC_KP_COMMA', 'KC_PCMM'],
  };
  for (const [c, codes] of Object.entries(want)) for (const code of codes) assert.deepEqual(t(code), { ...charKey(c), keypad: true }, code);
  assert.deepEqual(t('KC_KP_ENTER'), { ...namedKey('Enter'), keypad: true });
  assert.equal(t('KC_8').keypad, undefined, 'a main-block digit has no keypad flag');
  assert.equal(t('KC_P').key, 'p', 'KC_P is the letter, KC_P0..KC_P9 are the keypad');
});

test('media and volume keys, as Chrome names them', () => {
  const want = {
    AudioVolumeUp: ['KC_AUDIO_VOL_UP', 'KC_VOLU'], AudioVolumeDown: ['KC_AUDIO_VOL_DOWN', 'KC_VOLD'], AudioVolumeMute: ['KC_AUDIO_MUTE', 'KC_MUTE'],
    MediaPlayPause: ['KC_MEDIA_PLAY_PAUSE', 'KC_MPLY'], MediaTrackNext: ['KC_MEDIA_NEXT_TRACK', 'KC_MNXT'], MediaTrackPrevious: ['KC_MEDIA_PREV_TRACK', 'KC_MPRV'],
    MediaStop: ['KC_MEDIA_STOP', 'KC_MSTP'], BrowserBack: ['KC_WWW_BACK', 'KC_WBAK'],
  };
  for (const [name, codes] of Object.entries(want)) for (const code of codes) assert.deepEqual(t(code), namedKey(name), code);
});

test('modifiers: left and right are the same modifier', () => {
  const want = {
    Control: ['KC_LEFT_CTRL', 'KC_RIGHT_CTRL', 'KC_LCTL', 'KC_RCTL'], Shift: ['KC_LEFT_SHIFT', 'KC_RIGHT_SHIFT', 'KC_LSFT', 'KC_RSFT'],
    Alt: ['KC_LEFT_ALT', 'KC_RIGHT_ALT', 'KC_LALT', 'KC_RALT', 'KC_LOPT', 'KC_ALGR'], Meta: ['KC_LEFT_GUI', 'KC_RIGHT_GUI', 'KC_LGUI', 'KC_RGUI', 'KC_LCMD', 'KC_RWIN'],
  };
  for (const [name, codes] of Object.entries(want)) for (const code of codes) assert.deepEqual(t(code), { type: 'mod', mod: name }, code);
});

test('mouse keys: movement, buttons and wheel, in every QMK spelling', () => {
  for (const [dir, codes] of Object.entries({
    up: ['KC_MS_UP', 'KC_MS_U', 'QK_MOUSE_CURSOR_UP', 'MS_UP'], down: ['KC_MS_DOWN', 'KC_MS_D', 'QK_MOUSE_CURSOR_DOWN', 'MS_DOWN'],
    left: ['KC_MS_LEFT', 'KC_MS_L', 'QK_MOUSE_CURSOR_LEFT', 'MS_LEFT'], right: ['KC_MS_RIGHT', 'KC_MS_R', 'QK_MOUSE_CURSOR_RIGHT', 'MS_RGHT'],
  })) for (const code of codes) assert.deepEqual(t(code), { type: 'mouse', kind: 'move', dir }, code);
  for (const [dir, codes] of Object.entries({
    up: ['KC_MS_WH_UP', 'KC_WH_U', 'QK_MOUSE_WHEEL_UP', 'MS_WHLU'], down: ['KC_MS_WH_DOWN', 'KC_WH_D', 'QK_MOUSE_WHEEL_DOWN', 'MS_WHLD'],
    left: ['KC_MS_WH_LEFT', 'KC_WH_L', 'QK_MOUSE_WHEEL_LEFT', 'MS_WHLL'], right: ['KC_MS_WH_RIGHT', 'KC_WH_R', 'QK_MOUSE_WHEEL_RIGHT', 'MS_WHLR'],
  })) for (const code of codes) assert.deepEqual(t(code), { type: 'mouse', kind: 'wheel', dir }, code);
  for (const [dir, codes] of Object.entries({
    left: ['KC_MS_BTN1', 'KC_BTN1', 'QK_MOUSE_BUTTON_1', 'MS_BTN1'], right: ['KC_MS_BTN2', 'KC_BTN2', 'MS_BTN2'], middle: ['KC_MS_BTN3', 'KC_BTN3', 'MS_BTN3'],
  })) for (const code of codes) assert.deepEqual(t(code), { type: 'mouse', kind: 'btn', dir }, code);
  assert.equal(t('KC_MS_BTN7').type, 'unmapped');
  assert.equal(t('KC_MS_BTN1', { modifiers: { leftCtrl: true } }).type, 'unmapped', 'the trainer cannot write Ctrl+click as one key');
});

test('layer keys: MO and LT hold a layer, TG toggles, TO / TT / OSL keep their own names', () => {
  assert.deepEqual(translateKey({ hold: action('MO', { layer: 1 }) }, 0, NAMES), { type: 'layer', layer: 'NAV' });
  assert.deepEqual(translateKey({ tap: action('MO', { layer: 4 }) }, 0, NAMES), { type: 'layer', layer: 'SYS' });
  // LT: Oryx stores it as a tap with a MO hold (it compiles ZSA's default key 27 to LT(1, KC_GRAVE))
  assert.deepEqual(translateKey({ tap: action('KC_SPACE'), hold: action('MO', { layer: 1 }) }, 0, NAMES),
    { type: 'taphold', tap: namedKey('Space'), hold: { type: 'layer', layer: 'NAV' } });
  assert.deepEqual(t('TG', { layer: 3 }), { type: 'special', id: 'numlock' }, 'TG of the layer the project calls NUM is its !numlock');
  assert.deepEqual(t('TG', { layer: 2 }), { type: 'special', id: 'toggle-SYM' });
  assert.deepEqual(t('TO', { layer: 0 }), { type: 'special', id: 'to-BASE' });
  assert.deepEqual(t('TT', { layer: 5 }), { type: 'special', id: 'tt-MOUSE' });
  assert.deepEqual(t('OSL', { layer: 2 }), { type: 'special', id: 'osl-SYM' });
  assert.deepEqual(t('MO', { layer: 7 }), { type: 'layer', layer: 'L7' }, 'a layer with no name in the list keeps its number');
  assert.equal(t('MO').type, 'unmapped', 'MO without a layer number');
  assert.equal(t('TG', { layer: '1' }).type, 'unmapped', 'a layer number that is not a number');
  // the names come from the list that is passed in
  assert.deepEqual(translateKey({ hold: action('MO', { layer: 1 }) }, 0, ['Base', 'Symbols']), { type: 'layer', layer: 'Symbols' });
});

test('Caps Word and the bootloader key', () => {
  for (const code of ['CW_TOGG', 'QK_CAPS_WORD_TOGGLE']) assert.deepEqual(t(code), { type: 'special', id: 'capsword' });
  for (const code of ['QK_BOOT', 'QK_BOOTLOADER', 'RESET']) assert.deepEqual(t(code), { type: 'special', id: 'reset' });
});

test('keys that send nothing a web page can see are ignored, with what they are', () => {
  for (const code of ['RGB', 'RGB_TOG', 'RGB_MODE_FORWARD', 'RGB_SLD', 'RGB_VAD', 'RGB_VAI', 'RGB_HUD', 'RGB_HUI', 'TOGGLE_LAYER_COLOR', 'RM_TOGG', 'UG_NEXT', 'HSV_0_245_245']) {
    assert.deepEqual(t(code), { type: 'ignored', what: 'RGB lighting', code });
  }
  for (const code of ['AU_TOGG', 'AU_ON', 'MU_TOGG', 'MU_NEXT', 'CK_TOGG']) assert.deepEqual(t(code), { type: 'ignored', what: 'keyboard speaker', code });
  for (const code of ['BL_TOGG', 'BL_UP', 'BL_STEP']) assert.deepEqual(t(code), { type: 'ignored', what: 'backlight', code });
  assert.equal(t('KC_MS_ACCEL1').what, 'mouse key speed');
  assert.equal(t('KC_AUDIO_MUTE').type, 'key', 'the computer\'s mute key is a key, not the keyboard\'s speaker');
});

test('transparent, empty and switched-off keys', () => {
  for (const code of ['KC_TRANSPARENT', 'KC_TRNS']) assert.deepEqual(t(code), { type: 'transparent' });
  assert.deepEqual(t('KC_NO'), { type: 'none' });
  // a key with nothing on it, exactly as in ZSA's default layout (layer 1, key 13): Oryx compiles it to KC_TRANSPARENT
  const empty = { tap: null, hold: null, icon: null, emoji: null, tapHold: null, doubleTap: null, glowColor: null, customLabel: null, tappingTerm: null, lockGlowColor: null };
  assert.deepEqual(translateKey(empty, 1, NAMES), { type: 'transparent' });
  assert.deepEqual(translateKey({}, 1, NAMES), { type: 'transparent' });
});

test('chords: the real "modifiers" shape, an object of eight booleans', () => {
  const none = { leftAlt: false, leftGui: false, leftCtrl: false, rightAlt: false, rightGui: false, leftShift: false, rightCtrl: false, rightShift: false };
  assert.deepEqual(t('KC_TAB', { modifiers: { ...none, leftCtrl: true, leftShift: true } }), chord('C-S-Tab', 'Tab', ['Control', 'Shift']));
  assert.deepEqual(t('KC_TAB', { modifiers: { ...none, leftCtrl: true } }), chord('C-Tab', 'Tab', ['Control']));
  assert.deepEqual(t('KC_LEFT', { modifiers: { ...none, rightGui: true, rightShift: true } }), chord('S-M-ArrowLeft', 'ArrowLeft', ['Shift', 'Meta']));
  assert.deepEqual(t('KC_DELETE', { modifiers: { ...none, leftCtrl: true, rightAlt: true } }), chord('C-A-Delete', 'Delete', ['Control', 'Alt']));
  assert.deepEqual(t('KC_Z', { modifiers: { ...none, rightCtrl: true } }), chord('C-z', 'z', ['Control']));
  assert.deepEqual(t('KC_L', { modifiers: { ...none, leftGui: true } }), chord('M-l', 'l', ['Meta']));
  assert.deepEqual(t('KC_F4', { modifiers: { ...none, leftAlt: true } }), chord('A-F4', 'F4', ['Alt']));
  assert.deepEqual(t('KC_A', { modifiers: none }), charKey('a'), 'all false is no modifier');
});

test('chords: Shift is written the way the trainer reads key events', () => {
  const shift = { leftShift: true };
  assert.deepEqual(t('KC_1', { modifiers: shift }), charKey('!'), 'Shift+1 is the character !');
  assert.deepEqual(t('KC_MINUS', { modifiers: shift }), charKey('_'));
  assert.deepEqual(t('KC_A', { modifiers: shift }), charKey('A'), 'Shift+a is the character A');
  assert.deepEqual(t('KC_LCBR', { modifiers: shift }), charKey('{'), 'KC_LCBR already includes Shift');
  assert.deepEqual(t('KC_T', { modifiers: { leftCtrl: true, leftShift: true } }), chord('C-S-t', 't', ['Control', 'Shift']));
  assert.deepEqual(t('KC_1', { modifiers: { leftCtrl: true, leftShift: true } }), chord('C-!', '!', ['Control']), 'as a browser reports Ctrl+Shift+1');
  assert.deepEqual(t('KC_GRAVE', { modifiers: { leftCtrl: true, leftShift: true } }), chord('C-~', '~', ['Control']));
  assert.deepEqual(t('KC_END', { modifiers: shift }), chord('S-End', 'End', ['Shift']), 'a named key keeps Shift');
  assert.deepEqual(t('KC_SPACE', { modifiers: shift }), chord('S-Space', 'Space', ['Shift']));
});

test('chords: other plausible "modifiers" shapes are accepted, anything else is unmapped with the raw value', () => {
  // a list of names
  assert.deepEqual(t('KC_TAB', { modifiers: ['leftCtrl', 'leftShift'] }), chord('C-S-Tab', 'Tab', ['Control', 'Shift']));
  assert.deepEqual(t('KC_TAB', { modifiers: ['MOD_LALT'] }), chord('A-Tab', 'Tab', ['Alt']));
  assert.deepEqual(t('KC_TAB', { modifiers: [] }), namedKey('Tab'));
  // one string
  assert.deepEqual(t('KC_TAB', { modifiers: 'MOD_LCTL|MOD_LSFT' }), chord('C-S-Tab', 'Tab', ['Control', 'Shift']));
  assert.deepEqual(t('KC_C', { modifiers: 'ctrl' }), chord('C-c', 'c', ['Control']));
  assert.deepEqual(t('KC_1', { modifiers: 'LGUI' }), chord('M-1', '1', ['Meta']));
  assert.deepEqual(t('KC_UP', { modifiers: 'gui + alt' }), chord('A-M-ArrowUp', 'ArrowUp', ['Alt', 'Meta']));
  assert.deepEqual(t('KC_TAB', { modifiers: '' }), namedKey('Tab'));
  // shapes this tool does not know: never guessed
  for (const bad of [5, true, 'banana', ['leftCtrl', 7], { leftCtrl: 'yes' }, { sticky: true }, [{ leftCtrl: true }]]) {
    const em = t('KC_TAB', { modifiers: bad });
    assert.equal(em.type, 'unmapped', JSON.stringify(bad));
    assert.deepEqual(em.raw.tap.modifiers, bad, 'the raw key is returned, with the value as it was');
    assert.match(em.why, /"modifiers" is /);
    assert.ok(em.why.includes(JSON.stringify(bad)), em.why);
  }
  assert.deepEqual(readModifiers(null), { mods: [] });
  assert.deepEqual(readModifiers({ rightShift: true, leftCtrl: true, leftGui: null }), { mods: ['Control', 'Shift'] });
  assert.ok(readModifiers(3).error);
});

test('tap-hold keys: a modifier or a layer on hold; a hold on its own is a plain modifier', () => {
  assert.deepEqual(translateKey({ tap: action('KC_A'), hold: action('KC_LEFT_GUI') }, 0, NAMES),
    { type: 'taphold', tap: charKey('a'), hold: { type: 'mod', mod: 'Meta' } });
  assert.deepEqual(translateKey({ tap: action('KC_ESCAPE'), hold: action('KC_RIGHT_CTRL') }, 0, NAMES),
    { type: 'taphold', tap: namedKey('Escape'), hold: { type: 'mod', mod: 'Control' } });
  // Oryx stores a plain Shift key as a hold with no tap (ZSA's default key 21) and compiles it to KC_LEFT_SHIFT
  assert.deepEqual(translateKey({ hold: action('KC_LEFT_SHIFT') }, 0, NAMES), { type: 'mod', mod: 'Shift' });
  // a hold that sends a key (ZSA's default Voyager key 0: tap =, hold Esc)
  assert.deepEqual(translateKey({ tap: action('KC_EQUAL'), hold: action('KC_ESCAPE') }, 0, NAMES),
    { type: 'taphold', tap: charKey('='), hold: namedKey('Escape') });
  assert.equal(translateKey({ hold: action('KC_ESCAPE') }, 0, NAMES).type, 'unmapped', 'a hold-only key that is not a modifier or a layer was never seen');
  assert.equal(translateKey({ tap: action('KC_A'), hold: action('RGB_TOG') }, 0, NAMES).type, 'unmapped');
});

test('several modifiers on one key: Hyper, Meh and the named combinations', () => {
  assert.deepEqual(translateKey({ hold: action('ALL_T') }, 0, NAMES), { type: 'mod', mod: 'Hyper', mods: ['Control', 'Alt', 'Shift', 'Meta'] });
  assert.deepEqual(translateKey({ hold: action('MEH_T') }, 0, NAMES), { type: 'mod', mod: 'Meh', mods: ['Control', 'Alt', 'Shift'] });
  assert.deepEqual(t('KC_HYPR').mod, 'Hyper');
  assert.deepEqual(translateKey({ tap: action('KC_F'), hold: action('C_S_T') }, 0, NAMES).hold, { type: 'mod', mod: 'Control+Shift', mods: ['Control', 'Shift'] });
  assert.deepEqual(translateKey({ hold: action('KC_LEFT_CTRL', { modifiers: { leftAlt: true } }) }, 0, NAMES), { type: 'mod', mod: 'Control+Alt', mods: ['Control', 'Alt'] });
});

test('what the tool does not know is unmapped, with the raw key and a reason', () => {
  const key = tapKey('KC_MADE_UP');
  const em = translateKey(key, 2, NAMES);
  assert.equal(em.type, 'unmapped');
  assert.equal(em.raw, key);
  assert.match(em.why, /does not know the code KC_MADE_UP/);
  assert.equal(t('KC_A', { macro: { name: 'x' } }).type, 'unmapped', 'a macro');
  assert.match(t('KC_NONUS_HASH').why, /keyboard layout set in the operating system/);
  assert.equal(t('LT', { layer: 1 }).type, 'unmapped', 'LT as a code of its own was never seen: Oryx writes tap + hold MO');
  assert.equal(t('KC_A', { modifier: 'MOD_LSFT' }).type, 'unmapped', '"modifier" (singular) has an unknown meaning');
  // a one-shot modifier: never seen in a real answer; read only if the modifier can be read
  assert.deepEqual(t('OSM', { modifier: 'MOD_LSFT' }), { type: 'special', id: 'osm-Shift' });
  assert.equal(t('OSM').type, 'unmapped');
  for (const bad of [null, 7, 'KC_A', []]) assert.equal(translateKey(bad, 0, NAMES).type, 'unmapped');
  assert.equal(translateKey({ tap: { layer: 1 } }, 0, NAMES).type, 'unmapped', 'an action with no code');
  assert.equal(translateAction(action('KC_Q'), NAMES).key, 'q');
});

test('a double-tap or tap-then-hold action is returned beside the key, not mixed into it', () => {
  const em = translateKey({ tap: action('KC_A'), hold: null, doubleTap: action('KC_ESCAPE'), tapHold: null }, 0, NAMES);
  assert.deepEqual(em, { ...charKey('a'), also: { doubleTap: namedKey('Escape') } });
});

test('the compact notation of src/layout.js', () => {
  const cases = [
    [charKey('a'), 'a'], [charKey('{'), '{'], [namedKey('ArrowLeft'), '<ArrowLeft>'], [chord('C-S-Tab', 'Tab', ['Shift', 'Control']), 'C-S-<Tab>'],
    [chord('M-1', '1', ['Meta']), 'M-1'], [chord('C--', '-', ['Control']), 'C--'], [{ type: 'mod', mod: 'Control' }, '@Control'],
    [{ type: 'layer', layer: 'NAV' }, '>NAV'], [{ type: 'mouse', kind: 'wheel', dir: 'down' }, '~wheel-down'], [{ type: 'special', id: 'capsword' }, '!capsword'],
    [{ type: 'taphold', tap: charKey('a'), hold: { type: 'mod', mod: 'Meta' } }, { tap: 'a', hold: '@Meta' }],
  ];
  for (const [em, spec] of cases) assert.deepEqual(specOf(em), spec);
  for (const em of [{ type: 'transparent' }, { type: 'none' }, { type: 'ignored', what: 'x', code: 'RGB' }, undefined]) assert.equal(specOf(em), null);
});

// ================================================================ 2. real answers from Oryx

test('fixture: ZSA\'s default Moonlander layout translates with nothing unmapped', () => {
  const file = readExport(moonlander);
  assert.equal(file.title, 'Moonlander Default Layout');
  assert.equal(file.geometry, GEOMETRY);
  assert.equal(file.layers.length, 3);
  const count = {};
  file.layers.forEach((layer, i) => {
    assert.equal(layer.position, i);
    assert.equal(layer.keys.length, KEY_COUNT);
    layer.keys.forEach((key, k) => {
      const em = translateKey(key, i, LAYERS);
      assert.notEqual(em.type, 'unmapped', `layer ${i} key ${k}: ${em.why} ${JSON.stringify(key)}`);
      count[em.type] = (count[em.type] ?? 0) + 1;
    });
  });
  // All 216 keys, by kind. Counted from the fixture's codes: 65 KC_TRANSPARENT and 6 keys with nothing
  // on them; 7 keys with both tap and hold; 6 hold-only modifiers and 1 hold-only MO; TG twice,
  // CW_TOGG and QK_BOOT; 4 mouse moves and 2 buttons; 11 RGB and 3 speaker codes; the rest send a key.
  assert.deepEqual(count, { key: 107, taphold: 7, mod: 6, layer: 1, special: 4, mouse: 6, ignored: 14, transparent: 71 });
});

test('fixture: the key order is the one src/layout.js uses', () => {
  const base = readExport(moonlander).layers[0].keys.map((key) => translateKey(key, 0, LAYERS));
  const row = (a, b) => base.slice(a, b).map((em) => JSON.stringify(specOf(em))).join(' ');
  // Left half: rows of 7, 7, 7, 6, 5, then 4 thumb keys. The same keys, in the same order, are the
  // left-hand arguments of LAYOUT_moonlander in the keymap.c Oryx generated for this revision.
  assert.equal(row(0, 7), '"=" "1" "2" "3" "4" "5" "<ArrowLeft>"');
  assert.equal(row(7, 14), '"<Delete>" "q" "w" "e" "r" "t" "!toggle-NAV"');
  assert.equal(row(21, 27), '"@Shift" {"tap":"z","hold":"@Control"} "x" "c" "v" "b"');
  assert.equal(row(27, 32), '{"tap":"`","hold":">NAV"} "!capsword" null "<ArrowLeft>" "<ArrowRight>"');
  assert.equal(row(32, 36), '{"tap":"<ContextMenu>","hold":"@Alt"} "<Space>" "<Backspace>" "@Meta"');
  // Right half: the same split, each row from the inner column outwards (the arrow next to 6 first).
  assert.equal(row(36, 43), '"<ArrowRight>" "6" "7" "8" "9" "0" "-"');
  assert.equal(row(43, 50), '"!toggle-NAV" "y" "u" "i" "o" "p" "\\\\"');
  assert.equal(row(57, 63), '"n" "m" "," "." "/" "@Shift"');
  assert.equal(row(63, 68), '"<ArrowUp>" "<ArrowDown>" "[" {"tap":"]","hold":"@Control"} ">NAV"');
  assert.equal(row(68, 72), '{"tap":"<Escape>","hold":"@Control"} "@Alt" "<Tab>" "<Enter>"');
  // A QWERTY letter sits on the same key number in the fixture and in src/layout.js (if the
  // project's layout is ever not QWERTY, this last check is the one to drop).
  const letterAt = (ems) => Object.fromEntries(ems
    .map((em, k) => [em?.type === 'taphold' ? em.tap : em, k])
    .filter(([tap]) => tap?.type === 'key' && tap.char && /^[a-z]$/.test(tap.key))
    .map(([tap, k]) => [tap.key, k]));
  assert.deepEqual(letterAt(base), letterAt(BINDINGS.BASE));
  assert.equal(Object.keys(letterAt(base)).length, 26);
});

test('fixture: ZSA\'s default Voyager layout has the two chords seen in a real answer', () => {
  const file = readExport(voyager, { keyCount: null });
  assert.equal(file.layers.length, 3);
  for (const [i, layer] of file.layers.entries()) {
    assert.equal(layer.keys.length, 52);
    layer.keys.forEach((key, k) => assert.notEqual(translateKey(key, i, LAYERS).type, 'unmapped', `layer ${i} key ${k}`));
  }
  const top = file.layers[2].keys;
  assert.deepEqual(Object.keys(top[45].tap.modifiers).sort(),
    ['leftAlt', 'leftCtrl', 'leftGui', 'leftShift', 'rightAlt', 'rightCtrl', 'rightGui', 'rightShift']);
  assert.equal(top[45].customLabel, 'Prev Tab'); // Oryx compiles this key to LCTL(LSFT(KC_TAB))
  assert.deepEqual(translateKey(top[45], 2, LAYERS), chord('C-S-Tab', 'Tab', ['Control', 'Shift']));
  assert.deepEqual(translateKey(top[46], 2, LAYERS), chord('C-Tab', 'Tab', ['Control']));
  // a Voyager file is refused by the commands, which are for the Moonlander's 72 keys
  assert.throws(() => readExport(voyager), /layout for "voyager"/);
});

test('fixture: check against a project that describes the same layout finds no difference', () => {
  // A stand-in project built from the fixture itself, so the result does not depend on the real layout.
  const names = ['BASE', 'SYMBOLS', 'MEDIA'];
  const file = readExport(moonlander);
  const BIND = {};
  const KP = {};
  file.layers.forEach((layer, i) => {
    BIND[names[i]] = [];
    layer.keys.forEach((key, k) => {
      const em = translateKey(key, i, names);
      if (['transparent', 'none', 'ignored'].includes(em.type)) return;
      if ((em.type === 'taphold' ? em.tap : em).keypad) (KP[names[i]] ??= []).push(k);
      BIND[names[i]][k] = em;
    });
  });
  const project = { LAYERS: names, BINDINGS: BIND, COMBOS: [], KEYPAD: KP, keyName: (k) => 'k' + k };
  const result = check(moonlander, project);
  assert.deepEqual(result.differences, []);
  assert.deepEqual(result.unmapped, []);
  assert.equal(result.ignored.length, 14, 'RGB and speaker keys are listed, not compared');
  assert.deepEqual(KP, { SYMBOLS: [55] }, 'KC_KP_PLUS on layer 1');
  // every title in the fixture is "Layer": three warnings, and still no failure
  assert.equal(result.pairing.filter((p) => p.warning).length, 3);
  const text = formatCheck(result);
  assert.match(text, /Result: no differences/);
  assert.match(text, /warning: layer 1: Oryx's title is "Layer", the trainer's name is SYMBOLS/);
  assert.equal(text.match(/Not compared \(14 keys\)/g).length, 1, 'the ignored keys are listed once');
  assert.match(text, /RGB lighting: SYMBOLS 29, .*; keyboard speaker: MEDIA 0, MEDIA 7, MEDIA 14/);
});

// ================================================================ 3. round trip from src/layout.js

// The inverse translator: a parsed emission from BINDINGS -> the key object Oryx would hold.
// Written from QMK's names, on purpose without importing anything from the tool.
const NAMED_CODE = {
  Escape: 'KC_ESCAPE', Delete: 'KC_DELETE', Tab: 'KC_TAB', Backspace: 'KC_BSPC', Space: 'KC_SPACE', Enter: 'KC_ENTER', Insert: 'KC_INSERT',
  ArrowLeft: 'KC_LEFT', ArrowRight: 'KC_RIGHT', ArrowUp: 'KC_UP', ArrowDown: 'KC_DOWN', Home: 'KC_HOME', End: 'KC_END',
  PageUp: 'KC_PAGE_UP', PageDown: 'KC_PGDN', PrintScreen: 'KC_PRINT_SCREEN', ContextMenu: 'KC_APPLICATION', CapsLock: 'KC_CAPS_LOCK',
  AudioVolumeMute: 'KC_AUDIO_MUTE', AudioVolumeDown: 'KC_AUDIO_VOL_DOWN', AudioVolumeUp: 'KC_AUDIO_VOL_UP',
  MediaTrackPrevious: 'KC_MEDIA_PREV_TRACK', MediaTrackNext: 'KC_MEDIA_NEXT_TRACK', MediaPlayPause: 'KC_MEDIA_PLAY_PAUSE', MediaStop: 'KC_MEDIA_STOP',
};
const PLAIN_CODE = {
  '-': 'KC_MINUS', '=': 'KC_EQUAL', '[': 'KC_LBRC', ']': 'KC_RBRC', '\\': 'KC_BSLS', ';': 'KC_SCLN', "'": 'KC_QUOTE', '`': 'KC_GRAVE',
  ',': 'KC_COMMA', '.': 'KC_DOT', '/': 'KC_SLASH',
};
const SHIFTED_CODE = {
  '!': 'KC_EXLM', '@': 'KC_AT', '#': 'KC_HASH', '$': 'KC_DLR', '%': 'KC_PERC', '^': 'KC_CIRC', '&': 'KC_AMPR', '*': 'KC_ASTR', '(': 'KC_LPRN',
  ')': 'KC_RPRN', '_': 'KC_UNDS', '+': 'KC_PLUS', '{': 'KC_LCBR', '}': 'KC_RCBR', '|': 'KC_PIPE', ':': 'KC_COLN', '"': 'KC_DQUO', '<': 'KC_LABK',
  '>': 'KC_RABK', '?': 'KC_QUES', '~': 'KC_TILD',
};
const KEYPAD_CODE = { '*': 'KC_KP_ASTERISK', '+': 'KC_KP_PLUS', '-': 'KC_KP_MINUS', '/': 'KC_KP_SLASH', '.': 'KC_KP_DOT', '=': 'KC_KP_EQUAL', ',': 'KC_KP_COMMA' };
const MOD_CODE = { Control: ['KC_LEFT_CTRL', 'KC_RIGHT_CTRL'], Shift: ['KC_LEFT_SHIFT', 'KC_RIGHT_SHIFT'], Alt: ['KC_LEFT_ALT', 'KC_RIGHT_ALT'], Meta: ['KC_LEFT_GUI', 'KC_RIGHT_GUI'] };
const MOUSE_CODE = {
  'move-up': 'KC_MS_UP', 'move-down': 'KC_MS_DOWN', 'move-left': 'KC_MS_LEFT', 'move-right': 'KC_MS_RIGHT',
  'wheel-up': 'KC_MS_WH_UP', 'wheel-down': 'KC_MS_WH_DOWN', 'wheel-left': 'KC_MS_WH_LEFT', 'wheel-right': 'KC_MS_WH_RIGHT',
  'btn-left': 'KC_MS_BTN1', 'btn-right': 'KC_MS_BTN2', 'btn-middle': 'KC_MS_BTN3',
};
const oryxModifiers = (mods, right) => {
  if (!mods.length) return null;
  const side = right ? 'right' : 'left';
  const other = right ? 'left' : 'right';
  const out = {};
  for (const [name, word] of [['Alt', 'Alt'], ['Meta', 'Gui'], ['Control', 'Ctrl'], ['Shift', 'Shift']]) {
    out[side + word] = mods.includes(name);
    out[other + word] = false;
  }
  return out;
};
const need = (code, what) => {
  assert.ok(code, `the test's inverse translator has no Oryx code for ${what}: add it to the tables above`);
  return code;
};

function oryxAction(em, where) {
  const right = where.key >= 36; // use the right-hand names on the right half, so both sides are exercised
  switch (em.type) {
    case 'key': {
      if (/^F\d+$/.test(em.key)) return action('KC_' + em.key, { modifiers: oryxModifiers(em.mods, right) });
      if ([...em.key].length > 1) return action(need(NAMED_CODE[em.key], em.key), { modifiers: oryxModifiers(em.mods, right) });
      if (where.keypad) return action(/\d/.test(em.key) ? 'KC_KP_' + em.key : need(KEYPAD_CODE[em.key], 'keypad ' + em.key), { modifiers: oryxModifiers(em.mods, right) });
      if (/^[a-z0-9]$/.test(em.key)) return action('KC_' + em.key.toUpperCase(), { modifiers: oryxModifiers(em.mods, right) });
      if (/^[A-Z]$/.test(em.key)) return action('KC_' + em.key, { modifiers: oryxModifiers([...em.mods, 'Shift'], right) });
      if (PLAIN_CODE[em.key]) return action(PLAIN_CODE[em.key], { modifiers: oryxModifiers(em.mods, right) });
      // a shifted symbol: on odd keys its own name (KC_LCBR), on even keys the plain key with Shift (KC_LBRC + Shift)
      if (where.key % 2) return action(need(SHIFTED_CODE[em.key], em.key), { modifiers: oryxModifiers(em.mods, right) });
      return action(need(PLAIN_CODE[UNSHIFT[em.key]] ?? (/\d/.test(UNSHIFT[em.key]) ? 'KC_' + UNSHIFT[em.key] : null), em.key), { modifiers: oryxModifiers([...em.mods, 'Shift'], right) });
    }
    case 'mod': return action(need(MOD_CODE[em.mod], em.mod)[right ? 1 : 0]);
    case 'layer': {
      // a layer that is not in the file at all (a test that removes one): the hold is left empty
      const number = where.order.indexOf(em.layer);
      return number < 0 ? null : action('MO', { layer: number });
    }
    case 'mouse': return action(need(MOUSE_CODE[`${em.kind}-${em.dir}`], `mouse ${em.kind}-${em.dir}`));
    case 'special':
      if (em.id === 'capsword') return action('CW_TOGG');
      if (em.id === 'reset') return action('QK_BOOT');
      if (em.id === 'numlock') return action('TG', { layer: where.order.indexOf('NUM'), modifier: null });
      return need(null, '!' + em.id);
    default: return need(null, em.type);
  }
}

function oryxKey(em, where) {
  const rest = { about: null, glowColor: null, customLabel: null, aboutPosition: null };
  if (em == null) {
    // nothing on this layer: Oryx has both forms, an explicit KC_TRANSPARENT and a key with nothing on it
    return where.key % 2 ? { tap: action('KC_TRANSPARENT'), ...rest } : { tap: null, hold: null, tapHold: null, doubleTap: null, tappingTerm: null, ...rest };
  }
  if (em.type === 'taphold') return { tap: oryxAction(em.tap, where), hold: oryxAction(em.hold, where), ...rest };
  // a plain modifier is a hold with no tap on the left half and a tap on the right half; a layer hold is hold-only
  if (em.type === 'layer' || (em.type === 'mod' && where.key < 36)) return { hold: oryxAction(em, where), ...rest };
  return { tap: oryxAction(em, where), ...rest };
}

function comboTrigger(sends) {
  if (sends === '!capsword') return action('CW_TOGG');
  const name = /^<(\w+)>$/.exec(sends)?.[1];
  return action(need(NAMED_CODE[name], `the combo output ${sends}`));
}

/**
 * An Oryx answer that describes exactly what src/layout.js describes. `order` is the order Oryx
 * keeps the layers in, which is also how a key names a layer: by its number in that order.
 */
function oryxFileFromLayoutJs(order = BOARD_LAYERS) {
  const layers = order.map((name, i) => ({
    title: name[0] + name.slice(1).toLowerCase(), // "Nav" for NAV: titles are compared without regard to case
    position: i,
    keys: Array.from({ length: KEY_COUNT }, (_, k) => oryxKey(BINDINGS[name]?.[k], { layer: name, key: k, keypad: (KEYPAD[name] ?? []).includes(k), order })),
  }));
  const combos = COMBOS.map((c) => ({ keyIndices: c.keys, layerIdx: 0, name: c.id, trigger: comboTrigger(c.sends) }));
  return {
    data: { layout: {
      title: 'built from src/layout.js', geometry: 'moonlander', hashId: 'synthetic', privacy: true,
      revision: { hashId: 'rev0', qmkVersion: '25.0', title: '', createdAt: '2026-12-20 00:00:00 UTC', layers: layers.reverse(), combos, config: {} },
    } },
  };
}
const layerOf = (file, name) => file.data.layout.revision.layers.find((l) => l.title.toLowerCase() === name.toLowerCase());

test('round trip: every entry of BINDINGS survives Oryx and back unchanged', () => {
  let seen = 0;
  for (const name of LAYERS) {
    for (let k = 0; k < KEY_COUNT; k++) {
      const em = BINDINGS[name]?.[k];
      if (em == null) continue;
      const keypad = (KEYPAD[name] ?? []).includes(k);
      const back = translateKey(oryxKey(em, { layer: name, key: k, keypad, order: BOARD_LAYERS }), BOARD_LAYERS.indexOf(name), BOARD_LAYERS);
      if (keypad) {
        assert.equal(back.keypad, true, `${name} key ${k}`);
        delete back.keypad;
      }
      // the same parsed shape src/layout.js produced (mods in the order they are written there)
      assert.deepEqual(back, em, `${name} key ${k} (${keyName(k)})`);
      seen++;
    }
  }
  assert.ok(seen > 150, `${seen} keys`);
});

test('round trip: check finds no difference between src/layout.js and a file built from it', () => {
  const result = check(oryxFileFromLayoutJs());
  assert.deepEqual(result.differences, []);
  assert.deepEqual(result.unmapped, []);
  assert.deepEqual(result.ignored, []);
  assert.equal(result.layersCompared, LAYERS.length);
  assert.equal(result.pairedBy, 'title');
  assert.deepEqual(result.pairing.map((p) => [p.index, p.name]), BOARD_LAYERS.map((name, i) => [i, name]), 'in Oryx\'s order, even though the file lists the layers back to front');
  assert.deepEqual(result.pairing.filter((p) => p.warning), [], 'titles that differ only in case are not a warning');
  assert.match(formatCheck(result), new RegExp(`Result: no differences\\. src/layout\\.js agrees with the Oryx file on ${LAYERS.length} layers of 72 keys\\.`));
});

test('round trip: one changed key and one changed layer hold are reported, and nothing else', () => {
  const file = oryxFileFromLayoutJs();
  // 1. one key on NAV: the first key there that sends a key now sends F13
  const navKey = BINDINGS.NAV.findIndex((em) => em?.type === 'key');
  layerOf(file, 'NAV').keys[navKey] = tapKey('KC_F13');
  // 2. one layer hold on BASE: the thumb that holds NAV now holds SYM
  const thumb = LAYER_HOLD.NAV;
  assert.equal(layerOf(file, 'BASE').keys[thumb].hold.layer, BOARD_LAYERS.indexOf('NAV'));
  layerOf(file, 'BASE').keys[thumb].hold.layer = BOARD_LAYERS.indexOf('SYM');

  const result = check(file);
  assert.deepEqual(result.unmapped, []);
  assert.deepEqual(result.differences.map((d) => [d.kind, d.layer, d.key]), [['key', 'BASE', thumb], ['key', 'NAV', navKey]]);
  const [hold, key] = result.differences;
  assert.equal(hold.name, keyName(thumb));
  assert.match(hold.oryx, /hold: '>SYM'/);
  assert.match(hold.trainer, /hold: '>NAV'/);
  assert.equal(key.oryx, "'<F13>'");
  assert.notEqual(key.trainer, key.oryx);
  const text = formatCheck(result);
  assert.match(text, /Result: 2 differences, 0 unmapped\./);
  assert.ok(text.split('\n').some((line) => line.includes(`key ${String(thumb).padStart(2)}`) && line.includes(keyName(thumb)) && line.includes('Oryx:') && line.includes('trainer:')));
});

test('comparison rules, one at a time', () => {
  const diffs = (edit) => {
    const file = oryxFileFromLayoutJs();
    edit(file);
    return check(file);
  };
  const numLayer = BOARD_LAYERS.indexOf('NUM');

  // a transparent key equals a key the trainer does not list; and a key that is set where the trainer lists none differs
  const free = Array.from({ length: KEY_COUNT }, (_, k) => k).find((k) => BINDINGS.SYM[k] == null && BINDINGS.BASE[k]?.type === 'key');
  assert.notEqual(free, undefined, 'SYM has a key it leaves transparent');
  let r = diffs((f) => { layerOf(f, 'SYM').keys[free] = tapKey('KC_F20'); });
  assert.deepEqual(r.differences.map((d) => [d.layer, d.key, d.trainer]), [['SYM', free, '(transparent)']]);

  // a key the trainer lists, cleared in Oryx
  const set = BINDINGS.SYM.findIndex((em) => em != null);
  r = diffs((f) => { layerOf(f, 'SYM').keys[set] = tapKey('KC_TRANSPARENT'); });
  assert.deepEqual(r.differences.map((d) => [d.layer, d.key, d.oryx]), [['SYM', set, '(transparent)']]);

  // left and right modifiers are the same
  const plainMod = BINDINGS.BASE.findIndex((em) => em?.type === 'mod');
  r = diffs((f) => { layerOf(f, 'BASE').keys[plainMod] = tapKey(MOD_CODE[BINDINGS.BASE[plainMod].mod][1]); });
  assert.deepEqual(r.differences, []);

  // TG of NUM is '!numlock'; TG of another layer is not
  assert.deepEqual(BINDINGS.BASE[NUM_LOCK_KEY], { type: 'special', id: 'numlock' });
  r = diffs((f) => { layerOf(f, 'BASE').keys[NUM_LOCK_KEY] = tapKey('TG', { layer: numLayer + 1 }); });
  assert.deepEqual(r.differences.map((d) => [d.key, d.oryx, d.trainer]), [[NUM_LOCK_KEY, `'!toggle-${BOARD_LAYERS[numLayer + 1]}'`, "'!numlock'"]]);

  // The lock key on its own layer: the trainer writes it out on NUM; Oryx may leave it transparent
  // over the same key on BASE. Same effect, so a note and not a difference.
  if (BINDINGS.NUM[NUM_LOCK_KEY]) {
    r = diffs((f) => { layerOf(f, 'NUM').keys[NUM_LOCK_KEY] = { tap: null, hold: null }; });
    assert.deepEqual(r.differences, []);
    assert.ok(r.notes.some((n) => n.startsWith('NUM: 1 key (' + NUM_LOCK_KEY + ')') && n.includes('Same effect')), r.notes.join('\n'));
  }

  // keypad: the same character from the main block is a difference, because KEYPAD says it is the keypad's key
  const kp = KEYPAD.NUM[0];
  const kpChar = BINDINGS.NUM[kp].key;
  r = diffs((f) => { layerOf(f, 'NUM').keys[kp] = tapKey(SHIFTED_CODE[kpChar] ?? PLAIN_CODE[kpChar]); });
  assert.deepEqual(r.differences.map((d) => [d.layer, d.key, d.oryx, d.trainer]), [['NUM', kp, `'${kpChar}'`, `'${kpChar}' (keypad key)`]]);

  // lighting on a key the trainer does not list: listed as not compared, no difference
  r = diffs((f) => { layerOf(f, 'SYM').keys[free] = tapKey('RGB_TOG'); });
  assert.deepEqual(r.differences, []);
  assert.deepEqual(r.ignored, [{ layer: 'SYM', key: free, what: 'RGB lighting', code: 'RGB_TOG' }]);
  // lighting on a key the trainer does list: the trainer is wrong about that key
  r = diffs((f) => { layerOf(f, 'SYM').keys[set] = tapKey('RGB_TOG'); });
  assert.deepEqual(r.differences.map((d) => [d.layer, d.key, d.oryx]), [['SYM', set, '(RGB lighting: RGB_TOG)']]);

  // KC_NO on an upper layer where the trainer lists nothing: a note, because the notation cannot say it
  r = diffs((f) => { layerOf(f, 'SYM').keys[free] = tapKey('KC_NO'); });
  assert.deepEqual(r.differences, []);
  assert.ok(r.notes.some((n) => n.startsWith('SYM: Oryx switches off 1 key (KC_NO): ' + free)), r.notes.join('\n'));
  // KC_NO on BASE where the trainer has a key: a difference
  r = diffs((f) => { layerOf(f, 'BASE').keys[8] = tapKey('KC_NO'); });
  assert.deepEqual(r.differences.map((d) => [d.layer, d.key, d.oryx]), [['BASE', 8, '(nothing)']]);

  // an unmapped key is counted on its own and makes the check fail
  r = diffs((f) => { layerOf(f, 'SYM').keys[free] = tapKey('KC_MADE_UP'); });
  assert.deepEqual(r.differences, []);
  assert.deepEqual(r.unmapped.map((u) => [u.layer, u.key]), [['SYM', free]]);
  assert.match(formatCheck(r), /Unmapped \(1\)[\s\S]*KC_MADE_UP[\s\S]*Result: 0 differences, 1 unmapped\./);

  // a layer title that is not the trainer's name: that layer takes the one trainer layer no title
  // claimed, and its title is a warning, not a difference
  r = diffs((f) => { layerOf(f, 'SYM').title = 'Symbols'; });
  assert.equal(r.pairedBy, 'both');
  assert.deepEqual(r.differences, []);
  assert.deepEqual(r.pairing.filter((p) => p.warning).map((p) => [p.index, p.name, p.title]), [[BOARD_LAYERS.indexOf('SYM'), 'SYM', 'Symbols']]);

  // one layer more in Oryx, and one layer fewer
  r = diffs((f) => { f.data.layout.revision.layers.push({ title: 'Game', position: LAYERS.length, keys: Array.from({ length: KEY_COUNT }, (_, k) => tapKey(k ? 'KC_TRANSPARENT' : 'KC_W')) }); });
  assert.deepEqual(r.differences.map((d) => [d.kind, d.layerIndex]), [['layer', LAYERS.length]]);
  assert.match(r.differences[0].text, /"Game", 1 key set/);
  r = diffs((f) => { const ls = f.data.layout.revision.layers; ls.splice(ls.findIndex((l) => l.position === BOARD_LAYERS.length - 1), 1); });
  assert.deepEqual(r.differences.map((d) => [d.kind, d.layer]), [['layer', BOARD_LAYERS.at(-1)]], 'the thumb that holds the missing layer is not a second difference');
  assert.deepEqual(r.pairing.at(-1), { index: null, name: BOARD_LAYERS.at(-1), title: null, how: null, warning: null });

  // layer positions that are not 0, 1, 2, ...: said in a note
  r = diffs((f) => { layerOf(f, BOARD_LAYERS.at(-1)).position = BOARD_LAYERS.length + 3; });
  assert.deepEqual(r.differences, []);
  assert.ok(r.notes.some((n) => n.startsWith('The layer positions in the Oryx file are ')), r.notes.join('\n'));

  // a tap dance is named in a note and the tap is still compared
  r = diffs((f) => { layerOf(f, 'BASE').keys[8].doubleTap = action('KC_ESCAPE'); });
  assert.deepEqual(r.differences, []);
  assert.ok(r.notes.some((n) => n.includes('BASE key 8') && n.includes("doubleTap '<Escape>'")), r.notes.join('\n'));
});

test('combos are compared when the Oryx file has any', () => {
  assert.ok(COMBOS.length >= 1);
  const first = COMBOS[0];
  const sorted = [...first.keys].sort((a, b) => a - b);
  const run = (edit) => { const f = oryxFileFromLayoutJs(); edit(f.data.layout.revision); return check(f); };

  let r = run(() => {});
  assert.deepEqual(r.differences, []);

  r = run((rev) => { rev.combos[0].trigger = action('KC_F15'); });
  assert.equal(r.differences.length, 1);
  assert.equal(r.differences[0].kind, 'combo');
  assert.ok(r.differences[0].text.startsWith(`keys ${sorted.join('+')} (${sorted.map(keyName).join(' + ')}): Oryx sends '<F15>'; the trainer sends '${first.sends}'`), r.differences[0].text);

  r = run((rev) => { rev.combos.push({ keyIndices: [1, 2], layerIdx: 0, name: 'extra', trigger: action('KC_TAB') }); });
  assert.deepEqual(r.differences.map((d) => d.text), [`keys 1+2 (${keyName(1)} + ${keyName(2)}): Oryx sends '<Tab>'; the trainer has no combo on these keys`]);

  r = run((rev) => { rev.combos.shift(); });
  if (COMBOS.length > 1) {
    assert.equal(r.differences.length, 1);
    assert.match(r.differences[0].text, /Oryx has no combo on these keys$/);
  }

  // a combo on another layer: the trainer has no word for that, so a note
  r = run((rev) => { rev.combos[0].layerIdx = 2; });
  assert.deepEqual(r.differences, []);
  assert.ok(r.notes.some((n) => n.startsWith(`Combo "${first.id}" has layerIdx 2 in Oryx.`)), r.notes.join('\n'));

  // other shapes for the trigger: a code as text, or a whole key object
  r = run((rev) => { rev.combos[0].trigger = comboTrigger(first.sends).code; });
  assert.deepEqual(r.differences, []);
  r = run((rev) => { rev.combos[0].trigger = { tap: comboTrigger(first.sends), hold: null }; });
  assert.deepEqual(r.differences, []);
  // a shape the tool does not know is unmapped, not guessed
  r = run((rev) => { rev.combos[0].trigger = 42; });
  assert.deepEqual(r.unmapped.map((u) => [u.layer, u.name]), [['combo', first.id]]);
  r = run((rev) => { rev.combos[0].keyIndices = 'j+k'; });
  assert.equal(r.unmapped.length, 1);

  // no combos in the file: nothing is compared, and a note says so
  for (const none of [null, []]) {
    r = run((rev) => { rev.combos = none; });
    assert.deepEqual(r.differences, []);
    assert.ok(r.notes.some((n) => n.startsWith(`Combos: the Oryx file has none; src/layout.js lists ${COMBOS.length}`)), r.notes.join('\n'));
  }
});

test('print gives BASE and UPPER back in the notation of src/layout.js', () => {
  const text = printTables(oryxFileFromLayoutJs());
  // run the printed tables with the two helpers src/layout.js defines
  const hrm = (tap, mod) => ({ tap, hold: '@' + mod });
  const seq = (start, list) => Object.fromEntries(list.map((v, i) => [start + i, v]));
  const { BASE, UPPER } = new Function('hrm', 'seq', text + '\nreturn { BASE, UPPER };')(hrm, seq);
  assert.equal(BASE.length, KEY_COUNT);
  BASE.forEach((spec, k) => assert.deepEqual(spec, specOf(BINDINGS.BASE[k]), `BASE key ${k}`));
  assert.deepEqual(Object.keys(UPPER), LAYERS.slice(1));
  for (const name of LAYERS.slice(1)) {
    const listed = BINDINGS[name].map((em, k) => (em ? String(k) : null)).filter(Boolean);
    assert.deepEqual(Object.keys(UPPER[name]), listed, `${name}: which keys are listed`);
    for (const k of listed) assert.deepEqual(UPPER[name][k], specOf(BINDINGS[name][k]), `${name} key ${k}`);
  }
  // written the way the file is written
  assert.match(text, /^const BASE = \[\n {2}\/\/ left half\n/m);
  assert.match(text, /\n {2}\/\/ right half\n/);
  assert.match(text, /hrm\('a', '\w+'\)/);
  assert.match(text, /\.\.\.seq\(\d+, \[/);
  // the tables that repeat facts about single keys
  const table = (name) => new Function('return ' + new RegExp(`export const ${name} = (.*);`).exec(text)[1].replace(/\/\*.*?\*\//g, ''))();
  assert.deepEqual(table('BOARD_LAYERS'), BOARD_LAYERS);
  assert.deepEqual(table('KEYPAD'), KEYPAD);
  assert.deepEqual(table('LAYER_HOLD'), LAYER_HOLD);
  assert.equal(table('NUM_LOCK_KEY'), NUM_LOCK_KEY);
  for (const c of COMBOS) assert.ok(text.includes(`{ keys: [${[...c.keys].sort((a, b) => a - b).join(', ')}], sends: '${c.sends}' }`), c.id);
});

test('print marks what the notation cannot say', () => {
  const text = printTables(moonlander);
  assert.match(text, /null \/\* 29: Oryx: nothing on this key \*\//);
  assert.match(text, /\/\/ 29: Oryx: RGB \(RGB lighting; nothing a web page can see\)/);
  assert.match(text, /\/\/ {3}warning: layer 0: Oryx's title is "Layer", the trainer's name is BASE/);
  assert.match(text, /The Oryx file has no combos\./);
  const file = oryxFileFromLayoutJs();
  layerOf(file, 'SYM').keys[0] = tapKey('KC_MADE_UP');
  assert.match(printTables(file), /\/\/ 0: Oryx: \{"tap":\{"code":"KC_MADE_UP"\}\} \(unmapped: this tool does not know the code KC_MADE_UP\)/);
});

test('layers are paired by title, so the order Oryx keeps them in is free', () => {
  // The same layout with the layers stored in another order. Every key still agrees; the one
  // difference is the order itself, which the USB link uses.
  const other = [BOARD_LAYERS[0], ...BOARD_LAYERS.slice(1).reverse()];
  assert.notDeepEqual(other, BOARD_LAYERS);
  let r = check(oryxFileFromLayoutJs(other));
  assert.equal(r.pairedBy, 'title');
  assert.deepEqual(r.unmapped, []);
  assert.deepEqual(r.differences.map((d) => d.kind), ['order']);
  assert.ok(r.differences[0].text.startsWith(`Oryx's order is ${other.join(', ')}; BOARD_LAYERS in src/layout.js is ${BOARD_LAYERS.join(', ')}.`), r.differences[0].text);
  assert.match(formatCheck(r), /Layers, paired by title \([\s\S]*\n {2}BOARD_LAYERS: Oryx's order is [\s\S]*Result: 1 difference, 0 unmapped\./);
  assert.equal(r.layersCompared, LAYERS.length);
  assert.deepEqual(r.pairing.map((p) => [p.index, p.name, p.how]), other.map((name, i) => [i, name, 'title']));

  // One title that is no trainer layer's name does not unpair the others: the layer takes the
  // one trainer layer left over, with a warning, and the order is still reported.
  const renamed = oryxFileFromLayoutJs(other);
  layerOf(renamed, other.at(-1)).title = 'Something else';
  r = check(renamed);
  assert.equal(r.pairedBy, 'both');
  assert.deepEqual(r.differences.map((d) => d.kind), ['order']);
  assert.deepEqual(r.pairing.filter((p) => p.warning).map((p) => [p.index, p.name, p.how]), [[other.length - 1, other.at(-1), 'order']]);
  assert.match(formatCheck(r), /Layers, paired by title where[\s\S]*Oryx "Something else" {2}\(left over\)/);

  // A layer the trainer does not have, in the middle of Oryx's list: the layers after it keep
  // their own keys (no key differs), the new layer is reported, and so is the shifted numbering.
  const withGame = [...BOARD_LAYERS.slice(0, 2), 'GAME', ...BOARD_LAYERS.slice(2)];
  r = check(oryxFileFromLayoutJs(withGame));
  assert.deepEqual(r.unmapped, []);
  assert.deepEqual(r.differences.map((d) => [d.kind, d.layerIndex]), [['layer', 2], ['order', null]]);
  assert.match(r.differences[0].text, /Oryx has a layer at position 2 \("Game", 0 keys set\); the trainer has no layer for it/);
  assert.ok(r.differences[1].text.includes(`${BOARD_LAYERS[1]}, "Game", ${BOARD_LAYERS[2]}`), r.differences[1].text);
  assert.deepEqual(r.pairing.map((p) => p.name), [...BOARD_LAYERS.slice(0, 2), null, ...BOARD_LAYERS.slice(2)]);
  assert.equal(r.layersCompared, LAYERS.length);

  // A layer missing from the middle: reported, and the numbering after it has moved.
  const without = BOARD_LAYERS.filter((_, i) => i !== 2);
  r = check(oryxFileFromLayoutJs(without));
  const holdsMissing = LAYER_HOLD[BOARD_LAYERS[2]];
  assert.deepEqual(r.differences.map((d) => [d.kind, d.layer, d.key]).sort(), [
    ['key', 'BASE', holdsMissing], ['layer', BOARD_LAYERS[2], null], ['order', 'BOARD_LAYERS', null],
  ].sort(), 'the thumb that held the missing layer, the layer, and the order');

  // Without usable titles the layers can only be paired by position, in the keyboard's order.
  const untitled = (order) => { const f = oryxFileFromLayoutJs(order); for (const l of f.data.layout.revision.layers) l.title = 'Layer'; return f; };
  r = check(untitled(BOARD_LAYERS));
  assert.equal(r.pairedBy, 'position');
  assert.deepEqual(r.differences, []);
  assert.equal(r.pairing.filter((p) => p.warning).length, LAYERS.length, 'every title is a warning');
  assert.match(formatCheck(r), /Layers, paired by position/);
  // ... and a file in any other order is then compared layer against the wrong layer
  r = check(untitled(other));
  assert.equal(r.pairedBy, 'position');
  assert.ok(r.differences.length > 20, `${r.differences.length} differences`);
  assert.ok(!r.differences.some((d) => d.kind === 'order'), 'nothing in such a file says what the order is');

  // Two layers with one title cannot be told apart by title: both are paired by elimination.
  const twins = oryxFileFromLayoutJs();
  layerOf(twins, BOARD_LAYERS[3]).title = BOARD_LAYERS[4].toLowerCase();
  r = check(twins);
  assert.equal(r.pairedBy, 'both');
  assert.deepEqual(r.differences, []);
  assert.deepEqual(r.pairing.filter((p) => p.how === 'order').map((p) => [p.index, p.name]), [[3, BOARD_LAYERS[3]], [4, BOARD_LAYERS[4]]]);

  // print writes UPPER in the order src/layout.js lists the layers, whatever the file's order
  for (const order of [other, BOARD_LAYERS]) {
    const names = [...printTables(oryxFileFromLayoutJs(order)).matchAll(/^ {2}(\w+): \{$/gm)].map((m) => m[1]);
    assert.deepEqual(names, LAYERS.slice(1));
  }
});

// ================================================================ 4. this project's own layout

test('layout/oryx.json, the layout as Oryx returned it, agrees with src/layout.js', () => {
  const file = path.join(here, '..', 'layout', 'oryx.json');
  let own;
  try { own = JSON.parse(readFileSync(file, 'utf8')); } catch (e) {
    assert.fail(`layout/oryx.json could not be read (${e.message}). Fetch it: node tools/oryx.mjs fetch <layout id>`);
  }
  const result = check(own);
  assert.deepEqual(result.unmapped, [], 'every key in the file is one the tool can read');
  assert.deepEqual(result.differences, [], formatCheck(result));
  assert.equal(result.pairedBy, 'title');
  assert.equal(result.layersCompared, LAYERS.length);
  assert.deepEqual(result.pairing.map((p) => [p.index, p.name]), BOARD_LAYERS.map((name, i) => [i, name]), 'BOARD_LAYERS is the file\'s order');
  // the file's two combos are the trainer's two: a real answer's combo shape is read as intended
  const combos = own.data.layout.revision.combos;
  assert.equal(combos.length, COMBOS.length);
  for (const c of combos) assert.ok(c.trigger?.tap?.code, 'a combo\'s trigger is a whole key object');
  assert.match(printTables(own), /The layers in the keyboard's own order[\s\S]*Combos in the Oryx file:/);
});

// ================================================================ reading files and the command line

test('readExport accepts the whole answer, a layout or a revision, and explains what it cannot read', () => {
  const layoutOnly = moonlander.data.layout;
  for (const shape of [moonlander, { layout: layoutOnly }, layoutOnly, layoutOnly.revision]) assert.equal(readExport(shape).layers.length, 3);
  assert.throws(() => readExport({ data: { layout: null } }), /Oryx returned no layout: the id does not exist, or the layout is private\./);
  assert.throws(() => readExport({ errors: [{ message: 'Not authorized' }] }), /Oryx said: Not authorized/);
  assert.throws(() => readExport({ data: { layout: { revision: { layers: [{ title: 'x', position: 0, keys: [{}, {}] }] } } } }), /Layer 0 has 2 keys; a Moonlander layer has 72\./);
  assert.throws(() => readExport({ data: { layout: { title: 'x' } } }), /No layers found/);
  assert.throws(() => readExport({ data: { layout: { revision: { layers: [] } } } }), /No layers found/);
  assert.throws(() => readExport({ data: { layout: { title: 'x', revision: null } } }), /without a revision: the revision id may not exist/);
  assert.throws(() => readExport('text'), /JSON object/);
});

/** Runs the command line with the outside world replaced. */
async function run(argv, { files = {}, fetch } = {}) {
  const out = [], err = [], written = {};
  const code = await main(argv, {
    log: (s) => out.push(s), err: (s) => err.push(s), cwd: '/work',
    readFile: async (file) => { if (!(file in files)) throw Object.assign(new Error('no such file'), { code: 'ENOENT' }); return files[file]; },
    writeFile: async (file, text) => { written[file] = text; },
    fetch,
  });
  return { code, out: out.join('\n'), err: err.join('\n'), written };
}

test('command line: --help names the commands and says what is verified and what is not', async () => {
  const r = await run(['--help']);
  assert.equal(r.code, 0);
  assert.equal(r.out, HELP);
  for (const part of ['fetch <hashId> [--revision latest] [--out layout/oryx.json]', 'check [--file layout/oryx.json]', 'print [--file layout/oryx.json]',
    'Verified against real answers from Oryx', 'Not verified', 'Layers pair by title', 'BOARD_LAYERS', 'leftCtrl', 'never guessed']) {
    assert.ok(HELP.includes(part), part);
  }
  assert.equal((await run([])).code, 2, 'no command: the help, and a failing exit code');
  const unknown = await run(['frobnicate']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.err, /Unknown command "frobnicate"/);
  assert.equal((await run(['check', '--nope', 'x'])).code, 2);
});

test('command line: check exits 0 when the two agree, 1 when they differ, 2 when the file cannot be read', async () => {
  const same = await run(['check', '--file', 'a.json'], { files: { '/work/a.json': JSON.stringify(oryxFileFromLayoutJs()) } });
  assert.equal(same.code, 0, same.out + same.err);
  assert.match(same.out, /^File: a\.json\n/);
  assert.match(same.out, /Result: no differences/);

  const changed = oryxFileFromLayoutJs();
  layerOf(changed, 'BASE').keys[9] = tapKey('KC_F14');
  const differs = await run(['check', '--file=a.json'], { files: { '/work/a.json': JSON.stringify(changed) } });
  assert.equal(differs.code, 1);
  assert.match(differs.out, /BASE {2}key {2}9 .*Oryx: '<F14>' +trainer: /);
  assert.match(differs.out, /Result: 1 difference, 0 unmapped\./);

  const unknown = oryxFileFromLayoutJs();
  layerOf(unknown, 'BASE').keys[9] = tapKey('KC_MADE_UP');
  assert.equal((await run(['check', '--file', 'a.json'], { files: { '/work/a.json': JSON.stringify(unknown) } })).code, 1, 'an unmapped key also fails the check');

  const missing = await run(['check', '--file', 'nowhere.json']);
  assert.equal(missing.code, 2);
  assert.match(missing.err, /Cannot read nowhere\.json: ENOENT\.\nSave a layout there first: node tools\/oryx\.mjs fetch <hashId>/);
  assert.equal((await run(['check', '--file', 'a.json'], { files: { '/work/a.json': '{ not json' } })).code, 2);
  const empty = await run(['check', '--file', 'a.json'], { files: { '/work/a.json': '{"data":{"layout":null}}' } });
  assert.equal(empty.code, 2);
  assert.match(empty.err, /a\.json: Oryx returned no layout/);
});

test('command line: print writes the tables and exits 0', async () => {
  const r = await run(['print', '--file', 'a.json'], { files: { '/work/a.json': JSON.stringify(moonlander) } });
  assert.equal(r.code, 0);
  assert.equal(r.out, printTables(moonlander));
});

test('command line: fetch asks Oryx for the layout and saves the answer', async () => {
  const calls = [];
  const fetch = async (url, init) => { calls.push([url, init]); return { ok: true, status: 200, json: async () => moonlander }; };
  const r = await run(['fetch', 'default', '--out', 'saved/oryx.json'], { fetch });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.length, 1);
  const [url, init] = calls[0];
  assert.equal(url, ENDPOINT);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(init.body), { query: QUERY, variables: { h: 'default', g: 'moonlander', r: 'latest' } });
  assert.deepEqual(Object.keys(r.written), ['/work/saved/oryx.json']);
  assert.deepEqual(JSON.parse(r.written['/work/saved/oryx.json']), moonlander, 'the answer is saved as it came');
  assert.match(r.out, /^Saved saved\/oryx\.json: Oryx layout "Moonlander Default Layout" \(xbJpL\) revision x9m4dK of 2025-12-09 14:22:24 UTC, 3 layers\.\nNext: node tools\/oryx\.mjs check --file saved\/oryx\.json$/);

  const pinned = await run(['fetch', 'default', '--revision', 'x9m4dK', '--out', 'o.json'], { fetch });
  assert.equal(pinned.code, 0);
  assert.equal(JSON.parse(calls[1][1].body).variables.r, 'x9m4dK');
});

test('command line: when fetch fails, the exact curl command is printed and the exit code is not 0', async () => {
  const refused = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); };
  const r = await run(['fetch', 'default', '--out', 'o.json'], { fetch: refused });
  assert.equal(r.code, 2);
  assert.deepEqual(r.written, {}, 'nothing is saved');
  const curl = curlCommand({ hashId: 'default', revision: 'latest', out: 'o.json' });
  assert.ok(r.err.includes('\n  ' + curl + '\n'), r.err);
  assert.match(r.err, /failed: fetch failed \(ECONNREFUSED\)\./);
  assert.match(r.err, /Then run: node tools\/oryx\.mjs check --file o\.json$/);
  // the command is the request the tool itself makes
  const m = /^curl -sS (\S+) -H 'Content-Type: application\/json' --data '(.*)' -o 'o\.json'$/.exec(curl);
  assert.ok(m, curl);
  assert.equal(m[1], ENDPOINT);
  assert.deepEqual(JSON.parse(m[2]), { query: QUERY, variables: { h: 'default', g: 'moonlander', r: 'latest' } });
  assert.ok(!m[2].includes("'"), 'nothing in the payload can end the shell quoting');

  const serverError = await run(['fetch', 'default', '--out', 'o.json'], { fetch: async () => ({ ok: false, status: 502, json: async () => ({}) }) });
  assert.equal(serverError.code, 2);
  assert.match(serverError.err, /failed: HTTP 502\./);
  assert.ok(serverError.err.includes(curl));

  // Oryx answers, but with no layout: said plainly, nothing saved
  const none = await run(['fetch', 'default', '--out', 'o.json'], { fetch: async () => ({ ok: true, status: 200, json: async () => ({ data: { layout: null } }) }) });
  assert.equal(none.code, 2);
  assert.deepEqual(none.written, {});
  assert.match(none.err, /Oryx returned no layout: the id does not exist, or the layout is private\./);

  // an id that could not be an Oryx id never reaches the network or a shell command
  let called = false;
  const odd = await run(['fetch', "x'; rm -rf ~"], { fetch: async () => { called = true; } });
  assert.equal(odd.code, 2);
  assert.equal(called, false);
  assert.throws(() => curlCommand({ hashId: 'a b', out: 'o.json' }), /only letters, digits/);
  await assert.rejects(fetchLayout({ hashId: '$(x)', fetchImpl: async () => { called = true; } }), /only letters, digits/);
  assert.equal(called, false);
  assert.equal((await run(['fetch'])).code, 2, 'fetch without an id');
});
