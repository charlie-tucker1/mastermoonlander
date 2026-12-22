// Pure logic of the text-editing drill: the caret model, the par search, task generation, coaching.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MOTIONS, shiftSig, wordModelFor, classesOf, caretModel, move, caretPath, parPath,
  directionOf, isReversal, kindsAt, pickKind, makeTask, misspell, expectOf, goalMet, unusedKeyAdvice, KINDS,
  breaksIn, nearMiss, editDiff, strayNote, routeText, NL_MARK,
} from '../src/drills/edit.js';
import { PASSAGES } from '../src/content/editing.js';
import { itemById } from '../src/items.js';
import { rng } from '../src/model.js';

/** Replay motions in the model; returns the caret. */
function replay(text, from, motions, model = 'chromium') {
  const cm = caretModel(text, model);
  let pos = from;
  let goal = -1;
  for (const m of motions) ({ pos, goal } = move(cm, pos, goal, m));
  return pos;
}
/** Successive caret positions after pressing one motion n times. */
function stops(text, from, motion, n, model = 'chromium') {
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

test('Ctrl+Right, Chromium rule: matches the stops measured in headless Chromium 158 on Linux', () => {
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
  assert.deepEqual(stops(t, 0, 'C-ArrowRight', 3, 'chromium'), [5, 10, 16]);
  assert.deepEqual(stops(t, 0, 'C-ArrowRight', 3, 'firefox'), [5, 10, 16]);
  assert.equal(wordModelFor('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130'), 'windows');
  assert.equal(wordModelFor('Mozilla/5.0 (X11; Linux x86_64) Chrome/130'), 'chromium');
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
  assert.equal(caretPath(caretModel(t, 'chromium'), 0, 6).length, 2);
  for (const { text } of PASSAGES.slice(0, 12)) {
    for (const model of ['chromium', 'firefox', 'windows']) {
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

test('reversals: the same size of step taken back, not a jump followed by a step', () => {
  // an overshoot or a correction
  assert.ok(isReversal('ArrowRight', 'ArrowLeft'));
  assert.ok(isReversal('ArrowDown', 'ArrowUp'));
  assert.ok(isReversal('S-ArrowRight', 'S-ArrowLeft'));
  assert.ok(isReversal('C-ArrowRight', 'C-ArrowLeft'));
  assert.ok(isReversal('C-S-ArrowLeft', 'C-S-ArrowRight'));
  assert.ok(isReversal('End', 'Home'));
  // routes, not corrections: a jump then a step, and placing the cursor then selecting back
  assert.ok(!isReversal('End', 'C-ArrowLeft'));
  assert.ok(!isReversal('End', 'ArrowLeft'));
  assert.ok(!isReversal('C-End', 'ArrowUp'));
  assert.ok(!isReversal('C-Home', 'ArrowDown'));
  assert.ok(!isReversal('C-S-ArrowRight', 'S-ArrowLeft'));
  assert.ok(!isReversal('ArrowRight', 'S-ArrowLeft'));
  assert.ok(!isReversal('C-ArrowRight', 'C-S-ArrowLeft'));
  assert.ok(!isReversal('ArrowRight', 'ArrowRight'));
  assert.ok(!isReversal('ArrowRight', 'ArrowUp'));
  assert.ok(!isReversal(null, 'ArrowLeft'));
  assert.ok(!isReversal('C-c', 'ArrowLeft'));
  assert.deepEqual(directionOf('S-Home'), { axis: 'h', dir: -1, step: 'line' });
});

test('the drill\'s own best routes hold few pairs it would call a reversal', () => {
  // Counted over every cursor and select goal the generator makes from every passage, in both
  // measured browsers. The few that remain (Ctrl+→ then Ctrl+←, the quickest way to the first
  // word of an indented line) are not held against a goal finished within par.
  const rand = rng(5);
  for (const model of ['firefox', 'chromium']) {
    let routes = 0;
    let flagged = 0;
    for (const { text } of PASSAGES) {
      for (const kind of ['cursor', 'select']) {
        for (let i = 0; i < 6; i++) {
          const t = makeTask(text, kind, rand);
          const par = t && parPath(t.text, t.from, t.start, t.end, { model });
          if (!par) continue;
          routes++;
          if (par.sigs.some((sig, j) => j > 0 && isReversal(par.sigs[j - 1], sig))) flagged++;
        }
      }
    }
    assert.ok(routes > 400, `${routes} routes`);
    assert.ok(flagged / routes < 0.05, `${model}: ${flagged} of ${routes} best routes contain a "reversal"`);
  }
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

// ------------------------------------------------------------------ what the eye cannot see

const BLOCK = "if (ok) {\n    step();\n    return 1;\n}";
// offsets: line 1 = 0..9, line 2 = 10..21 ("    step();"), line 3 = 22..35 ("    return 1;"), line 4 = 36
const wholeLines = { kind: 'select', text: BLOCK, start: 10, end: 36 }; // lines 2 to 3 with the break after line 3

test('breaksIn: the lines whose line break is inside a range', () => {
  assert.deepEqual(breaksIn(BLOCK, 10, 36), [1, 2]);
  assert.deepEqual(breaksIn(BLOCK, 10, 35), [1], 'the range stops at the end of line 3: its break is outside');
  assert.deepEqual(breaksIn(BLOCK, 0, BLOCK.length), [0, 1, 2]);
  assert.deepEqual(breaksIn(BLOCK, 9, 10), [0]);
  assert.deepEqual(breaksIn(BLOCK, 12, 16), []);
  assert.deepEqual(breaksIn(BLOCK, 5, 5), []);
});

test('near miss: lines selected without the last line break (invisible in Firefox)', () => {
  assert.equal(BLOCK.slice(10, 36), '    step();\n    return 1;\n');
  const sel = (selStart, selEnd, selDir = 'forward', value = BLOCK) => ({ value, selStart, selEnd, selDir });
  assert.equal(goalMet(wholeLines, sel(10, 36)), true);
  assert.equal(nearMiss(wholeLines, sel(10, 36)), null, 'the goal itself is not a near miss');

  const short = nearMiss(wholeLines, sel(10, 35));
  assert.deepEqual(short.missing, ['the line break after line 3']);
  assert.deepEqual(short.extra, []);
  assert.equal(short.text, 'Almost. Not selected yet: the line break after line 3.');
  assert.deepEqual([short.fixSig, short.fixVerb], ['S-ArrowRight', 'takes it']);
  // Selected upwards, the moving end is the start: Shift + arrow would not reach the missing end.
  assert.equal(nearMiss(wholeLines, sel(10, 35, 'backward')).fixSig, null);
  // A browser that reports no direction moves the end, like a forward selection.
  assert.equal(nearMiss(wholeLines, sel(10, 35, 'none')).fixSig, 'S-ArrowRight');
});

test('near miss: only white space counts, at either end, and it says which', () => {
  const sel = (selStart, selEnd, selDir = 'forward', value = BLOCK) => ({ value, selStart, selEnd, selDir });
  // the indentation of the first line left out
  const late = nearMiss(wholeLines, sel(14, 36));
  assert.deepEqual(late.missing, ['the 4 spaces at the start of line 2']);
  assert.equal(late.fixSig, null, 'four characters: no single key');
  // both ends off
  const both = nearMiss(wholeLines, sel(9, 35));
  assert.deepEqual(both.extra, ['the line break after line 1']);
  assert.deepEqual(both.missing, ['the line break after line 3']);
  assert.match(both.text, /^Almost\. Not selected yet: the line break after line 3; selected, but not part of the goal: the line break after line 1\.$/);
  // one word, with the space after it taken too
  const word = { kind: 'select', text: BLOCK, start: 26, end: 32 };
  assert.equal(BLOCK.slice(26, 32), 'return');
  const wide = nearMiss(word, sel(26, 33));
  assert.deepEqual(wide.extra, ['the space after `return` on line 3']);
  assert.deepEqual([wide.fixSig, wide.fixVerb], ['S-ArrowLeft', 'gives it back']);
  // ... and selected backwards with a space too many at the start: Shift + right gives it back
  const lead = nearMiss(word, sel(25, 32, 'backward'));
  assert.deepEqual(lead.extra, ['the space before `return` on line 3'], 'inside the indentation: named by the word after it');
  assert.deepEqual([lead.fixSig, lead.fixVerb], ['S-ArrowRight', 'gives it back']);
  // to the end of a line, with the line break taken too
  const toEnd = { kind: 'select', text: BLOCK, start: 26, end: 35 };
  assert.deepEqual(nearMiss(toEnd, sel(26, 36)).extra, ['the line break after line 3']);

  // not near misses
  assert.equal(nearMiss(wholeLines, sel(10, 34)), null, 'a missing ";" is not white space');
  assert.equal(nearMiss(wholeLines, sel(10, 37)), null, 'an extra "}" is not white space');
  assert.equal(nearMiss(wholeLines, sel(0, 5)), null, 'no overlap with the goal');
  assert.equal(nearMiss(wholeLines, sel(20, 20)), null, 'no selection');
  assert.equal(nearMiss(wholeLines, sel(10, 35, 'forward', BLOCK + '!')), null, 'the text itself was changed');
  assert.equal(nearMiss({ ...wholeLines, kind: 'cursor' }, sel(10, 35)), null, 'only selection goals');
  const far = { kind: 'select', text: 'a' + ' '.repeat(20) + 'b', start: 0, end: 1 };
  assert.equal(nearMiss(far, sel(0, 21, 'forward', far.text)), null, 'twenty spaces off is not a near miss');
  const nearer = { kind: 'select', text: 'a' + ' '.repeat(12) + 'b', start: 0, end: 1 };
  assert.deepEqual(nearMiss(nearer, sel(0, 13, 'forward', nearer.text)).extra, ['the 12 spaces after `a` on line 1'], 'twelve is still near');
});

test('every whole-line goal the drill can set: stopping at the end of the last line is a named near miss', () => {
  const rand = rng(11);
  let seen = 0;
  for (const { text } of PASSAGES) {
    for (let i = 0; i < 12; i++) {
      const t = makeTask(text, 'select', rand);
      if (!t || !/whole/.test(t.say)) continue;
      seen++;
      assert.ok(t.say.includes(NL_MARK), t.say);
      assert.equal(text[t.end - 1], '\n');
      const near = nearMiss(t, { value: text, selStart: t.start, selEnd: t.end - 1, selDir: 'forward' });
      assert.ok(near, t.say);
      assert.match(near.missing[0], /^the line break after line \d+$/);
      assert.equal(near.fixSig, 'S-ArrowRight');
      assert.equal(breaksIn(text, t.start, t.end).length, breaksIn(text, t.start, t.end - 1).length + 1);
    }
  }
  assert.ok(seen > 40, `${seen} whole-line goals`);
});

test('editDiff: what was put in and what was taken out', () => {
  assert.deepEqual(editDiff('abcdef', 'abXcdef'), { at: 2, removed: '', inserted: 'X' });
  assert.deepEqual(editDiff('abcdef', 'abjf'), { at: 2, removed: 'cde', inserted: 'j' }, 'a letter typed over a selection');
  assert.deepEqual(editDiff('abcdef', 'abef'), { at: 2, removed: 'cd', inserted: '' });
  assert.deepEqual(editDiff('aaa', 'aaaa'), { at: 3, removed: '', inserted: 'a' });
  assert.deepEqual(editDiff('same', 'same'), { at: 4, removed: '', inserted: '' });
});

test('the note for a stray key names the key and the layer that was not on', () => {
  // J is the down arrow on the navigation layer, held by Space
  const j = strayNote(editDiff(BLOCK, BLOCK.slice(0, 10) + 'j' + BLOCK.slice(35)));
  assert.match(j, /^`j` was typed and taken back\. With Space held, the J key is ↓: Space was not holding the layer when J was pressed \(it went down after J, or was let go before J came up\)\./);
  assert.match(j, /The text is locked for this goal: only moving and selecting count\.$/);
  // with the home-row Shift held as well, the capital arrives
  assert.match(strayNote({ removed: '', inserted: 'J' }), /^`J` was typed and taken back\. With Space held, the J key is ↓/);
  assert.match(strayNote({ removed: '', inserted: 'y' }), /the Y key is Home/);
  assert.match(strayNote({ removed: '', inserted: 'f' }), /the F key is Shift/);
  // the thumb itself tapped
  assert.match(strayNote({ removed: 'abc', inserted: ' ' }), /^A space was typed and taken back: Space was tapped, not held/);
  // a key the navigation layer does not use
  assert.equal(strayNote({ removed: '', inserted: 'q' }), '`q` was typed and taken back. The text is locked for this goal: only moving and selecting count.');
  assert.match(strayNote({ removed: 'abc', inserted: '' }), /^Text was deleted and put back\./);
  assert.match(strayNote({ removed: 'a', inserted: '' }), /^A character was deleted and put back\./);
  assert.match(strayNote({ removed: '', inserted: 'pasted words' }), /^The change was undone\./);
});

test('routeText: a route as it is read, repeats folded', () => {
  assert.equal(routeText(['ArrowUp', 'S-ArrowDown', 'S-ArrowDown']), '↑ · Shift + ↓ ×2');
  assert.equal(routeText(['C-Home']), 'Ctrl + Home');
  assert.equal(routeText(['ArrowRight', 'ArrowRight', 'ArrowRight', 'S-End']), '→ ×3 · Shift + End');
  assert.equal(routeText([]), '');
});

// ------------------------------------------------------------------ the model against two real browsers

import { readFileSync } from 'node:fs';
const MEASURED = JSON.parse(readFileSync(new URL('./fixtures/caret-moves.json', import.meta.url), 'utf8'));

test('word jumps: the model reproduces every Ctrl+Left and Ctrl+Right measured in Firefox and in Chromium', () => {
  assert.ok(MEASURED.passages.length >= 40);
  for (const browser of ['firefox', 'chromium']) {
    let steps = 0;
    const wrong = [];
    for (const rec of MEASURED.passages) {
      const cm = caretModel(rec.text, browser);
      assert.equal(rec[browser].left.length, rec.text.length + 1);
      assert.equal(rec[browser].right.length, rec.text.length + 1);
      for (let p = 0; p <= rec.text.length; p++) {
        for (const [motion, want] of [['C-ArrowLeft', rec[browser].left[p]], ['C-ArrowRight', rec[browser].right[p]]]) {
          steps++;
          const got = move(cm, p, -1, motion).pos;
          if (got !== want && wrong.length < 8) wrong.push(`${motion} from ${p} in ${JSON.stringify(rec.text.slice(Math.max(0, p - 12), p))}|${JSON.stringify(rec.text.slice(p, p + 12))}: ${browser} went to ${want}, the model to ${got}`);
        }
      }
    }
    assert.deepEqual(wrong, [], `${browser}: of ${steps} measured word jumps`);
    assert.ok(steps > 11000, `${steps} steps`);
  }
});

test('the measurements cover the passages the drill uses', () => {
  const measured = new Set(MEASURED.passages.map((p) => p.text));
  const missing = PASSAGES.filter((p) => !measured.has(p.text)).map((p) => p.text.split('\n')[0]);
  // A new or edited passage has no measurement: its par is the model's rule applied, unchecked.
  assert.ok(missing.length <= PASSAGES.length / 4, `no measurement for: ${missing.join(' | ')}`);
});

test('the two browsers differ where the comments say they do', () => {
  const text = 'def mean(values):\n    total = sum(values)\n    return total / len(values)';
  const ff = caretModel(text, 'firefox');
  const cr = caretModel(text, 'chromium');
  const at = (s) => text.indexOf(s);
  // right: Firefox takes a word with the punctuation stuck to it, Chromium stops at each class
  assert.deepEqual(stops(text, 0, 'C-ArrowRight', 3, 'firefox'), [3, at('values'), at('\n')]);
  assert.deepEqual(stops(text, 0, 'C-ArrowRight', 4, 'chromium'), [3, at('('), at('values'), at(')')]);
  // a sign standing alone is no stop in Firefox: "total = sum(" is two stops, not three
  assert.deepEqual(stops(text, at('    total'), 'C-ArrowRight', 2, 'firefox'), [at(' = sum'), at('values)\n    return')]);
  assert.deepEqual(stops(text, at('    total'), 'C-ArrowRight', 3, 'chromium'), [at(' = sum'), at(' sum'), at('(values)\n    return')]);
  // left from the start of line 2: Firefox goes up to the start of "values", Chromium does not move
  const line2 = at('    total');
  assert.equal(move(ff, line2, -1, 'C-ArrowLeft').pos, at('values'));
  assert.equal(move(cr, line2, -1, 'C-ArrowLeft').pos, line2);
  // right from the end of line 1: the next line is indented, so both go on to its first word's end
  assert.equal(move(cr, at('\n'), -1, 'C-ArrowRight').pos, at(' = sum'));
  assert.equal(move(ff, at('\n'), -1, 'C-ArrowRight').pos, at(' = sum'));
  // ... but Chromium stops at the start of a next line that is not indented
  const flat = 'one two\nthree four';
  assert.equal(move(caretModel(flat, 'chromium'), 7, -1, 'C-ArrowRight').pos, 8);
  assert.equal(move(caretModel(flat, 'firefox'), 7, -1, 'C-ArrowRight').pos, 13);
  // Up on the first line and back down: Firefox has forgotten the column, Chromium has not
  assert.deepEqual(replay(text, 5, ['ArrowUp', 'ArrowDown'], 'firefox'), line2);
  assert.deepEqual(replay(text, 5, ['ArrowUp', 'ArrowDown'], 'chromium'), line2 + 5);
  // Chromium keeps the remembered column through a horizontal key that cannot move
  const three = 'abcdef\nab\nabcdef';
  assert.equal(replay(three, 5, ['ArrowDown', 'End', 'ArrowDown'], 'chromium'), 15, 'End at a line end moved nothing: column 5 is kept');
  assert.equal(replay(three, 5, ['ArrowDown', 'End', 'ArrowDown'], 'firefox'), 12, 'Firefox takes the new column');
  assert.equal(wordModelFor('Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0'), 'firefox');
  assert.equal(wordModelFor('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'), 'chromium');
  assert.equal(wordModelFor('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0'), 'windows');
  assert.equal(wordModelFor(''), 'chromium');
});
