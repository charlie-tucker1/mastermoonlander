// Pure logic of the text-editing drill: the caret model, the par search, task generation, coaching.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MOTIONS, shiftSig, wordModelFor, classesOf, caretModel, move, caretPath, parPath,
  directionOf, isReversal, kindsAt, pickKind, makeTask, misspell, expectOf, goalMet, unusedKeyAdvice, KINDS,
} from '../src/drills/edit.js';
import { PASSAGES } from '../src/content/editing.js';
import { itemById } from '../src/items.js';
import { rng } from '../src/model.js';

/** Replay motions in the model; returns the caret. */
function replay(text, from, motions, model = 'linux') {
  const cm = caretModel(text, model);
  let pos = from;
  let goal = -1;
  for (const m of motions) ({ pos, goal } = move(cm, pos, goal, m));
  return pos;
}
/** Successive caret positions after pressing one motion n times. */
function stops(text, from, motion, n, model = 'linux') {
  const cm = caretModel(text, model);
  const out = [];
  let pos = from;
  let goal = -1;
  for (let i = 0; i < n; i++) { ({ pos, goal } = move(cm, pos, goal, motion)); out.push(pos); }
  return out;
}

test('passages: at least 40, 3-6 lines, lines under 64 characters, plain ASCII', () => {
  assert.ok(PASSAGES.length >= 40, `only ${PASSAGES.length}`);
  for (const { text, lang } of PASSAGES) {
    const lines = text.split('\n');
    assert.ok(lines.length >= 3 && lines.length <= 6, `${lines.length} lines: ${lines[0]}`);
    assert.ok(['python', 'c++', 'note'].includes(lang));
    for (const l of lines) {
      assert.ok(l.length < 64, `too long (${l.length}): ${l}`);
      assert.ok(l.length > 0, 'no blank lines');
      assert.doesNotMatch(l, /[^\x20-\x7e]/, `non-ASCII or tab: ${l}`);
      assert.doesNotMatch(l, / $/, `trailing space: ${l}`);
    }
  }
  assert.ok(PASSAGES.filter((p) => p.lang === 'python').length >= 10);
  assert.ok(PASSAGES.filter((p) => p.lang === 'c++').length >= 10);
  assert.ok(PASSAGES.filter((p) => p.lang === 'note').length >= 10);
});

test('word classes keep contractions and decimals whole but split dotted names', () => {
  const t = "can't 3.14 self.w";
  const c = classesOf(t).join('');
  assert.equal(c, 'wwwwwswwwwswwwwpw');
});

test('Ctrl+Right, Linux rule: matches the stops measured in headless Chromium 158 on Linux', () => {
  // Measured with Playwright on a real <textarea> while writing the drill (Dec 20, 2026).
  const a = "x = self.w.mean() + 3.14 can't a_b std::vector<int> v;";
  assert.deepEqual(stops(a, 0, 'C-ArrowRight', 16), [1, 3, 8, 9, 10, 11, 15, 17, 19, 24, 30, 34, 38, 40, 46, 47]);
  const b = 'def mean(xs):\n    total = sum(xs)  # a.b\n    return total / len(xs)\nx';
  assert.deepEqual(stops(b, 0, 'C-ArrowRight', 12), [3, 8, 9, 11, 13, 23, 25, 29, 30, 32, 33, 36]);
});

test('Ctrl+Left goes to word starts; the Windows Ctrl+Right stops at the next word start', () => {
  const t = 'alpha beta gamma';
  assert.deepEqual(stops(t, t.length, 'C-ArrowLeft', 4), [11, 6, 0, 0]);
  assert.deepEqual(stops(t, 0, 'C-ArrowRight', 3, 'windows'), [6, 11, 16]);
  assert.deepEqual(stops(t, 0, 'C-ArrowRight', 3, 'linux'), [5, 10, 16]);
  assert.equal(wordModelFor('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130'), 'windows');
  assert.equal(wordModelFor('Mozilla/5.0 (X11; Linux x86_64) Chrome/130'), 'linux');
});

test('Up and Down keep the goal column (the Down runs were measured in Chromium)', () => {
  const g = 'abcdefghij\nab\nabcdefghij\nabcdef';
  assert.deepEqual(stops(g, 8, 'ArrowDown', 3), [13, 22, 31]);
  assert.deepEqual(stops(g, g.length, 'ArrowUp', 3), [20, 13, 6]); // model only: not measured
  const cm = caretModel(g);
  let s = { pos: 8, goal: -1 };
  const seen = [];
  for (const m of ['ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowDown']) { s = move(cm, s.pos, s.goal, m); seen.push(s.pos); }
  assert.deepEqual(seen, [13, 22, 21, 31]);
  assert.equal(replay(g, 5, ['ArrowUp']), 0, 'Up on the first line goes to the start');
  assert.equal(replay(g, 27, ['ArrowDown']), g.length, 'Down on the last line goes to the end');
  assert.equal(replay(g, 16, ['Home']), 14);
  assert.equal(replay(g, 16, ['End']), 24);
});

test('caret par: breadth-first search finds the shortest route and it replays', () => {
  const t = 'hello world';
  assert.equal(caretPath(caretModel(t), 0, 11).length, 1); // End, Ctrl+End or Down on the last line
  assert.equal(caretPath(caretModel(t, 'windows'), 0, 6).length, 1);
  assert.equal(caretPath(caretModel(t, 'linux'), 0, 6).length, 2);
  for (const { text } of PASSAGES.slice(0, 12)) {
    for (const model of ['linux', 'windows']) {
      const cm = caretModel(text, model);
      for (const to of [0, 7, Math.floor(text.length / 2), text.length - 3]) {
        const p = caretPath(cm, text.length, to);
        assert.ok(p, 'reachable');
        assert.equal(replay(text, text.length, p, model), to);
        assert.ok(p.length <= Math.abs(text.length - to), 'never worse than single arrows');
      }
    }
  }
});

test('caret par respects the allowed keys', () => {
  const t = 'alpha beta gamma';
  const p = caretPath(caretModel(t), 0, 16, (m) => m === 'ArrowRight' || m === 'ArrowLeft');
  assert.equal(p.length, 16);
});

test('selection par: move to one end, then Shift to the other; both directions tried', () => {
  const t = 'hello world';
  const r = parPath(t, 0, 6, 11);
  assert.equal(r.presses, 2);            // End, Ctrl+Shift+Left (or a route as short)
  assert.ok(r.sigs.some((s) => s.includes('S-')));
  const cm = caretModel(t);
  // Replay: the plain part moves the caret to the anchor, the shifted part moves the focus.
  let pos = 0;
  let goal = -1;
  let anchor = null;
  for (const s of r.sigs) {
    if (s.includes('S-') && anchor == null) anchor = pos;
    ({ pos, goal } = move(cm, pos, goal, s.replace('S-', '')));
  }
  assert.deepEqual([Math.min(anchor, pos), Math.max(anchor, pos)], [6, 11]);
  assert.equal(parPath(t, 3, 3, 3).presses, 0);
  for (const sig of r.sigs) assert.ok(itemById('nav:' + sig) || sig === 'C-S-Home' || sig === 'C-S-End', `nav item for ${sig}`);
});

test('shiftSig and every motion has a nav item to record', () => {
  assert.equal(shiftSig('ArrowLeft'), 'S-ArrowLeft');
  assert.equal(shiftSig('C-ArrowRight'), 'C-S-ArrowRight');
  for (const m of MOTIONS) assert.ok(itemById('nav:' + m), m);
});

test('reversals: a move followed by its opposite on the same axis', () => {
  assert.ok(isReversal('ArrowRight', 'ArrowLeft'));
  assert.ok(isReversal('C-S-ArrowRight', 'S-ArrowLeft'));
  assert.ok(isReversal('End', 'C-ArrowLeft'));
  assert.ok(isReversal('ArrowDown', 'ArrowUp'));
  assert.ok(!isReversal('ArrowRight', 'ArrowRight'));
  assert.ok(!isReversal('ArrowRight', 'ArrowUp'));
  assert.ok(!isReversal(null, 'ArrowLeft'));
  assert.ok(!isReversal('C-c', 'ArrowLeft'));
  assert.deepEqual(directionOf('S-Home'), { axis: 'h', dir: -1 });
});

test('kinds: movement and selection first, editing kinds mixed in later', () => {
  const rand = rng(7);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 20; k++) assert.ok(['cursor', 'select'].includes(pickKind(i, rand)));
  assert.ok(!kindsAt(5).includes('move'));
  const late = new Set(Array.from({ length: 300 }, () => pickKind(12, rand)));
  assert.deepEqual([...late].sort(), [...KINDS].sort());
});

test('misspell always changes the word', () => {
  const rand = rng(3);
  for (const w of ['length', 'values', 'returns', 'sharpe', 'mean', 'loop']) {
    for (let i = 0; i < 30; i++) assert.notEqual(misspell(w, rand), w);
  }
});

test('tasks: every kind from every passage is well formed', () => {
  const rand = rng(11);
  const made = Object.fromEntries(KINDS.map((k) => [k, 0]));
  for (const { text } of PASSAGES) {
    for (const kind of KINDS) {
      for (let rep = 0; rep < 6; rep++) {
        const t = makeTask(text, kind, rand);
        if (!t) continue;
        made[kind]++;
        const n = t.text.length;
        assert.ok(t.start >= 0 && t.start <= t.end && t.end <= n, `${kind} range`);
        assert.ok(t.from >= 0 && t.from <= n);
        assert.ok(t.from !== t.start || t.start !== t.end, 'the caret does not start on the goal');
        assert.ok(t.say && !t.say.includes('!'), t.say);
        assert.ok(t.line >= 1 && t.line <= t.text.split('\n').length);
        const ex = expectOf(t);
        assert.equal(ex.kind, kind);
        if (kind === 'cursor') {
          assert.equal(t.start, t.end);
          assert.ok(goalMet(t, { value: t.text, selStart: t.start, selEnd: t.start }));
          assert.ok(!goalMet(t, { value: t.text, selStart: t.from, selEnd: t.from }));
        } else {
          assert.ok(t.end > t.start, `${kind} range not empty`);
        }
        if (kind === 'select') {
          assert.ok(goalMet(t, { value: t.text, selStart: t.start, selEnd: t.end }));
          assert.ok(!goalMet(t, { value: t.text, selStart: t.start, selEnd: t.end - 1 }));
        }
        if (kind === 'delete') assert.equal(t.want, t.text.slice(0, t.start) + t.text.slice(t.end));
        if (kind === 'replace') {
          assert.notEqual(t.text.slice(t.start, t.end), t.insert);
          assert.equal(t.text.slice(0, t.start) + t.insert + t.text.slice(t.end), t.want);
          assert.equal(ex.text, t.insert);
        }
        if (kind === 'move') {
          assert.equal(t.want.length, t.text.length);
          assert.notEqual(t.want, t.text);
          assert.ok(t.to < t.start || t.to > t.end);
          assert.equal(ex.to, t.to);
          assert.deepEqual([...t.want].sort().join(''), [...t.text].sort().join(''));
        }
        if (kind !== 'cursor' && kind !== 'select') {
          assert.ok(goalMet(t, { value: t.want, selStart: 0, selEnd: 0 }));
          assert.ok(!goalMet(t, { value: t.text, selStart: 0, selEnd: 0 }));
        }
        if (kind === 'cursor' || kind === 'select') {
          const par = parPath(t.text, t.from, t.start, t.end);
          assert.ok(par && par.presses >= 1 && par.presses <= 40, `${kind} par ${par?.presses}`);
        }
      }
    }
  }
  for (const k of KINDS) assert.ok(made[k] > PASSAGES.length * 3, `${k}: ${made[k]}`);
});

test('a line move puts the line above the target line', () => {
  const text = 'one\ntwo\nthree\nfour';
  // Force a line move: the first random number below 0.5 picks a line move.
  const seq = [0.1, 0.0, 0.99, 0.0];
  let i = 0;
  const t = makeTask(text, 'move', () => seq[i++ % seq.length]);
  assert.equal(t.start, 0);
  assert.equal(t.end, 4);
  assert.equal(t.want, 'two\nthree\none\nfour');
});

test('coaching names an unused key that shortens the estimated route', () => {
  const text = 'alpha beta gamma\nsecond line here';
  const done = [{ text, from: 0, start: 6, end: 16 }, { text, from: 17, start: 17, end: 33 }];
  const used = new Set(['ArrowRight', 'S-ArrowRight', 'ArrowDown']);
  const advice = unusedKeyAdvice(done, used);
  assert.ok(advice.length > 0);
  for (const a of advice) {
    assert.ok(!used.has(a.sig));
    assert.ok(a.saved > 0 && a.tasks >= 1);
  }
  assert.ok(advice.some((a) => a.sig === 'S-End' || a.sig === 'End' || a.sig === 'C-S-ArrowLeft'), JSON.stringify(advice));
  // With every motion used there is nothing to advise.
  const all = new Set([...MOTIONS, ...MOTIONS.map(shiftSig)]);
  assert.deepEqual(unusedKeyAdvice(done, all), []);
});
