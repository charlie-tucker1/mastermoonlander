import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scanMisfires, createMisfireScanner, shortcutMisfire, recommend, NOTHING_TO_CHANGE, HRM_LETTERS,
  letterPresses, dwellStats, percentile, parseSequence, pickSequence, rollLine, keyLabel,
} from '../src/drills/mods.js';
import { MOD_WORDS, MOD_PHRASES, MOD_SEQUENCES } from '../src/content/modwords.js';
import { DECKS } from '../src/items.js';
import { rng } from '../src/model.js';

// Event-log builders in the shape the app hands to drills.
let clock = 0;
const down = (sig, key = sig === 'Space' ? ' ' : sig, dt = 120) => ({ type: 'key', phase: 'down', sig, key, repeat: false, t: (clock += dt) });
const up = (key, dt = 30) => ({ type: 'key', phase: 'up', sig: null, key, repeat: false, t: (clock += dt) });
const mod = (key, dt = 40) => ({ type: 'key', phase: 'down', sig: null, key, repeat: false, t: (clock += dt) });
const typed = (text) => [...text].map((c) => down(c === ' ' ? 'Space' : c, c));

test('the home-row mod keys are read from the layout', () => {
  assert.deepEqual(Object.keys(HRM_LETTERS).sort(), [';', 'a', 'd', 'f', 'j', 'k', 'l', 's']);
  assert.equal(HRM_LETTERS.d.mod, 'Control');
  assert.equal(HRM_LETTERS.k.mod, 'Control');
  assert.equal(HRM_LETTERS.f.mod, 'Shift');
  assert.equal(HRM_LETTERS[';'].mod, 'Meta');
  assert.equal(HRM_LETTERS.s.hand, 'L');
  assert.equal(keyLabel('d'), 'D (Ctrl)');
  assert.equal(keyLabel('Control?'), 'D or K (Ctrl)');
});

test('clean typing has no misfires', () => {
  assert.deepEqual(scanMisfires('dad asks a lad', typed('dad asks a lad')), []);
});

test('class A: Ctrl fires mid-word and the next letter arrives modified', () => {
  // "salad": the d is held, so the page gets Control down, then a modified next key
  const ev = [...typed('sala'), mod('Control'), down('C-x', 'x'), up('Control'), ...typed('d')];
  const m = scanMisfires('salad', ev);
  assert.equal(m.length, 1);
  assert.equal(m[0].cls, 'A');
  assert.equal(m[0].key, 'd');
  assert.equal(m[0].mod, 'Control');
  assert.equal(m[0].pos, 4);
});

test('class A: Shift fires and an upper-case letter arrives where lower case was expected', () => {
  // "fo": f held as Shift while o is tapped -> the f is missing and "O" arrives
  const ev = [mod('Shift'), down('O', 'O'), up('Shift'), ...typed('fo')];
  const m = scanMisfires('fo', ev);
  assert.equal(m.length, 1);
  assert.deepEqual([m[0].cls, m[0].key, m[0].mod], ['A', 'f', 'Shift']);
});

test('one hold that spoils several letters counts once', () => {
  const ev = [...typed('as'), mod('Control'), down('C-k', 'k'), down('C-s', 's'), up('Control'), ...typed('ks')];
  const m = scanMisfires('asks', ev);
  assert.equal(m.length, 1);
  assert.equal(m[0].key, 'k'); // the expected letter at that position is k (Ctrl)
});

test('a modified letter with no modifier key-down seen still counts, attributed by the modifier', () => {
  const m = scanMisfires('ask', [...typed('as'), down('A-k', 'k')]);
  assert.equal(m.length, 1);
  assert.equal(m[0].cls, 'A');
  assert.equal(m[0].key, 's'); // Alt: S just before, not the k at the cursor
});

test('attribution falls back to the modifier pair when no expected letter matches', () => {
  const m = scanMisfires('go', [...typed('g'), mod('Meta'), down('M-o', 'o')]);
  assert.equal(m[0].key, 'Meta?');
});

test('class B: a lone modifier press and release with no letter', () => {
  const ev = [...typed('fla'), mod('Control', 300), up('Control', 20), ...typed('sk')];
  const m = scanMisfires('flask', ev);
  // a lone Ctrl is still a misfire; neither s (Alt) nor a (Win) gives Ctrl, so it is put on D or K
  assert.deepEqual([m.length, m[0].cls, m[0].key], [1, 'B', 'Control?']);
  const m2 = scanMisfires('flask', [...typed('fla'), mod('Alt', 300), up('Alt', 20), ...typed('sk')]);
  assert.equal(m2.length, 1);
  assert.deepEqual([m2[0].cls, m2[0].key], ['B', 's']);
});

test('class B: focus lost while A is the letter at hand', () => {
  const m = scanMisfires('salad', [...typed('s'), { type: 'focus', on: false, t: (clock += 400) }]);
  assert.deepEqual([m.length, m[0].cls, m[0].key], [1, 'B', 'a']);
  assert.equal(scanMisfires('kid', [...typed('k'), { type: 'focus', on: false, t: (clock += 400) }]).length, 0);
});

test('class E: Space rolled into the next letter gives a NAV key', () => {
  const m = scanMisfires('ask dad', [...typed('ask'), down('ArrowDown', 'ArrowDown'), ...typed(' dad')]);
  assert.deepEqual([m.length, m[0].cls, m[0].key], [1, 'E', 'Space']);
});

test('class H: a modifier held over from the previous shortcut', () => {
  const ev = [down('C-x', 'x'), up('Control')];
  const m = scanMisfires('x', ev, { held: ['Control'] });
  assert.deepEqual([m.length, m[0].cls], [1, 'H']);
  // the same modifier released with no letter is not a lone-modifier misfire when carried
  assert.equal(scanMisfires('x', [up('Control'), ...typed('x')], { held: ['Control'] }).length, 0);
});

test('ordinary typos are not misfires and do not move the cursor', () => {
  const s = createMisfireScanner('lad');
  s.push(down('l'));
  s.push(down('s'));
  assert.equal(s.pos, 1);
  s.push(down('a'));
  assert.equal(s.pos, 2);
  assert.equal(s.misfires.length, 0);
});

test('repeats are ignored', () => {
  const ev = [...typed('a'), { ...down('C-s', 's'), repeat: true }];
  assert.equal(scanMisfires('as', ev).length, 0);
});

test('shortcut misfires: same hand, tap flow, roll, and not a misfire', () => {
  // Ctrl+S is taught as hold K, tap S (opposite hands)
  assert.deepEqual(shortcutMisfire('C-s', 'k', { gapMs: 400 }), { cls: 'R', key: 'k', mod: 'Control' });
  assert.deepEqual(shortcutMisfire('C-s', 'k', { gapMs: 90 }), { cls: 'D', key: 'k', mod: 'Control' });
  assert.equal(shortcutMisfire('C-s', 'k', { gapMs: null }).cls, 'R');
  // D held for Ctrl+S: D and S are both on the left hand, so chordal hold makes it a letter
  assert.equal(shortcutMisfire('C-s', 'd', { gapMs: 400 }).cls, 'C');
  // a key that does not give the wanted modifier is not a home-row misfire
  assert.equal(shortcutMisfire('C-s', 'j'), null);
  assert.equal(shortcutMisfire('C-s', 's'), null);
  assert.equal(shortcutMisfire('C-s', 'x'), null);
  // a thumb tap key is never "same hand": F + Space is not class C
  assert.notEqual(shortcutMisfire('S-Space', 'f', { gapMs: 500 }).cls, 'C');
});

test('recommend: nothing below three of a kind on one key', () => {
  assert.equal(recommend({}), null);
  assert.equal(recommend({ d: { A: 2, R: 2 }, k: { A: 2 } }), null);
  assert.ok(NOTHING_TO_CHANGE.includes('nothing needs changing'));
});

test('recommend: three letters-into-shortcuts on one key raises tap flow', () => {
  const r = recommend({ d: { A: 3 }, k: { R: 1 } });
  assert.equal(r.key, 'd');
  assert.equal(r.cls, 'A');
  assert.match(r.text, /Raise Tap flow from 100 to 150 ms/);
  assert.match(r.text, /Oryx/);
});

test('recommend: shortcuts as letters says opposite hand, a beat longer, then 250 to 220', () => {
  const r = recommend({ k: { R: 4 } });
  assert.match(r.text, /opposite hand and hold a beat longer/);
  assert.match(r.text, /250 to 220 ms/);
});

test('recommend: one only, the most frequent, and never hold on other key press', () => {
  const r = recommend({ d: { A: 3 }, k: { R: 5 }, s: { B: 4 } });
  assert.equal(r.key, 'k');
  for (const t of [{ a: { A: 3 } }, { a: { B: 3 } }, { a: { C: 3 } }, { a: { D: 3 } }, { a: { R: 3 } }, { Space: { E: 3 } }, { a: { H: 3 } }]) {
    const x = recommend(t);
    assert.ok(x && x.text.length > 20);
    assert.doesNotMatch(x.text, /other key press/i);
  }
  // ties go to the class that does the most harm (A before R)
  assert.equal(recommend({ d: { R: 3, A: 3 } }).cls, 'A');
});

test('hold times from the keyboard link', () => {
  const D = HRM_LETTERS.d.index;
  const K = HRM_LETTERS.k.index;
  const OTHER = 0;
  const hid = [
    { kind: 'down', key: D, t: 0 }, { kind: 'up', key: D, t: 90 },              // d tapped, 90 ms
    { kind: 'down', key: D, t: 200 }, { kind: 'down', key: OTHER, t: 260 },    // d held over the next key
    { kind: 'up', key: D, t: 300 }, { kind: 'up', key: OTHER, t: 320 },
    { kind: 'down', key: K, t: 400 }, { kind: 'up', key: K, t: 700 },         // k held as Ctrl: no k arrived
  ];
  const page = [{ sig: 'd', t: 92 }, { sig: 'd', t: 301 }, { sig: 'x', t: 302 }];
  const p = letterPresses(hid, page);
  assert.equal(p.length, 2);
  assert.deepEqual(p.map((x) => x.dwell), [90, 100]);
  assert.deepEqual(p.map((x) => x.overlap), [0, 40]);
  const st = dwellStats(p);
  assert.equal(st.d.n, 2);
  assert.equal(st.d.median, 95);
  assert.equal(st.d.p95, 100);
  assert.equal(st.d.term, 250);
  assert.equal(st.d.overlapped, 1);
  assert.equal(st.k, undefined);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10);
  assert.equal(percentile([], 95), null);
});

test('the word lists: size, alphabet, home-row share', () => {
  const share = (w) => { const l = w.replace(/ /g, ''); return [...l].filter((c) => 'asdfjkl'.includes(c)).length / l.length; };
  assert.ok(MOD_WORDS.length >= 250, `${MOD_WORDS.length} words`);
  assert.ok(MOD_PHRASES.length >= 60, `${MOD_PHRASES.length} phrases`);
  assert.equal(new Set(MOD_WORDS).size, MOD_WORDS.length, 'no duplicate words');
  for (const w of MOD_WORDS) {
    assert.match(w, /^[a-z]+$/);
    assert.ok(share(w) >= 0.5, w);
  }
  for (const p of MOD_PHRASES) {
    assert.match(p, /^[a-z]+( [a-z]+)+$/);
    assert.ok(share(p) >= 0.45, p);
  }
});

test('every written sequence uses hrm shortcuts and plain typed text', () => {
  const hrm = new Set(DECKS.find((d) => d.id === 'hrm').items.map((d) => d.sig));
  for (const { seq, what } of MOD_SEQUENCES) {
    assert.ok(what);
    const steps = parseSequence(seq);
    assert.ok(steps.some((s) => s.kind === 'chord'), seq);
    for (const s of steps) {
      if (s.kind === 'chord') assert.ok(hrm.has(s.sig), `${seq}: ${s.sig}`);
      else assert.match(s.text, /^[a-z ]+$/, seq);
    }
  }
  assert.deepEqual(parseSequence('total{C-s}'), [{ kind: 'text', text: 'total' }, { kind: 'chord', sig: 'C-s' }]);
  assert.deepEqual(parseSequence('{C-a}{C-c}x').map((s) => s.sig ?? s.text), ['C-a', 'C-c', 'x']);
});

test('pickSequence uses only the shortcuts it is given', () => {
  const rand = rng(7);
  const defs = DECKS.find((d) => d.id === 'hrm').items.filter((d) => ['C-s', 'C-z'].includes(d.sig));
  for (let i = 0; i < 200; i++) {
    const p = pickSequence({ rand, defs });
    for (const s of p.steps) if (s.kind === 'chord') assert.ok(['C-s', 'C-z'].includes(s.sig), p.seq);
    assert.ok(p.what);
  }
});

test('rollLine gives a lower-case line of about the asked length', () => {
  const rand = rng(3);
  for (let i = 0; i < 50; i++) {
    const l = rollLine(rand, 38);
    assert.match(l, /^[a-z ]+$/);
    assert.ok(l.length >= 38 && l.length < 80, l);
  }
});
