// The daily session: what to do today, in what order, decided from the record.
//
//   1. Baseline       once: how fast plain letters are (everything else is judged against it)
//   2. Cold check     every item whose retention check is due: one unaided try each
//   3. Learn          the current stage's deck: weakest items first, new ones a few at a time
//   4. Repair         what was missed so far today, again, until it holds
//   5. In context     the stage's real-work drill (editing, code, number entry, shortcuts)
//   6. Review         a short mixed set from the stages already passed
//
// planNext() is called after each block with what has been done, so later blocks react to earlier
// results. Mix of about 30% focus, 50% weakest-first, 20% review follows research/04.

import { DECKS, STAGES, deckById, available, ALL_ITEMS } from './items.js';
import { dueItems, workingSet, deckProgress, baselines, levelOf, priority, promptable, PARAMS } from './model.js';

export const STAGE_PASS = 0.8; // fraction of a stage's items at level 3+ that opens the next stage
export const COLD_MAX = 24;      // retention checks per session; the rest wait for the next one
export const LEARN_PROMPTS = 90; // the main block: about three to four minutes at two seconds a prompt

/** Fisher-Yates with the session's random source. */
export function shuffle(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Progress per stage and the stage to work on.
 * - `defs` are the stage's items the page can check right now (what gets practised).
 * - Progress is counted over a set that does not change with the window: the items any browser
 *   can check, plus any other item already started. So going fullscreen cannot un-pass a stage.
 * - The stage worked on is the one pinned in Setup, else the first stage not yet passed, but never
 *   below a stage that has already been opened (settings.stageOpened): a bad day does not send
 *   the session back to stage 1, because earlier stages stay in the daily mix anyway.
 */
export function stageStatus(state, caps, now, params = PARAMS) {
  const rows = STAGES.map((s) => {
    const all = s.decks.flatMap((id) => deckById(id)?.items ?? []);
    const defs = all.filter((d) => available(d, caps));
    const counted = all.filter((d) => d.needs === 'page' || (state.items[d.id]?.pn ?? state.items[d.id]?.n ?? 0) > 0);
    const p = deckProgress(state, counted, now, params);
    return { ...s, defs, counted, ...p, passed: p.fraction >= STAGE_PASS };
  });
  const forced = state.settings?.stage;
  const firstOpen = rows.find((r) => !r.passed) ?? rows[rows.length - 1];
  const opened = Math.min(rows.length, state.settings?.stageOpened ?? 1);
  const current = rows.find((r) => r.n === forced) ?? (firstOpen.n < opened ? rows[opened - 1] : firstOpen);
  return { rows, current };
}

/** Remember the furthest stage reached (call after practice). Returns true if it moved. */
export function noteStage(state, caps, now, params = PARAMS) {
  if (state.settings?.stage) return false; // pinned by hand: leave the record alone
  const { current } = stageStatus(state, caps, now, params);
  if (current.n > (state.settings.stageOpened ?? 1)) { state.settings.stageOpened = current.n; return true; }
  return false;
}

// The real-work drill(s) of each stage. Stage 3 has two halves: shortcuts between typing, and
// capitals in running prose (the only place a capital is ever timed inside text).
const FLOW_DRILLS = {
  1: [{ kind: 'edit', minutes: 3 }],
  2: [{ kind: 'text', minutes: 3, opts: { corpus: 'code' } }],
  3: [{ kind: 'mods', minutes: 2 }, { kind: 'text', minutes: 1.5, opts: { corpus: 'prose' } }],
  4: [{ kind: 'numpad', minutes: 3 }],
};
const WEEK_MS = 7 * 86400e3;

/**
 * The next block of today's session, or null when the session is complete.
 * `done` is the list of finished blocks: [{ kind, tag, summary }].
 * `registry` says which drills exist (a drill that is not built yet is skipped).
 */
export function planNext({ state, caps, now, rand, done, registry, params = PARAMS }) {
  const has = (tag) => done.some((b) => b.tag === tag);
  const usable = ALL_ITEMS.filter((d) => available(d, caps));
  const { current, rows } = stageStatus(state, caps, now, params);

  // The prompted-letter baseline: twelve letters the first time, six more once a week after
  // that, so the yardstick follows the learner as letters get faster.
  const base = baselines(state, params);
  const stale = base.measured && (base.measuredAt == null || now - base.measuredAt > WEEK_MS);
  if (!has('baseline') && (!base.measured || stale)) {
    const letters = shuffle(deckById('letters').items, rand).slice(0, base.measured ? 6 : 12);
    return { tag: 'baseline', kind: 'react', title: 'Baseline',
      why: base.measured ? 'Six plain letters: the weekly re-measure of your own speed.' : 'Plain letters, to measure your own speed. Every target is a multiple of it.',
      opts: { defs: letters, mode: 'plain' } };
  }

  if (!has('cold')) {
    const due = dueItems(state, usable.filter((d) => d.deck !== 'letters' && promptable(d)), now, params);
    if (due.length) {
      const picked = shuffle(due, rand).sort((a, b) => priority(state, b, now, params) - priority(state, a, now, params)).slice(0, COLD_MAX);
      return { tag: 'cold', kind: 'react', title: 'Cold check',
        why: due.length > COLD_MAX ? `${COLD_MAX} of the ${due.length} items due, the most useful first. One unaided try each.` : 'One unaided try at each item that is due. This, not practice, is what counts as retained.',
        opts: { defs: shuffle(picked, rand), mode: 'cold' } };
    }
  }

  if (!has('learn')) {
    // The stage's decks, first deck first; within a deck the most useful items come first.
    // The current stage first; then everything from earlier stages, so items that are accurate
    // but not yet fast keep getting repetitions (they are picked by need, like the rest).
    const earlier = rows.filter((r) => r.n < current.n).flatMap((r) => r.defs);
    const defs = [...current.defs, ...earlier];
    const { introduced } = workingSet(state, defs, now, params, { maxNew: 3 });
    return { tag: 'learn', kind: 'react', title: `Stage ${current.n}: ${current.title}`,
      why: introduced.length ? `New today, starting with: ${introduced.map((d) => d.prompt).join(', ')}` : 'Weakest items first.',
      opts: { defs, mode: 'learn', grow: true, length: LEARN_PROMPTS } };
  }

  if (!has('repair')) {
    const missed = new Map();
    for (const b of done) for (const d of b.summary?.missed ?? []) missed.set(d.id, d);
    if (missed.size >= 2) {
      return { tag: 'repair', kind: 'react', title: 'Repair', why: 'What slipped earlier today, until it holds twice in a row.',
        opts: { defs: [...missed.values()].slice(0, 8), mode: 'learn', length: Math.min(24, missed.size * 4) } };
    }
  }

  const flows = (FLOW_DRILLS[current.n] ?? []).filter((f) => registry[f.kind]);
  for (let i = 0; i < flows.length; i++) {
    const tag = i === 0 ? 'flow' : `flow${i + 1}`;
    if (has(tag)) continue;
    const f = flows[i];
    return { tag, kind: f.kind, title: flows.length > 1 ? `In context (${i + 1} of ${flows.length})` : 'In context', why: 'The same keys inside real work.',
      opts: { stage: current.n, minutes: f.minutes, ...(f.opts ?? {}) } };
  }

  if (!has('review')) {
    const earlier = rows.filter((r) => r.n < current.n).flatMap((r) => r.defs).filter((d) => levelOf(state, d, now, params) >= 2);
    if (earlier.length >= 6) {
      const picked = shuffle(earlier, rand).sort((a, b) => priority(state, b, now, params) - priority(state, a, now, params)).slice(0, 12);
      return { tag: 'review', kind: 'react', title: 'Review', why: 'A mixed set from earlier stages, so they stay.',
        opts: { defs: picked, mode: 'learn', length: 14 } };
    }
  }
  return null;
}

/** Rough count of blocks left, for the "about N minutes" line on the home screen. */
export function estimateMinutes({ state, caps, now, params = PARAMS }) {
  const usable = ALL_ITEMS.filter((d) => available(d, caps) && d.deck !== 'letters');
  const due = Math.min(COLD_MAX, dueItems(state, usable, now, params).length);
  // about 2.3 s a prompt; the context drill runs three minutes; repair and review are short
  const seconds = due * 2.5 + LEARN_PROMPTS * 2.3 + 30 + 180 + 14 * 2.3;
  return Math.round(seconds / 60) + (baselines(state, params).measured ? 0 : 1);
}

export { DECKS };
