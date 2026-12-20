// The learner model: what the trainer believes about each item, and how it decides what to ask next.
//
// An "item" is one thing the hands must be able to do: a symbol ('sym:{'), a navigation key
// ('nav:C-ArrowRight'), a shortcut ('hrm:C-c'), a numpad digit ('num:7'), a mouse click, a combo.
// Every attempt at an item is an observation { ok, ms, mode, hinted, got, cls }:
//   mode 'cold'  first unhinted attempt of the day (a retention check)
//   mode 'rx'    prompted reaction (see the prompt, press the keys)
//   mode 'flow'  inside running text or a task (time since the previous correct key)
//
// Three ideas carry the design (sources in research/04-learning-science-and-scoring.md):
//   1. Speed is judged against the learner's own baseline, not a fixed number: the target for an
//      item is a multiple of how fast they already press a plain home-row letter.
//   2. One number ranks what to practise: expected excess cost = how much slower than target
//      the item is, plus what its errors cost, weighted by how often real work needs it.
//   3. Mastery must survive a night: the top levels are earned only on cold checks on later days.
//
// Pure functions over a plain JSON state, so the same code runs in the page and in Node tests.

export const PARAMS = {
  window: 20,            // first-try outcomes remembered per item
  accAlpha: 0.12,        // EWMA rate for accuracy (smooth version used for ranking)
  latAlpha: 0.2,         // EWMA rate for log-latency once an item has a few samples
  outlierFactor: 3.5,    // a latency this many times the item's mean is a pause, not a measurement
  minMs: 60, maxMs: 9000,
  ladder: [1, 3, 7, 14, 30],   // days until the next cold check after each pass
  coldPassFactor: 2.0,   // a cold check passes if right first time and within this multiple of target
  level: { recallN: 5, recallAcc: 0.8, accurateN: 12, accurateAcc: 0.95 },
  errorCostTargets: 3,   // an error costs about this many target-times in real use (notice, undo, redo)
  priorSlow: 2.5,        // an unseen item is assumed this many times slower than target
  floorNeed: 0.04,       // mastered items keep a little weight so they still come round
  dueBoost: 1.6,
  workingSet: 4,         // items not yet recalled unaided (below level 2) allowed in play before a new one enters
  lapseGap: [2, 4],      // a missed item comes back after this many other items
  slowGap: [3, 6],       // a slow-but-right item comes back once after this many
  slowFactor: 1.6,       // "slow" = this multiple of the target
  defaultFlowBase: 230,  // ms between plain letters before a baseline is measured (about 52 wpm)
  defaultRxBase: 520,    // ms to answer a plain-letter prompt before a baseline is measured
  dayStartHour: 4,       // the practice day rolls over at 4 AM
};

// How much slower than a plain letter each class of action may be and still count as fluent.
// Judgement calls, not measurements; see README "Targets".
export const CLASS_TARGET = {
  letter: { flow: 1.0, rx: 1.0 },
  punct: { flow: 1.25, rx: 1.1 },      // BASE punctuation: , . / ; ' - _ = [ ]
  shift: { flow: 1.6, rx: 1.25 },      // one opposite-hand Shift
  layer: { flow: 1.7, rx: 1.3 },       // thumb-held layer + key
  layerMod: { flow: 2.1, rx: 1.5 },    // layer + one modifier + key
  layerMod2: { flow: 2.5, rx: 1.75 },  // layer + two modifiers + key
  chord: { flow: 1.8, rx: 1.35 },      // one modifier + key
  chord2: { flow: 2.3, rx: 1.6 },      // two modifiers + key
  combo: { flow: 1.5, rx: 1.3 },
  mouse: { flow: 3.0, rx: 2.0 },
};

export function newState() {
  return { v: 1, items: {}, base: { flow: null, rx: null, flowN: 0, rxN: 0 }, bigrams: {}, days: {}, trials: [], settings: {} };
}

export function newItem(now) {
  return { n: 0, pn: 0, win: [], acc: 0.5, rx: null, flow: null, rxN: 0, flowN: 0, hints: 0, conf: {}, errs: {}, last: 0, intro: now, box: 0, due: 0, cold: [], lvl4Day: null };
}

/** Practice day (YYYY-MM-DD) for a timestamp; the day rolls over at 4 AM local time. */
export function dayOf(ts, params = PARAMS) {
  const d = new Date(ts - params.dayStartHour * 3600e3);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const DAY_MS = 86400e3;

function ewmaLog(prev, n, ms, params) {
  const x = Math.log(Math.min(params.maxMs, Math.max(params.minMs, ms)));
  if (prev == null) return x;
  let alpha = Math.max(1 / (n + 1), params.latAlpha);
  if (ms > Math.exp(prev) * params.outlierFactor) alpha /= 4; // a pause: believe it only a little
  return prev + alpha * (x - prev);
}

/** Baselines: geometric-mean ms for a plain letter in running text and for a prompted letter. */
export function baselines(state, params = PARAMS) {
  return {
    flow: state.base.flow != null ? Math.exp(state.base.flow) : params.defaultFlowBase,
    rx: state.base.rx != null ? Math.exp(state.base.rx) : params.defaultRxBase,
    measured: state.base.rxN >= 10,          // the prompted-letter baseline (the Baseline block)
    measuredAt: state.base.rxAt ?? null,      // when it was last measured (re-measured weekly)
    flowMeasured: state.base.flowN >= 30,     // the running-text baseline (any typing drill)
  };
}

/** Update a baseline with one plain-letter observation. */
export function recordBaseline(state, mode, ms, params = PARAMS, now = null) {
  const kind = mode === 'flow' ? 'flow' : 'rx';
  state.base[kind] = ewmaLog(state.base[kind], Math.min(state.base[kind + 'N'], 40), ms, { ...params, latAlpha: 0.05 });
  state.base[kind + 'N']++;
  if (kind === 'rx' && now != null) state.base.rxAt = now;
}

/** Target time for an item in a mode, in ms. */
export function targetMs(state, def, mode, params = PARAMS) {
  const b = baselines(state, params);
  const cls = CLASS_TARGET[def.cls] ?? CLASS_TARGET.layer;
  if (mode === 'flow') return b.flow * cls.flow;
  // A sequence ('g g', 'Space f f'): the prompted time for its first step, then running time for the rest.
  const extraSteps = Math.max(0, (def.steps?.length ?? 1) - 1);
  return b.rx * cls.rx + extraSteps * b.flow * cls.flow;
}

/**
 * Record one attempt. `obs`: { ok, ms, mode: 'cold'|'rx'|'flow', hinted?, got?, cls? }.
 * Returns what changed: { levelBefore, levelAfter, coldResult? }.
 */
export function record(state, def, obs, now, params = PARAMS) {
  const it = (state.items[def.id] ??= newItem(now));
  const levelBefore = levelOf(state, def, now, params);
  const mode = obs.mode === 'cold' ? 'rx' : obs.mode;
  const clean = obs.ok && !obs.hinted; // right first time, unaided
  // Accuracy is judged only in the modes the item is scored in. A navigation key pressed inside
  // the editing drill cannot be "wrong", so it must not count as a right answer either: there it
  // only contributes a time.
  const scored = (def.modes ?? ['rx']).includes(mode);
  const prompted = obs.mode === 'rx' || obs.mode === 'cold';
  if (prompted) it.pn = (it.pn ?? it.n) + 1;

  if (scored) {
    it.n++;
    if (obs.hinted) it.hints++;
    // An introduction (the keys were on screen from the start) is neither a recall nor a miss.
    if (!obs.intro) {
      it.win.push(clean ? 1 : 0);
      if (it.win.length > params.window) it.win.shift();
      it.acc += params.accAlpha * ((clean ? 1 : 0) - it.acc);
    }
    if (!obs.ok) {
      if (obs.got) it.conf[obs.got] = (it.conf[obs.got] ?? 0) + 1;
      if (obs.cls) it.errs[obs.cls] = (it.errs[obs.cls] ?? 0) + 1;
    }
  }
  if (obs.ok && !obs.hinted && Number.isFinite(obs.ms)) {
    it[mode] = ewmaLog(it[mode], it[mode + 'N'], obs.ms, params);
    it[mode + 'N']++;
  }
  it.last = now;

  let coldResult;
  if (obs.mode === 'cold') {
    const pass = clean && obs.ms <= coldLimitMs(state, def, params);
    it.cold.push([dayOf(now, params), pass ? 1 : 0, Math.round(obs.ms ?? 0)]);
    if (it.cold.length > 12) it.cold.shift();
    it.box = pass ? Math.min(params.ladder.length, it.box + 1) : Math.max(0, it.box - 1);
    const days = pass ? params.ladder[Math.min(it.box, params.ladder.length) - 1] : 1;
    it.due = startOfDay(now, params) + days * DAY_MS;
    coldResult = pass ? 'pass' : clean ? 'slow' : 'fail';
  } else if (prompted && !it.due) {
    it.due = startOfDay(now, params) + DAY_MS; // first prompted today: first cold check tomorrow
  }

  state.trials.push([now, def.id, clean ? 1 : 0, Math.round(obs.ms ?? 0), obs.mode[0], obs.ok ? '' : (obs.got ?? ''), obs.cls ?? '']);
  if (state.trials.length > 6000) state.trials.splice(0, state.trials.length - 5000);
  const day = (state.days[dayOf(now, params)] ??= { trials: 0, clean: 0, ms: 0 });
  day.trials++;
  if (clean) day.clean++;
  if (Number.isFinite(obs.ms)) day.ms += Math.min(obs.ms, params.maxMs);

  const levelAfter = levelOf(state, def, now, params);
  if (levelAfter >= 4 && it.lvl4Day == null) it.lvl4Day = dayOf(now, params); // first day ever fluent
  return { levelBefore, levelAfter, coldResult };
}

/** A cold check passes only if it is right first time and within this many ms. */
export function coldLimitMs(state, def, params = PARAMS) {
  return targetMs(state, def, 'rx', params) * params.coldPassFactor;
}

/** Can a prompt-and-press drill ask for this item at all? (Mouse items cannot be.) */
export function promptable(def) {
  return (def.modes ?? ['rx']).includes('rx') && !(def.sig ?? '').startsWith('~');
}

function startOfDay(ts, params) {
  const d = new Date(ts - params.dayStartHour * 3600e3);
  d.setHours(0, 0, 0, 0);
  return d.getTime() + params.dayStartHour * 3600e3;
}

/** First-try accuracy over the remembered window, and how many attempts it covers. */
export function windowAccuracy(it) {
  if (!it || !it.win.length) return { acc: 0, n: 0 };
  return { acc: it.win.reduce((s, x) => s + x, 0) / it.win.length, n: it.win.length };
}

/** Geometric-mean latency for a mode, or null if not yet measured. */
export function latencyMs(it, mode) {
  return it && it[mode] != null ? Math.exp(it[mode]) : null;
}

/**
 * Mastery level 0-5.
 *  0 unseen · 1 introduced · 2 recalls it unaided · 3 accurate · 4 fluent (accurate and at target speed)
 *  5 retained: fluent, and passed cold checks on two later days.
 */
export function levelOf(state, def, now, params = PARAMS) {
  const it = state.items[def.id];
  if (!it || it.n === 0) return 0;
  const { acc, n } = windowAccuracy(it);
  const L = params.level;
  const recent = it.win.slice(-L.recallN);
  const recalls = recent.length >= L.recallN && recent.reduce((s, x) => s + x, 0) / recent.length >= L.recallAcc;
  if (!recalls) return 1;
  if (!(n >= L.accurateN && acc >= L.accurateAcc)) return 2;
  const modes = def.modes ?? ['rx'];
  // Fluent: at target in every mode that has been measured, and at least one mode has been.
  // (A mode with no samples yet, such as a capital never met in running text, does not block.)
  const measured = modes.filter((m) => latencyMs(it, m) != null && it[m + 'N'] >= 5);
  const fast = measured.length > 0 && measured.every((m) => latencyMs(it, m) <= targetMs(state, def, m, params));
  if (!fast) return 3;
  // Retained: two passes on later days, counted from the most recent failed check onwards.
  const lastFail = it.cold.map(([, ok]) => ok).lastIndexOf(0);
  const passedDays = new Set(it.cold.slice(lastFail + 1).filter(([d, ok]) => ok && (it.lvl4Day == null || d > it.lvl4Day)).map(([d]) => d));
  return passedDays.size >= 2 ? 5 : 4;
}

/**
 * Excess cost of an item in units of its own target time: how much slower than target it is,
 * plus what its errors cost. Zero means "nothing to gain by practising this".
 */
export function need(state, def, params = PARAMS) {
  const it = state.items[def.id];
  const modes = def.modes ?? ['rx'];
  if (!it || it.n === 0) return params.priorSlow - 1 + 0.5 * params.errorCostTargets;
  // Slowness in each measured mode; a mode with no samples yet borrows the measured one's value,
  // and only an item with no timing at all gets the "assumed slow" prior.
  const known = modes.map((m) => {
    const ms = latencyMs(it, m);
    const t = targetMs(state, def, m, params);
    return ms == null ? null : Math.max(0, ms - t) / t;
  }).filter((x) => x != null);
  const slow = known.length ? Math.max(...known) : params.priorSlow - 1;
  return slow + (1 - accuracyEstimate(it)) * params.errorCostTargets;
}

/** True when need() is resting on an assumption, not a timing (shown as "assumed" in the interface). */
export function needIsAssumed(state, def) {
  const it = state.items[def.id];
  return !it || (def.modes ?? ['rx']).every((m) => it[m] == null);
}

/** Best estimate of first-try accuracy: the recent window once it has five tries, else the smoothed value. */
export function accuracyEstimate(it) {
  if (!it) return 0.5;
  return it.win.length >= 5 ? it.win.reduce((s, x) => s + x, 0) / it.win.length : it.acc;
}

/** Ranking weight for choosing the next item: need × sqrt(real-world frequency) × uncertainty × due. */
export function priority(state, def, now, params = PARAMS) {
  const it = state.items[def.id];
  const n = it?.n ?? 0;
  const due = it && it.due && now >= it.due ? params.dueBoost : 1;
  return Math.sqrt(def.weight ?? 1) * (need(state, def, params) + params.floorNeed) * (1 + 1 / Math.sqrt(n + 1)) * due;
}

/** Items whose cold check is due (seen before, not yet checked today). */
export function dueItems(state, defs, now, params = PARAMS) {
  const today = dayOf(now, params);
  const dayStart = startOfDay(now, params);
  return defs.filter((d) => {
    const it = state.items[d.id];
    if (!it || !promptable(d) || (it.pn ?? it.n) === 0 || !it.due || now < it.due) return false;
    if (it.cold.some(([day]) => day === today)) return false;
    return it.last < dayStart; // practised earlier today: a check now would not be cold
  });
}

// ---------------------------------------------------------------- choosing what to ask

/**
 * Deterministic random numbers, so sessions can be replayed in tests.
 * mulberry32 (Tommy Ettinger, CC0), in the JavaScript form published in bryc/code (public domain).
 */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function weightedPick(items, weights, rand) {
  const total = weights.reduce((s, w) => s + w, 0);
  if (!(total > 0)) return items[Math.floor(rand() * items.length)];
  let r = rand() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

/**
 * The working set for a deck: every item already started, plus new ones (in deck order, which is
 * most-useful-first) while fewer than `workingSet` items are still below level 2 (not yet
 * recalled unaided four times in the last five). So a new item enters as soon as an old one settles.
 * Returns { active, introduced } where `introduced` are items being shown for the first time.
 */
export function workingSet(state, defs, now, params = PARAMS, { maxNew = 2 } = {}) {
  const promptedN = (d) => { const it = state.items[d.id]; return it ? (it.pn ?? it.n) : 0; };
  const started = defs.filter((d) => promptedN(d) > 0);
  let learning = started.filter((d) => levelOf(state, d, now, params) < 2).length;
  const introduced = [];
  for (const d of defs) {
    if (learning >= params.workingSet || introduced.length >= maxNew) break;
    if (promptedN(d) > 0) continue;
    introduced.push(d);
    learning++;
  }
  return { active: [...started, ...introduced], introduced };
}

/**
 * A queue that serves the next item for a reaction drill.
 *  - picks by priority from the active set, never the same item twice in a row;
 *  - a missed item is re-asked after a few others until it is right twice running;
 *  - a slow-but-right item is re-asked once.
 */
export function makeQueue(state, defs, { now, rand, params = PARAMS, length = 30, grow = false }) {
  const pending = []; // { def, at } re-asks scheduled for a position
  const dropped = new Set();   // items taken out of this block (skipped, or no longer visible to the page)
  const slowAsked = new Set(); // items that have had their one slow re-ask
  const live = (list) => list.filter((d) => !dropped.has(d.id));
  // With `grow`, the pool is the deck's working set, recomputed each pick: new items join mid-drill.
  const poolNow = () => {
    const all = live(defs);
    if (!grow) return all;
    const { active } = workingSet(state, all, now(), params, { maxNew: 1 });
    return active.length >= 3 ? active : all.slice(0, Math.min(all.length, 3));
  };
  const OVERTIME = 12; // re-asks owed at the end are served for at most this many more prompts
  const streak = new Map();
  let pos = 0;
  let last = null;
  const between = ([lo, hi]) => lo + Math.floor(rand() * (hi - lo + 1));
  return {
    get position() { return pos; },
    get length() { return length; },
    done() { return live(defs).length === 0 || pos >= length + OVERTIME || (pos >= length && !pending.some((p) => p.must)); },
    /** Take an item out of this block (it stays in the record). */
    drop(def) {
      dropped.add(def.id);
      for (let i = pending.length - 1; i >= 0; i--) if (pending[i].def.id === def.id) pending.splice(i, 1);
    },
    next() {
      if (live(defs).length === 0) return null;
      pending.sort((a, b) => a.at - b.at);
      const overtime = pos >= length; // past the planned length: only finish the owed re-asks
      let dueIdx = pending.findIndex((p) => (overtime ? p.must : p.at <= pos) && p.def.id !== last);
      if (dueIdx < 0 && overtime) dueIdx = pending.findIndex((p) => p.must);
      let def;
      if (dueIdx >= 0) def = pending.splice(dueIdx, 1)[0].def;
      else {
        const all = poolNow();
        const pool = all.filter((d) => d.id !== last || all.length === 1);
        def = weightedPick(pool, pool.map((d) => priority(state, d, now(), params)), rand);
      }
      last = def.id;
      pos++;
      return def;
    },
    /** Tell the queue how the last item went so it can schedule a re-ask. */
    report(def, { ok, ms, hinted }) {
      const target = targetMs(state, def, 'rx', params);
      if (!ok || hinted) {
        streak.set(def.id, 0);
        if (!pending.some((p) => p.def.id === def.id)) pending.push({ def, at: pos + between(params.lapseGap), must: true });
      } else {
        const s = (streak.get(def.id) ?? 2) + 1;
        streak.set(def.id, s);
        if (s < 2) pending.push({ def, at: pos + between(params.lapseGap), must: true });
        else if (ms > target * params.slowFactor && !slowAsked.has(def.id) && !pending.some((p) => p.def.id === def.id)) {
          slowAsked.add(def.id); // once per item per block, or an accurate-but-slow learner never sees anything else
          pending.push({ def, at: pos + between(params.slowGap), must: false });
        }
      }
    },
  };
}

// ---------------------------------------------------------------- transitions (running text)

/** Record the time from one item to the next in running text; keeps the table small. */
export function recordBigram(state, prevId, curId, ms, params = PARAMS) {
  const key = prevId + '\u0001' + curId;
  const b = (state.bigrams[key] ??= { m: null, n: 0 });
  b.m = ewmaLog(b.m, b.n, ms, params);
  b.n++;
  const keys = Object.keys(state.bigrams);
  if (keys.length > 900) {
    keys.sort((x, y) => state.bigrams[x].n - state.bigrams[y].n).slice(0, 300).forEach((k) => delete state.bigrams[k]);
  }
}

/** Transitions that are slow relative to how fast the second key usually is. Worst first. */
export function slowTransitions(state, { minN = 4, top = 8 } = {}) {
  const out = [];
  for (const [key, b] of Object.entries(state.bigrams)) {
    if (b.n < minN || b.m == null) continue;
    const [prev, cur] = key.split('\u0001');
    const own = state.items[cur]?.flow;
    if (own == null) continue;
    const ratio = Math.exp(b.m - own);
    if (ratio > 1.25) out.push({ prev, cur, ms: Math.exp(b.m), ratio, n: b.n });
  }
  return out.sort((a, b) => b.ratio * Math.log(b.n + 1) - a.ratio * Math.log(a.n + 1)).slice(0, top);
}

// ---------------------------------------------------------------- reading the record

/** Pairs the learner mixes up: [{ id, got, count }], most frequent first. Recent trials only. */
export function confusions(state, { since = 0, min = 2, top = 10 } = {}) {
  const counts = new Map();
  for (const [ts, id, clean, , , got] of state.trials) {
    if (ts < since || clean || !got) continue;
    const k = id + '\u0001' + got;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()].filter(([, c]) => c >= min)
    .map(([k, count]) => ({ id: k.split('\u0001')[0], got: k.split('\u0001')[1], count }))
    .sort((a, b) => b.count - a.count).slice(0, top);
}

/** Error classes in recent trials: { 'layer-miss': 7, ... }. */
export function errorClasses(state, { since = 0, prefix = '' } = {}) {
  const out = {};
  for (const [ts, id, clean, , , , cls] of state.trials) {
    if (ts < since || clean || !cls || !id.startsWith(prefix)) continue;
    out[cls] = (out[cls] ?? 0) + 1;
  }
  return out;
}

/**
 * Where the time goes: each item's share of the total expected excess cost of real work,
 * weight × need × target. Sorted, largest first. This is the "what to fix" chart.
 */
export function costBreakdown(state, defs, now, params = PARAMS) {
  const rows = defs.map((d) => {
    const mode = (d.modes ?? ['rx'])[0];
    const t = targetMs(state, d, mode, params);
    return { def: d, level: levelOf(state, d, now, params), need: need(state, d, params), cost: (d.weight ?? 1) * need(state, d, params) * t };
  });
  const total = rows.reduce((s, r) => s + r.cost, 0) || 1;
  return rows.map((r) => ({ ...r, share: r.cost / total })).sort((a, b) => b.cost - a.cost);
}

/** Summary of a set of items: counts per level and the fraction at level >= 3. */
export function deckProgress(state, defs, now, params = PARAMS) {
  const levels = [0, 0, 0, 0, 0, 0];
  for (const d of defs) levels[levelOf(state, d, now, params)]++;
  const solid = levels[3] + levels[4] + levels[5];
  return { levels, solid, total: defs.length, fraction: defs.length ? solid / defs.length : 0 };
}
