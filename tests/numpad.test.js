// The number-entry drill's pure parts: generators, digit weighting, tiers, KPH.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DIGITS, NUM_CHARS, TIERS, GENERATORS, digitWeights, pickDigit, pickByDigits, makeEntry, nextTier, kph, fmtInt, isLetter,
} from '../src/drills/numpad.js';
import { rng } from '../src/model.js';
import { itemById } from '../src/items.js';
import { bestPath } from '../src/resolve.js';
import { classify } from '../src/diagnose.js';

const SHAPES = {
  integer: /^[1-9]\d{2,5}$/,
  price: /^[1-9]\d{0,3}\.\d\d$/,
  negative: /^-([1-9]\d{1,4}|[1-9]\d{0,3}\.\d\d)$/,
  rate: /^0\.[01]\d{3}$/,
  thousands: /^[1-9]\d{0,2}(,\d{3}){1,2}$/,
  date: /^20(1[5-9]|2\d|3[01])-(0[1-9]|1[0-2])-(0[1-9]|1\d|2[0-8])$/,
  time: /^([01]\d|2[0-3]):[0-5]\d$/,
  formula: /^=(\d+(\.\d)?)([-+*/]\d+(\.\d)?){1,2}$/,
};

test('every kind of entry has a plausible shape, over many seeds', () => {
  const rand = rng(7);
  const w = digitWeights({});
  for (const [kind, gen] of Object.entries(GENERATORS)) {
    for (let i = 0; i < 400; i++) {
      const s = gen(rand, w);
      assert.match(s, SHAPES[kind], `${kind}: ${s}`);
    }
  }
});

test('formulas never start a term with 0 and contain only NUM characters', () => {
  const rand = rng(3);
  for (let i = 0; i < 400; i++) {
    const s = GENERATORS.formula(rand, {});
    for (const term of s.slice(1).split(/[-+*/]/)) assert.notEqual(term[0], '0', s);
  }
});

test('every character of every entry is on the NUM layer and has an item', () => {
  const rand = rng(11);
  for (let i = 0; i < 600; i++) {
    const { text } = makeEntry(rand, {}, 2);
    for (const ch of text) {
      assert.ok(NUM_CHARS.has(ch), `${ch} in ${text}`);
      assert.ok(itemById('num:' + ch), `item num:${ch}`);
      assert.equal(bestPath(ch, 'NUM')?.layer, 'NUM', `${ch} routes on NUM`);
    }
  }
});

test('tier 0 is integers only; tier 1 adds decimals and signs; tier 2 has every kind', () => {
  const rand = rng(5);
  const kinds = [new Set(), new Set(), new Set()];
  for (let t = 0; t < 3; t++) for (let i = 0; i < 500; i++) kinds[t].add(makeEntry(rand, {}, t).kind);
  assert.deepEqual([...kinds[0]], ['integer']);
  assert.deepEqual([...kinds[1]].sort(), ['integer', 'negative', 'price']);
  assert.deepEqual([...kinds[2]].sort(), Object.keys(GENERATORS).sort());
  assert.equal(TIERS.length, 3);
});

test('digitWeights: mean digit is 1, spread clamped, empty input is flat', () => {
  const flat = digitWeights({});
  for (const d of DIGITS) assert.equal(flat[d], 1);
  const p = Object.fromEntries(DIGITS.map((d) => [d, 1]));
  p['7'] = 100;
  p['0'] = 0;
  const w = digitWeights(p);
  assert.equal(w['7'], 3);
  assert.equal(w['0'], 0.4);
  for (const d of DIGITS) assert.ok(w[d] >= 0.4 && w[d] <= 3);
});

test('weak digits come up more often, but every digit still appears', () => {
  const rand = rng(21);
  const p = Object.fromEntries(DIGITS.map((d) => [d, 1]));
  p['8'] = 6;
  const w = digitWeights(p);
  const count = Object.fromEntries(DIGITS.map((d) => [d, 0]));
  for (let i = 0; i < 20000; i++) count[pickDigit(rand, w)]++;
  for (const d of DIGITS) assert.ok(count[d] > 500, `${d} appears (${count[d]})`);
  for (const d of DIGITS) if (d !== '8') assert.ok(count['8'] > 2 * count[d], `8 (${count['8']}) beats ${d} (${count[d]})`);
});

test('pickDigit nonzero never gives 0; pickByDigits leans to weighted digits', () => {
  const rand = rng(2);
  for (let i = 0; i < 2000; i++) assert.notEqual(pickDigit(rand, {}, { nonzero: true }), '0');
  const w = { 3: 3, 0: 0.4 };
  let threes = 0;
  for (let i = 0; i < 4000; i++) if (pickByDigits(rand, w, ['03', '30', '33', '00']) === '33') threes++;
  assert.ok(threes > 4000 * 0.7, `33 picked ${threes} times`);
});

test('nextTier rises only after six accurate entries at the current tier', () => {
  const ok = (tier) => ({ tier, clean: 9, positions: 10 });
  const bad = (tier) => ({ tier, clean: 7, positions: 10 });
  assert.equal(nextTier(0, Array(5).fill(ok(0))), 0);
  assert.equal(nextTier(0, Array(6).fill(ok(0))), 1);
  assert.equal(nextTier(0, [...Array(5).fill(ok(0)), bad(0)]), 0); // 52/60 = 0.87
  assert.equal(nextTier(1, [...Array(3).fill(ok(0)), ...Array(3).fill(ok(1))]), 1); // too few at tier 1
  assert.equal(nextTier(2, Array(10).fill(ok(2))), 2); // top tier stays
});

test('kph and its formatting', () => {
  assert.equal(kph(115, 60000), 6900);
  assert.equal(kph(10, 0), null);
  assert.equal(fmtInt(6900), '6,900');
  assert.equal(fmtInt(null), '–');
});

test('a letter where a digit was wanted is the layer-not-held slip', () => {
  const sevenOn = bestPath('7', 'NUM');
  assert.equal(sevenOn.layer, 'NUM');
  assert.ok(isLetter('u') && !isLetter('7'));
  assert.equal(classify('7', 'u', 'NUM').cls, 'layer-miss');
  assert.equal(classify('0', 'h', 'NUM').cls, 'layer-miss');
});
