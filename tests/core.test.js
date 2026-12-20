import test from 'node:test';
import assert from 'node:assert/strict';
import { KEYS, BINDINGS, LAYERS, LAYER_HOLD, binding, sig, parseSig, legendOf, keyName } from '../src/layout.js';
import { resolve, bestPath, describePath } from '../src/resolve.js';
import { sigFromEvent, prettySig } from '../src/signature.js';
import { classify } from '../src/diagnose.js';

test('the board has 72 keys, 36 a side, mirrored', () => {
  assert.equal(KEYS.length, 72);
  assert.equal(KEYS.filter((k) => k.hand === 'L').length, 36);
  for (const k of KEYS) {
    assert.equal(KEYS[k.mirror].mirror, k.index);
    assert.notEqual(KEYS[k.mirror].hand, k.hand);
    assert.equal(KEYS[k.mirror].finger, k.finger);
  }
});

test('BASE matches the cheat sheet', () => {
  const row = (a, b) => KEYS.slice(a, b).map((k) => keyName(k.index)).join(' ');
  assert.equal(row(0, 7), 'Esc 1 2 3 4 5 Del');
  assert.equal(row(14, 21), 'Ctrl A S D F G -');
  assert.equal(row(50, 57), "_ H J K L ; '");
  assert.equal(row(57, 63), 'N M , . / Shift');
  assert.equal(row(32, 36), 'Menu Space Bksp Win');
  assert.equal(row(68, 72), 'Esc Alt Tab Enter');
});

test('every layer-hold thumb holds its layer', () => {
  for (const [layer, key] of Object.entries(LAYER_HOLD)) assert.equal(BINDINGS.BASE[key].hold.layer, layer);
  assert.deepEqual(LAYERS.slice(1).sort(), Object.keys(LAYER_HOLD).sort());
});

test('transparent keys fall through to BASE', () => {
  assert.equal(binding('SYM', 0).sig, 'Escape');
  assert.equal(binding('SYM', 45).sig, '{');
});

test('signatures round-trip', () => {
  for (const s of ['a', '-', 'C--', 'C-S-ArrowLeft', 'M-1', 'S-End', 'C-A-Delete', '{']) {
    const { key, mods } = parseSig(s);
    assert.equal(sig(key, mods), s);
  }
});

test('the designed route is the cheapest', () => {
  const want = {
    '{': 'hold Enter, tap U', '(': 'hold Enter, tap J', ')': 'hold Enter, tap K', ':': 'hold Enter, tap L',
    '=': 'hold Enter, tap F', '"': 'hold Enter, tap ;', '_': 'tap _', '#': 'hold Enter, tap H',
    A: 'hold J, tap A', P: 'hold F, tap P',
    Home: 'hold Space, tap Y', End: 'hold Space, tap O', ArrowLeft: 'hold Space, tap H',
    'C-ArrowRight': 'hold Space + D, tap L', 'C-S-ArrowLeft': 'hold Space + D + F, tap H', 'S-End': 'hold Space + F, tap O',
    'A-Tab': 'hold Space, tap G', 'C-S-t': 'hold K + J, tap T', 'C-a': 'hold K, tap A', 'C-p': 'hold D, tap P',
    F2: 'hold Bksp, tap 2', 'A-F4': 'hold Tab, tap Q', 'M-1': 'hold Tab, tap A', 'M-ArrowLeft': 'hold Tab, tap H',
    'C-M-ArrowRight': 'hold Tab, tap O', AudioVolumeUp: 'hold Tab, tap ,',
  };
  for (const [s, text] of Object.entries(want)) assert.equal(describePath(bestPath(s)), text, s);
});

test('a layer can be pinned', () => {
  assert.equal(describePath(bestPath('7', 'NUM')), 'hold Bksp, tap U');
  assert.equal(describePath(bestPath('0', 'NUM')), 'hold Bksp, tap H');
  assert.equal(describePath(bestPath('C-c', 'BASE')), 'hold K, tap C');
  assert.equal(describePath(bestPath('C-c', 'NAV')), 'hold Space, tap C');
  assert.equal(describePath(bestPath('Delete', 'NAV')), "hold Space, tap '");
  assert.equal(describePath(bestPath('[', 'SYM')), 'hold Enter, tap C');
});

test('home-row mods are never offered on the same hand as the key', () => {
  for (const s of ['C-a', 'C-s', 'C-z', 'C-k', 'C-p', 'A-f', 'C-S-p', 'C-S-f', 'M-e', 'C-/', 'C-1', 'C-9']) {
    for (const p of resolve(s, { limit: 10 })) {
      if (p.layer !== 'BASE') continue;
      for (const h of p.holds) {
        const hrm = [15, 16, 17, 18, 52, 53, 54, 55].includes(h.key);
        if (hrm && !KEYS[p.tap].thumb) assert.notEqual(KEYS[h.key].hand, KEYS[p.tap].hand, `${s}: ${describePath(p)}`);
      }
    }
  }
});

test('no path uses one finger for two keys', () => {
  for (const s of ['C-S-ArrowLeft', 'C-S-t', 'S-F10', 'C-A-Delete', 'C-M-ArrowLeft', 'A-F4']) {
    for (const p of resolve(s, { limit: 10 })) {
      const keys = [...p.holds.map((h) => h.key), p.tap];
      assert.equal(new Set(keys).size, keys.length);
      const thumbs = keys.filter((k) => KEYS[k].thumb).map((k) => KEYS[k].hand);
      assert.equal(new Set(thumbs).size, thumbs.length, `${s}: ${describePath(p)}`);
    }
  }
});

test('every key emission on every layer can be resolved back', () => {
  for (const layer of LAYERS) {
    BINDINGS[layer].forEach((em, i) => {
      const tap = em && (em.type === 'taphold' ? em.tap : em);
      if (!tap || tap.type !== 'key') return;
      const paths = resolve(tap.sig, { limit: 20 });
      assert.ok(paths.some((p) => p.layer === layer && p.tap === i), `${layer} key ${i} ${tap.sig}`);
    });
  }
});

test('browser events become signatures', () => {
  const ev = (key, m = {}) => ({ key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...m });
  assert.equal(sigFromEvent(ev('{', { shiftKey: true })), '{');
  assert.equal(sigFromEvent(ev('A', { shiftKey: true })), 'A');
  assert.equal(sigFromEvent(ev('c', { ctrlKey: true })), 'C-c');
  assert.equal(sigFromEvent(ev('T', { ctrlKey: true, shiftKey: true })), 'C-S-t');
  assert.equal(sigFromEvent(ev('ArrowLeft', { ctrlKey: true, shiftKey: true })), 'C-S-ArrowLeft');
  assert.equal(sigFromEvent(ev(' ', { shiftKey: true })), 'S-Space');
  assert.equal(sigFromEvent(ev('Control', { ctrlKey: true })), null);
  assert.equal(sigFromEvent(ev('1', { metaKey: true })), 'M-1');
  assert.equal(sigFromEvent(ev('/', { ctrlKey: true })), 'C-/');
  assert.equal(prettySig('C-S-ArrowLeft'), 'Ctrl + Shift + ←');
  assert.equal(prettySig('C-c'), 'Ctrl + C');
});

test('mistakes are named', () => {
  assert.equal(classify('{', 'u', 'SYM').cls, 'layer-miss');
  assert.equal(classify('{', '}', 'SYM').cls, 'pair');
  assert.equal(classify('(', '#', 'SYM').cls, 'neighbour');
  assert.equal(classify('{', 'PageDown', 'SYM').cls, 'wrong-layer');
  assert.equal(classify('ArrowLeft', 'ArrowDown', 'NAV').cls, 'direction');
  assert.equal(classify('ArrowLeft', 'h', 'NAV').cls, 'layer-miss');
  assert.equal(classify('C-c', 'c', 'BASE').cls, 'mod-missing');
  assert.equal(classify('C-c', 'k', 'BASE').cls, 'mod-as-letter');
  assert.equal(classify('C-ArrowRight', 'ArrowRight', 'NAV').cls, 'mod-missing');
  assert.equal(classify('a', 'C-a').cls, 'letter-as-mod');
  assert.equal(classify('d', 'C-a').cls, 'letter-as-mod');
  assert.equal(classify('a', 'A').cls, 'shift-slip');
  assert.equal(classify('7', 'u', 'NUM').cls, 'layer-miss');
  assert.equal(classify('ArrowUp', 'h', 'NAV').cls, 'layer-miss', 'a letter from a key the layer replaces');
  assert.equal(classify('{', 'j', 'SYM').cls, 'layer-miss');
  assert.equal(classify('ArrowUp', '1', 'NAV').cls, 'other', 'the number row is not replaced by NAV');
  assert.equal(classify('C-S-t', 'C-t', 'BASE').cls, 'mod-missing');
  assert.equal(classify('(', '9', 'SYM').cls, 'other');
  assert.equal(classify('{', '[', 'SYM').cls, 'other');
});
