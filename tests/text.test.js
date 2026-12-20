// The typing-in-context drill: corpora, line choice, symbol runs and thumb-slip naming.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PYTHON, CPP, PROSE, FRAGMENTS } from '../src/content/snippets.js';
import {
  expectedSig, charItem, lineScore, chooseLine, focusItems, symbolRun, fillFragment,
  classifyThumb, pickCorpus, wpmOf, makeLinePlanner,
} from '../src/drills/text.js';
import { newState, rng, record } from '../src/model.js';
import { deckById, itemById } from '../src/items.js';

const NOW = Date.UTC(2026, 11, 20, 15);

test('corpora: sizes and line rules', () => {
  assert.ok(PYTHON.length >= 140, `Python ${PYTHON.length}`);
  assert.ok(CPP.length >= 90, `C++ ${CPP.length}`);
  assert.ok(PROSE.length >= 80, `prose ${PROSE.length}`);
  for (const [name, list] of [['py', PYTHON], ['cpp', CPP], ['prose', PROSE]]) {
    assert.equal(new Set(list).size, list.length, `${name}: duplicate lines`);
    for (const l of list) {
      assert.ok(l.length >= 25 && l.length <= 70, `${name} length ${l.length}: ${l}`);
      assert.match(l, /^[\x20-\x7e]+$/, `${name} not printable ASCII: ${l}`);
      assert.ok(!/^\s|\s$/.test(l), `${name} leading or trailing space: ${l}`);
      assert.ok(!l.includes('  '), `${name} double space: ${l}`);
    }
  }
});

test('every symbol and punctuation item can be drilled by a symbol run', () => {
  const defs = [...deckById('sym').items, ...deckById('punct').items];
  const plain = (t) => t.replace(/\$\$/g, '$').replace(/\$[a-zA-Z]/g, 'x');
  const have = new Set([...FRAGMENTS.py, ...FRAGMENTS.cpp].flatMap((t) => [...plain(t)]));
  for (const d of defs) assert.ok(have.has(d.sig), `no fragment contains ${d.sig}`);
});

test('every character in the corpora maps to an item or is a letter, digit or space', () => {
  for (const l of [...PYTHON, ...CPP, ...PROSE]) {
    for (const ch of l) {
      if (ch === ' ' || /[0-9]/.test(ch)) continue;
      assert.ok(charItem(ch), `no item for ${JSON.stringify(ch)} in ${l}`);
    }
  }
});

test('expectedSig and charItem', () => {
  assert.equal(expectedSig(' '), 'Space');
  assert.equal(expectedSig('{'), '{');
  assert.equal(charItem('(').id, 'sym:(');
  assert.equal(charItem(',').id, 'punct:,');
  assert.equal(charItem('A').id, 'caps:A');
  assert.equal(charItem('a').id, 'letters:a');
  assert.equal(charItem('7'), null, 'digits are not scored without the link');
  assert.equal(charItem('7', { linked: true, layer: 'NUM' }).id, 'num:7');
  assert.equal(charItem('7', { linked: true, layer: 'BASE' }), null);
});

test('lineScore favours lines full of weak items', () => {
  const st = newState();
  // Make the letters fluent so only symbols carry need.
  for (const d of deckById('letters').items) for (let i = 0; i < 20; i++) record(st, d, { ok: true, ms: 150, mode: 'flow' }, NOW);
  const sym = lineScore(st, 'x = f(a[0], {"k": b})', NOW);
  const prose = lineScore(st, 'the cat sat on the mat and then left', NOW);
  assert.ok(sym > prose, `${sym} > ${prose}`);
  assert.equal(lineScore(st, '', NOW), 0);
});

test('chooseLine picks from the top candidates and never repeats a used line', () => {
  const st = newState();
  const pool = ['aaaa aaaa aaaa aaaa aaaa aaaa', 'x = {"a": [1, 2], "b": (3, 4)}', 'df["a"] = df["b"] * 2 + 1', 'plain words here and there ok'];
  const used = new Set();
  const r = rng(3);
  const seen = new Set();
  for (let i = 0; i < pool.length; i++) {
    const l = chooseLine(st, pool, used, NOW, r, { top: 2 });
    assert.ok(!used.has(l));
    used.add(l);
    seen.add(l);
  }
  assert.equal(seen.size, pool.length);
  assert.equal(chooseLine(st, pool, used, NOW, r), null);
  // With top = 1 the single best line is always chosen.
  const best = chooseLine(st, pool, new Set(), NOW, rng(9), { top: 1 });
  const scores = pool.map((l) => lineScore(st, l, NOW));
  assert.equal(best, pool[scores.indexOf(Math.max(...scores))]);
});

test('focusItems ranks symbols by priority: a well-practised symbol drops out', () => {
  const st = newState();
  const first = focusItems(st, NOW, 3);
  assert.equal(first.length, 3);
  assert.ok(first.every((d) => d.deck === 'sym' || d.deck === 'punct'));
  const top = first[0];
  for (let i = 0; i < 40; i++) record(st, top, { ok: true, ms: 120, mode: 'flow' }, NOW);
  for (let i = 0; i < 40; i++) record(st, top, { ok: true, ms: 200, mode: 'rx' }, NOW);
  assert.ok(!focusItems(st, NOW, 3).some((d) => d.id === top.id));
});

test('symbol runs: deterministic, within length, contain the focus symbols', () => {
  for (const lang of ['py', 'cpp']) {
    for (let seed = 1; seed < 40; seed++) {
      const a = symbolRun(['(', ':', '"'], rng(seed), { lang });
      const b = symbolRun(['(', ':', '"'], rng(seed), { lang });
      assert.equal(a, b);
      assert.ok(a.length >= 25 && a.length <= 70, `${a.length}: ${a}`);
      assert.match(a, /^[\x20-\x7e]+$/);
      assert.ok(a.includes('(') && a.includes(':') && a.includes('"'), a);
    }
  }
  // Rare symbols still come out.
  const rare = symbolRun(['~', '^', '`'], rng(5), { lang: 'py' });
  assert.ok(rare.includes('~') && rare.includes('^') && rare.includes('`'), rare);
  // A symbol only the other language has a fragment for still appears.
  assert.ok(symbolRun(['?'], rng(2), { lang: 'cpp' }).includes('?'));
});

test('fillFragment fills slots and keeps literal dollars', () => {
  const s = fillFragment('f"$${$a:,.0f}" $a $b', rng(1));
  assert.match(s, /^f"\$\{(\w+):,\.0f\}" \1 \w+$/);
  const [, x, y] = s.match(/\} ?" (\w+) (\w+)/) ?? s.match(/" (\w+) (\w+)$/);
  assert.notEqual(x, y, 'two identifier slots get different names');
});

test('classifyThumb names the thumb slips', () => {
  assert.equal(classifyThumb('Space', 'ArrowDown', 'j').cls, 'thumb-roll');
  assert.equal(classifyThumb('Space', 'End', 'o').cls, 'thumb-roll');
  assert.equal(classifyThumb('Enter', '(', 'x').cls, 'thumb-roll');
  assert.equal(classifyThumb('Space', 'j', 'j').cls, 'thumb-missed');
  assert.equal(classifyThumb('Enter', 'd', 'd').cls, 'thumb-missed');
  // A comma has its own BASE key: if it is the next character, the Enter tap was simply missed.
  assert.equal(classifyThumb('Enter', ',', ',').cls, 'thumb-missed');
  assert.notEqual(classifyThumb('Space', 'q', 'a').cls, 'thumb-roll');
});

test('pickCorpus and wpmOf', () => {
  assert.equal(pickCorpus({ corpus: 'prose' }), 'prose');
  assert.equal(pickCorpus({ corpus: 'code', stage: 3 }), 'code');
  assert.equal(pickCorpus({ stage: 3 }), 'prose');
  assert.equal(pickCorpus({ stage: 2 }), 'code');
  assert.equal(pickCorpus({}), 'code');
  assert.equal(wpmOf(300, 60000), 60);
  assert.equal(wpmOf(10, 0), 0);
});

test('line planner: no repeats, code about 2:1, one in four a symbol run', () => {
  const st = newState();
  const next = makeLinePlanner({ state: st, now: () => NOW, rand: rng(11) }, 'code');
  const out = Array.from({ length: 120 }, () => next());
  assert.equal(new Set(out.map((l) => l.text)).size, out.length, 'a line repeated');
  const runs = out.filter((l) => l.kind === 'run').length;
  const py = out.filter((l) => l.kind === 'py').length;
  const cpp = out.filter((l) => l.kind === 'cpp').length;
  assert.ok(runs >= 25 && runs <= 30, `runs ${runs}`);
  assert.ok(py > cpp * 1.3 && py < cpp * 3.2, `py ${py} cpp ${cpp}`);
  const prose = makeLinePlanner({ state: st, now: () => NOW, rand: rng(2) }, 'prose');
  const p = Array.from({ length: 20 }, () => prose());
  assert.ok(p.every((l) => l.kind === 'prose' && PROSE.includes(l.text)));
  assert.ok(itemById('sym:(')); // the registry is loaded
});
