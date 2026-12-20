import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { APP_DECKS } from '../src/content/appdecks.js';
import { DECKS } from '../src/items.js';
import { parseSig, sig, SHIFT_PAIRS } from '../src/layout.js';
import { bestPath } from '../src/resolve.js';
import { sigFromEvent } from '../src/signature.js';
import { CLASS_TARGET } from '../src/model.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ITEMS = APP_DECKS.flatMap((d) => d.items);
const find = (deck, prompt) => APP_DECKS.find((d) => d.id === deck).items.find((it) => it.prompt === prompt);

// The KeyboardEvent a US-layout browser sends for a signature (Shift is implied for shifted
// characters and capitals, explicit for named keys).
const SHIFTED = new Set(Object.values(SHIFT_PAIRS));
function eventFor(s) {
  const { key, mods } = parseSig(s);
  const has = (m) => mods.includes(m);
  const printing = [...key].length === 1;
  return {
    key: key === 'Space' ? ' ' : key,
    ctrlKey: has('Control'), altKey: has('Alt'), metaKey: has('Meta'),
    shiftKey: has('Shift') || (printing && (/[A-Z]/.test(key) || SHIFTED.has(key))),
  };
}

test('the generated file matches the tool and the research JSON', () => {
  const out = execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['tools/make_appdecks.py', '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(out, /up to date/);
});

test('every source deck is there, with the deck fields the app expects', () => {
  assert.equal(APP_DECKS.length, 21);
  for (const d of APP_DECKS) {
    assert.match(d.id, /^app-[a-z-]+$/);
    assert.ok(['any', 'linux', 'windows'].includes(d.os), d.id);
    assert.equal(d.layer, 'BASE');
    assert.equal(d.stage, 6);
    assert.equal(d.group, 'apps');
    assert.ok(d.title && d.app && d.blurb, d.id);
    assert.ok(d.items.length > 0, d.id);
  }
  assert.ok(ITEMS.length >= 300, `only ${ITEMS.length} items kept`);
});

test('ids are unique, stable in shape, and do not collide with the core decks', () => {
  const ids = ITEMS.map((it) => it.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const it of ITEMS) assert.match(it.id, new RegExp(`^${it.deck}:\\d+-[a-z0-9-]+$`));
  const core = DECKS.filter((d) => !d.id.startsWith('app-')).flatMap((d) => d.items.map((x) => x.id));
  for (const id of core) assert.ok(!ids.includes(id));
});

test('every step can be produced on the layout and round-trips', () => {
  for (const it of ITEMS) {
    assert.ok(it.steps.length > 0, it.id);
    assert.equal(it.sig, it.steps[0], it.id);
    for (const s of it.steps) {
      assert.ok(bestPath(s), `${it.id}: ${s} is not on this layout`);
      const { key, mods } = parseSig(s);
      assert.equal(sig(key, mods), s, `${it.id}: ${s} does not round-trip`);
      assert.equal(sigFromEvent(eventFor(s)), s, `${it.id}: the browser would report ${s} differently`);
    }
  }
});

test('item fields are well formed', () => {
  for (const it of ITEMS) {
    assert.equal(it.layer, null);
    assert.ok(CLASS_TARGET[it.cls], `${it.id}: class ${it.cls}`);
    assert.notEqual(it.cls, 'letter', 'letter would feed the baseline');
    assert.ok([8, 5, 2].includes(it.weight));
    assert.ok(['page', 'fullscreen', 'os'].includes(it.needs));
    assert.deepEqual(it.modes, ['rx']);
    assert.ok(it.prompt.length <= 48, it.prompt);
    assert.ok(it.sub && it.name && it.source);
    if (it.steps.length > 1) assert.match(it.sub, / then /);
  }
});

test('within a deck: heavier items first, then source order; no two items ask the same', () => {
  for (const d of APP_DECKS) {
    const order = d.items.map((it) => [-it.weight, Number(it.id.split(':')[1].split('-')[0])]);
    const sorted = [...order].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    assert.deepEqual(order, sorted, d.id);
    const prompts = d.items.map((it) => it.prompt);
    assert.equal(new Set(prompts).size, prompts.length, d.id);
  }
});

test('the source spellings become the right signatures', () => {
  assert.deepEqual(find('app-vim-motions', 'File bottom').steps, ['G']);
  assert.deepEqual(find('app-vim-motions', 'File top').steps, ['g', 'g']);
  assert.deepEqual(find('app-vim-motions', 'Change inside parens').steps, ['c', 'i', '(']);
  assert.deepEqual(find('app-vim-motions', 'Half page down').steps, ['C-d']);
  assert.deepEqual(find('app-jupyter-command', 'Insert cell above').steps, ['a']); // a key cap, not a capital
  assert.deepEqual(find('app-jupyter-command', 'Merge selected cells').steps, ['M']);
  assert.deepEqual(find('app-lazyvim-leader', 'Find files').steps, ['Space', 'Space']);
  assert.deepEqual(find('app-lazyvim-direct', 'Previous buffer').steps, ['H']);
  assert.deepEqual(find('app-readline', 'Undo').steps, ['C-_']);
  assert.deepEqual(find('app-jupyter-edit', 'Split cell at cursor').steps, ['C-_']);
  assert.deepEqual(find('app-ptyxis', 'Zoom in').steps, ['C-+']);
  assert.deepEqual(find('app-vscode-edit-linux', 'Jump to matching bracket').steps, ['C-|']);
  assert.deepEqual(find('app-vscode-edit-linux', 'Go back').steps, ['C-A--']);
  assert.deepEqual(find('app-gnome-windows', 'Move window to workspace right').steps, ['S-M-PageDown']);
  assert.deepEqual(find('app-gnome-capture', 'Start/stop screencast').steps, ['C-A-S-r']);
  assert.deepEqual(find('app-excel-ribbon', 'Autofit column width').steps, ['A-h', 'o', 'i']);
  assert.deepEqual(find('app-excel-nav', 'Select row').steps, ['S-Space']);
});

test('what the page can see', () => {
  for (const d of APP_DECKS.filter((x) => x.app === 'GNOME Shell' || x.app === 'Windows shell')) {
    for (const it of d.items) assert.equal(it.needs, 'os', it.id);
  }
  assert.equal(find('app-browser-tabs', 'Close tab').needs, 'fullscreen');
  assert.equal(find('app-browser-tabs', 'Next tab').needs, 'fullscreen');
  assert.equal(find('app-browser-tabs', 'Full screen').needs, 'os'); // F11 never reaches a page
  assert.equal(find('app-browser-find', 'Find in page').needs, 'page');
  assert.equal(find('app-vscode-nav', 'Command palette').needs, 'page');
  assert.equal(find('app-excel-edit', 'Format Cells').needs, 'fullscreen');
  for (const it of ITEMS) if (it.steps.some((s) => /(^|-)M-/.test(s))) assert.equal(it.needs, 'os', it.id);
});

test('sequences take the class of their hardest step', () => {
  assert.equal(find('app-vim-motions', 'Change inside parens').cls, 'layer'); // ( is on SYM
  assert.equal(find('app-vim-motions', 'Delete line').cls, 'punct');
  assert.equal(find('app-excel-ribbon', 'Autofit column width').cls, 'chord');
});
