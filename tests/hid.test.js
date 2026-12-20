import test from 'node:test';
import assert from 'node:assert/strict';
import { matrixToKey, keyToLed } from '../src/hid.js';
import { KEYS, keyName } from '../src/layout.js';

// Every matrix position the firmware has (research/03, section 6), in QMK's LAYOUT order:
// seven left then seven right keys per row; the right half's column 0 is its inner column.
const LAYOUT_ORDER = [];
for (let r = 0; r < 3; r++) {
  for (let c = 0; c < 7; c++) LAYOUT_ORDER.push([r, c]);
  for (let c = 0; c < 7; c++) LAYOUT_ORDER.push([r + 6, c]);
}
for (let c = 0; c < 6; c++) LAYOUT_ORDER.push([3, c]);
for (let c = 1; c < 7; c++) LAYOUT_ORDER.push([9, c]);
for (let c = 0; c < 5; c++) LAYOUT_ORDER.push([4, c]);
LAYOUT_ORDER.push([5, 3], [11, 3]);
for (let c = 2; c < 7; c++) LAYOUT_ORDER.push([10, c]);
LAYOUT_ORDER.push([5, 0], [5, 1], [5, 2], [11, 4], [11, 5], [11, 6]);

// The firmware's LED index for each LAYOUT position, copied from the digest.
const LED = [
  0, 5, 10, 15, 20, 25, 29, 65, 61, 56, 51, 46, 41, 36,
  1, 6, 11, 16, 21, 26, 30, 66, 62, 57, 52, 47, 42, 37,
  2, 7, 12, 17, 22, 27, 31, 67, 63, 58, 53, 48, 43, 38,
  3, 8, 13, 18, 23, 28, 64, 59, 54, 49, 44, 39,
  4, 9, 14, 19, 24, 35, 71, 60, 55, 50, 45, 40,
  32, 33, 34, 70, 69, 68,
];

test('the 72 matrix positions map one-to-one onto the 72 keys', () => {
  assert.equal(LAYOUT_ORDER.length, 72);
  const seen = new Set(LAYOUT_ORDER.map(([r, c]) => matrixToKey(r, c)));
  assert.equal(seen.size, 72);
  assert.ok([...seen].every((k) => k >= 0 && k < 72));
});

test('positions that have no key are rejected', () => {
  for (const [r, c] of [[3, 6], [4, 5], [4, 6], [9, 0], [10, 0], [10, 1], [5, 4], [11, 2], [12, 0], [0, 7], [-1, 0]]) {
    assert.equal(matrixToKey(r, c), -1, `row ${r} col ${c}`);
  }
});

test('letters land where the layout says', () => {
  const at = (r, c) => keyName(matrixToKey(r, c));
  assert.equal(at(2, 1), 'A');
  assert.equal(at(2, 4), 'F');
  assert.equal(at(8, 2), 'J');   // right half: column 0 is the inner column ("_"), then H, J
  assert.equal(at(8, 1), 'H');
  assert.equal(at(8, 5), ';');
  assert.equal(at(1, 1), 'Q');
  assert.equal(at(7, 5), 'P');
  assert.equal(at(9, 1), 'N');
  assert.equal(at(3, 5), 'B');
  assert.equal(at(5, 0), 'Space');
  assert.equal(at(11, 6), 'Enter');
  assert.equal(at(11, 5), 'Tab');
  assert.equal(at(5, 1), 'Bksp');
  assert.equal(at(5, 3), 'Menu');
  assert.equal(at(11, 3), 'Esc');
  // a matrix position and its mirror are mirror keys
  for (let r = 0; r < 5; r++) {
    const n = [7, 7, 7, 6, 5][r];
    for (let c = 0; c < n; c++) {
      const left = matrixToKey(r, c);
      const right = matrixToKey(r + 6, 6 - c);
      assert.equal(KEYS[left].mirror, right, `row ${r} col ${c}`);
    }
  }
});

test('the LED index of every key matches the firmware table', () => {
  LAYOUT_ORDER.forEach(([r, c], i) => {
    assert.equal(keyToLed(matrixToKey(r, c)), LED[i], `row ${r} col ${c}`);
  });
  assert.equal(new Set(KEYS.map((k) => keyToLed(k.index))).size, 72);
  assert.ok(KEYS.every((k) => keyToLed(k.index) >= 0 && keyToLed(k.index) < 72), 'never an index the firmware does not have');
});
