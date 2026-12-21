// src/layout.js against the same layout written out in layout/wallpapers/make_wallpapers.py
// (which was written from the compiled Oryx layout). A change to one without the other fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { KEYS, BINDINGS, LAYERS, BOARD_LAYERS, LAYER_HOLD, legendOf } from '../src/layout.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const wallpaper = path.resolve(here, '../layout/wallpapers/make_wallpapers.py');
const tool = path.resolve(here, '../tools/extract_wallpaper_layout.py');
const PYTHON = process.platform === 'win32' ? 'python' : 'python3';
const run = existsSync(wallpaper) ? spawnSync(PYTHON, [tool, wallpaper], { encoding: 'utf8' }) : null;
const py = run && run.status === 0 ? JSON.parse(run.stdout) : null;
// Skipped only when the wallpaper script itself is absent. If it is there and Python is not,
// the check must fail, not pass silently.
const skip = existsSync(wallpaper) ? false : 'layout/wallpapers/make_wallpapers.py is not in this checkout';
if (!skip && !py) {
  test('Python is needed to compare src/layout.js with the wallpaper script', () => {
    assert.fail(`could not run ${PYTHON} ${path.relative(process.cwd(), tool)}: ${run?.error?.message ?? run?.stderr ?? 'no output'}`);
  });
}

// The two files word their legends differently; compare on a common spelling.
const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').replace(/−/g, '-').trim();
const SAME = new Map([
  ['prev tab', 'previous tab'], ['alt tab', 'switch app'], ['close window', 'close window'], ['task view', 'task view'],
  ['desk ←', 'desktop left'], ['desk →', 'desktop right'], ['window ← screen', 'window to left screen'], ['window screen →', 'window to right screen'],
  ['snap ←', 'snap left'], ['snap →', 'snap right'], ['max ↑', 'maximise'], ['restore ↓', 'restore'],
  ['app 1', 'app 1'], ['lock', 'lock screen'], ['left click', 'left click'],
]);
const same = (a, b) => norm(a) === norm(b) || SAME.get(norm(a)) === norm(b);

test('BASE: all 72 taps agree with the wallpaper script', { skip: skip || !py }, () => {
  assert.equal(py.BASE.length, 72);
  KEYS.forEach((k, i) => {
    const ours = legendOf(BINDINGS.BASE[i]);
    assert.ok(same(py.BASE[i], ours), `key ${i}: wallpaper "${py.BASE[i]}", layout.js "${ours}"`);
  });
});

test('BASE: every hold (home-row mods and layer thumbs) agrees', { skip: skip || !py }, () => {
  const ours = {};
  BINDINGS.BASE.forEach((em, i) => { if (em?.type === 'taphold') ours[i] = legendOf(em.hold); });
  assert.deepEqual(Object.keys(ours).sort(), Object.keys(py.BASE_HOLDS).sort());
  for (const [i, [label]] of Object.entries(py.BASE_HOLDS)) assert.ok(same(label, ours[i]), `key ${i}: ${label} vs ${ours[i]}`);
});

test('every upper layer: the same keys are bound, to the same things, held by the same thumb', { skip: skip || !py }, () => {
  for (const [layer, spec] of Object.entries(py.LAYERS)) {
    assert.equal(LAYER_HOLD[layer], spec.hold, `${layer} hold key`);
    const ours = BINDINGS[layer];
    const oursKeys = ours.map((em, i) => (em ? i : null)).filter((i) => i != null).map(String).sort();
    assert.deepEqual(oursKeys, Object.keys(spec.keys).sort(), `${layer}: which keys are bound`);
    for (const [i, label] of Object.entries(spec.keys)) {
      const mine = legendOf(ours[i]);
      assert.ok(same(label, mine), `${layer} key ${i}: wallpaper "${label.replace('\n', ' ')}", layout.js "${mine.replace('\n', ' ')}"`);
    }
  }
});

test('BOARD_LAYERS is the same layers as LAYERS, in the keyboard\'s order, base layer first', () => {
  assert.deepEqual([...BOARD_LAYERS].sort(), [...LAYERS].sort());
  assert.equal(new Set(BOARD_LAYERS).size, BOARD_LAYERS.length);
  assert.equal(BOARD_LAYERS[0], LAYERS[0], 'the keyboard starts on layer 0');
});
