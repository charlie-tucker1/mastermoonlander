// Tests for behaviour added while integrating the drills.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bestPath, describePath, resolve } from '../src/resolve.js';
import { classify, ERROR_CLASSES, advise } from '../src/diagnose.js';
import { newState, targetMs, recordBaseline } from '../src/model.js';
import { itemById, available, DECKS, ALL_ITEMS } from '../src/items.js';
import '../src/drills/all.js';

test('mouse keys have routes on the MOUSE layer', () => {
  assert.equal(describePath(bestPath('~btn-left')), 'hold Menu, tap F');
  assert.equal(describePath(bestPath('~btn-right')), 'hold Menu, tap D');
  assert.equal(describePath(bestPath('~move-left')), 'hold Menu, tap H');
  assert.equal(describePath(bestPath('~wheel-down', 'MOUSE')), 'hold Menu, tap M');
  assert.equal(describePath(bestPath('~wheel-down', 'NAV')), 'hold Space, tap M');
  assert.ok(resolve('~wheel').length >= 4, 'a bare kind lists every direction');
  assert.equal(bestPath('~nothing'), null);
});

test('Ctrl with a shifted symbol resolves to the base key plus Shift', () => {
  assert.equal(describePath(bestPath('C-~')), 'hold K + J, tap `');
  const p = bestPath('C-!');
  assert.ok(p && p.holds.some((h) => h.mod === 'Shift') && p.holds.some((h) => h.mod === 'Control'));
  assert.equal(describePath(bestPath('C-/')), 'hold D, tap /', 'an unshifted symbol is unchanged');
});

test('a thumb tap that fires its own layer is named', () => {
  assert.equal(classify('Space', 'ArrowDown').cls, 'thumb-roll');
  assert.equal(classify('Space', 'Home').cls, 'thumb-roll');
  assert.equal(classify('Enter', '(').cls, 'thumb-roll');
  assert.equal(classify('Enter', '{').cls, 'thumb-roll');
  assert.equal(classify('Backspace', '4').cls, 'thumb-roll');
  assert.equal(classify('Space', 'x').cls, 'other');
  assert.equal(classify('Enter', 'ArrowDown').cls, 'other', 'Enter holds SYM, not NAV');
  for (const cls of ['thumb-roll', 'thumb-missed', 'wrong-button', 'off-target']) assert.ok(ERROR_CLASSES[cls]);
  assert.ok(advise({ 'thumb-roll': 4 }, 100).some((t) => t.cls === 'thumb-roll'));
  assert.equal(advise({ 'thumb-roll': 1 }, 400).length, 0, 'one in four hundred is not a pattern');
});

test('a sequence gets a longer target than a single key', () => {
  const s = newState();
  for (let i = 0; i < 12; i++) recordBaseline(s, 'rx', 500);
  for (let i = 0; i < 40; i++) recordBaseline(s, 'flow', 200);
  const one = { cls: 'punct' };
  const three = { cls: 'punct', steps: ['Space', 'f', 'f'] };
  assert.ok(Math.abs(targetMs(s, one, 'rx') - 550) < 2);
  assert.ok(Math.abs(targetMs(s, three, 'rx') - (550 + 2 * 250)) < 3);
});

test('items a browser cannot deliver are left out, and the link brings them back', () => {
  const f11 = itemById('fn:F11');
  assert.equal(f11.needs, 'hid');
  assert.equal(available(f11, { fullscreen: true, keyboardLock: true }), false, 'the fullscreen toggle never reaches a page');
  assert.equal(available(f11, { hid: true }), true);
  const snap = itemById('sys:M-ArrowLeft');
  assert.equal(available(snap, { keyboardLock: true }), true);
  assert.equal(available(snap, { keyboardLock: true, unseen: { 'M-ArrowLeft': '2026-12-21' } }), false);
  assert.equal(available(snap, { keyboardLock: true, hid: true, unseen: { 'M-ArrowLeft': '2026-12-21' } }), true);
  const tab = itemById('hrm:C-t');
  assert.equal(available(tab, {}), false);
  assert.equal(available(tab, { fullscreen: true }), false, 'fullscreen in a browser that keeps its tab shortcuts (Firefox)');
  assert.equal(available(tab, { fullscreen: true, canLock: true }), true);
});

test('application decks are registered and their items are part of the whole set', () => {
  const apps = DECKS.filter((d) => d.group === 'apps');
  assert.ok(apps.length >= 20);
  const ids = new Set(ALL_ITEMS.map((d) => d.id));
  for (const d of apps) for (const it of d.items) assert.ok(ids.has(it.id), it.id);
  assert.equal(ids.size, ALL_ITEMS.length, 'no duplicate ids after registration');
  assert.ok(apps.every((d) => d.items.every((it) => it.source)), 'every application item names its source');
});
