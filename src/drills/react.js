// Reaction drill: a prompt appears ("{", "word right", "snap left"), the hands produce it.
// This is the drill that teaches and tests the mapping itself, for any deck.
//
//   mode 'learn'  items come from a priority queue; misses and slow answers are re-asked;
//                 new items start with the route shown, then the hint only appears on hesitation
//   mode 'cold'   a fixed list, one unaided attempt each, no re-asks: the day's retention check
//   mode 'plain'  the same shape as 'cold' but recorded as ordinary practice (used for the baseline)
//
// It is also the reference for how a drill is written (see drills/README.md).

import { h, mount, fmtMs, fmtPct, median } from '../ui.js';
import { createBoard } from '../board.js';
import { bestPath, resolve, describePath, comboFor } from '../resolve.js';
import { classify, ERROR_CLASSES } from '../diagnose.js';
import { makeQueue, targetMs, coldLimitMs, PARAMS } from '../model.js';
import { available } from '../items.js';
import { prettySig } from '../signature.js';
import { keyName, LAYER_HOLD, PLAIN_MODS, KEYS } from '../layout.js';

const MIN_RT = 110;      // anything faster than this after a prompt is a leftover press, not an answer
const GAP_MS = 220;      // blank time between trials
const UNSEEN_MS = 9000;  // how long to wait for a key the browser may be keeping before offering to skip it
const STUCK_PRESSES = 3; // wrong presses on one prompt before the drill offers to move on
const ROLL_GRACE = 90;   // ms to wait for the keyboard's layer report after the layer thumb comes up
// The thumb key that is Alt and nothing else (the cheat sheet's key for Excel's ribbon), from the layout tables.
const THUMB_ALT = PLAIN_MODS.find((p) => p.mod === 'Alt' && KEYS[p.key].thumb)?.key ?? null;

export function createReactDrill(ctx, opts) {
  const { defs, mode = 'learn', length = 30, title = 'Recall', grow = false, onDone } = opts;
  const params = ctx.params ?? PARAMS;
  const queue = mode !== 'learn'
    ? fixedQueue(defs)
    : makeQueue(ctx.state, defs, { now: ctx.now, rand: ctx.rand, params, grow, length: grow ? length : Math.max(length, defs.length) });

  const el = h('div.drill.react');
  const promptEl = h('div.prompt');
  const subEl = h('div.sub');
  const fbEl = h('div.feedback');
  const routeEl = h('div.route');
  const boardWrap = h('div.board-wrap');
  mount(el, h('div.stage', promptEl, subEl, routeEl, fbEl), boardWrap);
  const board = createBoard(boardWrap);

  const stats = { trials: 0, clean: 0, times: [], errors: {}, levelUps: [], cold: { pass: 0, slow: 0, fail: 0 }, offPath: 0, missed: new Map(), unseen: [], skipped: [], dropped: 0 };
  let cur = null;        // the trial in progress
  let trialNo = 0;
  let hintTimer = null;
  let skipTimer = null;
  let gapTimer = null;
  let rollTimer = null;
  let started = false;
  let finished = false;

  const linked = () => Boolean(ctx.hid?.linked);
  // Items the page itself cannot see are checked through the USB link when there is one.
  const viaLink = (def) => linked() && (def.needs === 'hid' || (def.needs === 'os' && !ctx.caps().keyboardLock));

  function pathOf(def, sig) {
    return bestPath(sig, def.layer);
  }

  function hintText(def, step, sig, path) {
    if (def.routeText?.[step]) return def.routeText[step];
    if (def.altTap && step === 0) return `tap the thumb Alt, let go, then ${prettySig(sig).split(' + ').pop().toLowerCase()}`;
    const text = describePath(path);
    // Esc has a combo of its own on this layout (the cheat sheet's way out of insert mode).
    return sig === 'Escape' && !def.combo && comboFor(sig) ? `${text}, or J + K together` : text;
  }

  const unverifiedNote = (def) => (def.verified === false ? '  (binding from memory, not checked at its source)' : '');

  function showHint() {
    if (!cur) return;
    const sig = cur.steps[cur.step];
    let path = cur.def.route?.[cur.step] ?? pathOf(cur.def, sig);
    // Ribbon keys: light the thumb Alt and the letter as two taps, not a held chord.
    if (cur.def.altTap && cur.step === 0 && path && THUMB_ALT != null) path = { layer: 'BASE', holds: [], tap: path.tap, taps: [THUMB_ALT, path.tap] };
    cur.hinted = true;
    board.show({ layer: path?.layer ?? cur.def.layer ?? 'BASE', path });
    routeEl.textContent = hintText(cur.def, cur.step, sig, path);
    routeEl.classList.add('on');
    subEl.textContent = cur.keysText + unverifiedNote(cur.def);
  }

  function hideHint() {
    board.show({ layer: 'BASE', quiet: true, pressed: ctx.hid?.pressed ?? null });
    routeEl.textContent = '';
    routeEl.classList.remove('on');
  }

  function clearTimers() {
    clearTimeout(hintTimer);
    clearTimeout(skipTimer);
    clearTimeout(rollTimer);
  }

  function armTimers(def, isNew) {
    if (mode === 'learn' && !isNew && !cur.hinted) {
      const wait = Math.max(2000, targetMs(ctx.state, def, 'rx', params) * 2.5);
      hintTimer = setTimeout(showHint, wait);
    }
    // A key the browser or the OS keeps never arrives, and the drill would wait for ever. After a
    // while, offer a way out; taking it leaves the item out in this browser from now on.
    if (def.needs !== 'page') skipTimer = setTimeout(offerUnseen, UNSEEN_MS);
  }

  function nextTrial() {
    clearTimers();
    if (queue.done()) return finish();
    // Skip anything the page can no longer check (fullscreen was left, the link dropped).
    let def = queue.next();
    while (def && !available(def, ctx.caps())) {
      queue.drop?.(def);
      stats.dropped++;
      if (queue.done()) return finish();
      def = queue.next();
    }
    if (!def) return finish();
    const steps = def.steps ?? [def.sig];
    cur = { def, steps, step: 0, t0: null, hinted: false, intro: false, failed: false, got: null, cls: null, wrongs: 0, offer: null, away: false, altTapped: null, pendingTap: null };
    trialNo++;
    el.dataset.expect = steps[0]; // what the drill is waiting for (read by the end-to-end tests)
    el.dataset.item = def.id;
    el.dataset.trial = `${trialNo}.0`;
    promptEl.textContent = def.prompt;
    promptEl.className = 'prompt' + ([...def.prompt].length <= 2 ? ' glyph' : '');
    const rec = ctx.state.items[def.id];
    const prompted = rec ? (rec.pn ?? rec.n) : 0;
    const isNew = mode === 'learn' && prompted < 2;
    // For an application shortcut the binding itself is part of what is being learned, so the
    // keys are shown only with the hint. For the layout's own decks the keys are the question.
    cur.keysText = def.sub ?? (steps.length > 1 || def.source ? steps.map(prettySig).join('  then  ') : '');
    subEl.textContent = def.source ? unverifiedNote(def).trim() : cur.keysText;
    fbEl.textContent = '';
    fbEl.className = 'feedback';
    hideHint();
    if (isNew) { cur.intro = true; showHint(); }
    ctx.hud?.({ position: queue.position, length: queue.length, acc: stats.trials ? stats.clean / stats.trials : null, ms: median(stats.times) });
    requestAnimationFrame(() => {
      if (!cur || cur.def !== def) return;
      cur.t0 = performance.now();
      armTimers(def, isNew);
    });
  }

  function offerUnseen() {
    if (!cur || cur.offer) return;
    cur.offer = 'unseen';
    fbEl.className = 'feedback';
    fbEl.textContent = linked()
      ? 'Nothing has arrived from the keyboard for this one. Tap Space to leave it out from now on.'
      : 'Nothing has arrived. If you pressed it, this browser is not handing that key to the page: tap Space to leave it out from now on.';
  }

  function advance() {
    cur = null;
    delete el.dataset.expect;
    gapTimer = setTimeout(nextTrial, GAP_MS);
  }

  function skipUnseen() {
    clearTimers();
    ctx.markUnseen?.(cur.def.sig);
    stats.unseen.push(cur.def);
    queue.drop?.(cur.def);
    advance();
  }

  // The learner cannot produce it even with the keys shown: record the miss and move on.
  function skipStuck(t) {
    stats.skipped.push(cur.def);
    queue.drop?.(cur.def);
    settle(false, t);
  }

  function settle(ok, t) {
    clearTimers();
    const def = cur.def;
    const ms = ok ? t - cur.t0 : null;
    const obs = { ok, ms, mode: mode === 'cold' ? 'cold' : 'rx', hinted: cur.hinted && ok, intro: cur.intro && ok, got: cur.got, cls: cur.cls };
    const res = ctx.record(def, obs);
    stats.trials++;
    const clean = ok && !cur.hinted;
    if (clean) { stats.clean++; stats.times.push(ms); }
    if (!ok) {
      stats.errors[cur.cls ?? 'other'] = (stats.errors[cur.cls ?? 'other'] ?? 0) + 1;
      stats.missed.set(def.id, def);
    }
    if (res?.levelAfter > res?.levelBefore) stats.levelUps.push({ def, from: res.levelBefore, to: res.levelAfter });
    if (res?.coldResult) {
      stats.cold[res.coldResult]++;
      if (res.coldResult === 'slow') {
        fbEl.className = 'feedback';
        fbEl.textContent = `${fmtMs(ms)}: right, but over the ${fmtMs(coldLimitMs(ctx.state, def, params))} limit, so it does not count as held`;
      }
    }
    queue.report?.(def, { ok, ms, hinted: cur.hinted });
    advance();
  }

  function pass(t) {
    if (cur.failed) return settle(false, t);
    fbEl.className = 'feedback good';
    fbEl.textContent = cur.hinted ? 'with the keys shown' : fmtMs(t - cur.t0);
    settle(true, t);
  }

  function wrong(got, t, cls) {
    if (!cur.failed) {
      cur.failed = true;
      cur.got = got;
      cur.cls = cls.cls;
    }
    cur.wrongs++;
    fbEl.className = 'feedback bad';
    const text = `${got.startsWith('[') ? got : prettySig(got)} · ${ERROR_CLASSES[cls.cls] ?? ''}${cls.detail ? ' (' + cls.detail + ')' : ''}`;
    if (cur.wrongs >= STUCK_PRESSES && cur.steps[cur.step] !== 'Escape') {
      cur.offer = 'stuck';
      fbEl.textContent = `${text}  ·  Tap Esc to skip this one.`;
    } else fbEl.textContent = text;
    showHint();
    cur.hinted = true;
  }

  // With the keyboard linked, check that the designed keys were the ones used. The firmware
  // reports a key's physical press at once but sends a tap-hold key's keystroke only when tap or
  // hold is decided, so "the key used" is any key that is down or was released a moment ago.
  function offRoute(def, sig, step) {
    const hid = ctx.hid;
    if (!hid || !hid.linked || hid.lastDown == null) return null;
    const used = (k) => hid.pressed.has(k) || hid.recentlyDown(k);
    if (def.combo) {
      if (step > 0) return null; // the combo is pressed once, before the first character
      const since = cur?.t0 ?? 0;
      return def.combo.every((k) => (hid.downAt.get(k) ?? -1) >= since) ? null : `[${keyName(hid.lastDown)}]`;
    }
    const combo = comboFor(sig);
    if (combo && combo.keys.every(used)) return null; // Esc made with J + K is the cheat sheet's own route
    const routes = resolve(sig, { limit: 6, layer: def.layer });
    if (!routes.length) return null;
    const best = routes[0];
    const fits = routes.filter((r) => r.cost <= best.cost + 0.05)
      .some((r) => (r.tap === hid.lastDown || used(r.tap)) && r.holds.every((hd) => used(hd.key)));
    return fits ? null : `[${keyName(hid.lastDown)}]`;
  }

  function onKeyDown(ev) {
    if (!started) {
      if (!ev.repeat && (ev.sig === 'Space' || ev.sig === 'Enter')) begin();
      return;
    }
    if (!cur || cur.t0 == null || ev.repeat) return;
    const want = cur.steps[cur.step];
    // Excel's ribbon keys: tap Alt, let go, then the letters. The bare Alt has no signature.
    if (cur.def.altTap && cur.step === 0 && ev.key === 'Alt') { cur.altTapped = ev.t; return; }
    if (ev.sig == null || ev.t - cur.t0 < MIN_RT) return;
    if (cur.offer === 'unseen' && ev.sig === 'Space' && want !== 'Space') return skipUnseen();
    if (ev.sig === 'Escape' && want !== 'Escape') {
      if (cur.offer === 'stuck') skipStuck(ev.t);
      return; // otherwise a lone Esc is the first half of the exit, not an answer
    }
    if (viaLink(cur.def)) return; // judged from the keyboard's own reports (onHid), not from what leaks through
    let got = ev.sig;
    if (cur.def.altTap && cur.step === 0 && cur.altTapped != null && ev.t - cur.altTapped < 2500 && `A-${ev.sig}` === want) got = want;
    if (got === want) {
      const off = offRoute(cur.def, want, cur.step);
      if (off && !cur.failed) {
        stats.offPath++;
        wrong(off, ev.t, { cls: 'base-reach', detail: `the trained route is ${describePath(pathOf(cur.def, want))}` });
        return; // ask for it again by the designed route
      }
      stepDone(ev.t);
    } else {
      wrong(ev.sig, ev.t, classify(want, ev.sig, cur.def.layer));
    }
  }

  function stepDone(t) {
    cur.step++;
    cur.pendingTap = null;
    if (cur.step < cur.steps.length) {
      el.dataset.expect = cur.steps[cur.step];
      el.dataset.trial = `${trialNo}.${cur.step}`;
      if (cur.hinted) showHint();
      else if (!cur.failed) { // show how far into the sequence we are
        fbEl.className = 'feedback';
        fbEl.textContent = `${cur.steps.slice(0, cur.step).map(prettySig).join('  ')}  …  (${cur.step} of ${cur.steps.length})`;
      }
      return;
    }
    pass(t);
  }

  // Items the page cannot see are checked by physical key when linked. A key on a thumb layer
  // counts only once the keyboard reports that layer: a press where the thumb comes up first is
  // a roll, and the board then sends the thumb's own tap and the base key instead.
  function onHid(ev) {
    board.press(ctx.hid.pressed);
    if (!started || !cur || cur.t0 == null) return;
    const def = cur.def;
    if (!viaLink(def)) return;
    const want = cur.steps[cur.step];
    const path = def.route?.[cur.step] ?? pathOf(def, want);
    if (!path) return;
    const holdsDown = () => path.holds.every((hd) => ctx.hid.pressed.has(hd.key));
    const layerKey = path.layer !== 'BASE' ? LAYER_HOLD[path.layer] : null;
    if (ev.kind === 'down') {
      if (path.holds.some((hd) => hd.key === ev.key)) return; // a hold key going down: wait for the tap
      if (ev.t - cur.t0 < MIN_RT) return;
      if (ev.key !== path.tap) return wrong(`[${keyName(ev.key)}]`, ev.t, { cls: 'other', detail: '' });
      if (!holdsDown()) return wrong(`[${keyName(ev.key)}]`, ev.t, { cls: 'layer-miss', detail: 'the hold key was not down' });
      if (path.layer === 'BASE' || ctx.hid.layer === path.layer) return stepDone(ev.t);
      cur.pendingTap = ev.t; // wait for the keyboard to say the layer came on
    } else if (ev.kind === 'layer') {
      if (cur.pendingTap != null && ev.layer === path.layer) { clearTimeout(rollTimer); stepDone(cur.pendingTap); }
    } else if (ev.kind === 'up' && cur.pendingTap != null && ev.key === layerKey) {
      // The thumb came up and no layer was reported: give the report a moment, then call it a roll.
      const trial = cur;
      rollTimer = setTimeout(() => {
        if (cur === trial && cur.pendingTap != null) {
          cur.pendingTap = null;
          wrong(`[${keyName(path.tap)}]`, performance.now(), { cls: 'layer-miss', detail: `${keyName(layerKey)} came up before the key did, so ${path.layer} never came on` });
        }
      }, ROLL_GRACE);
    }
  }

  // The page lost focus (Alt+Tab, a notification, the OS taking a shortcut). Stop the clock.
  function onFocus(ev) {
    if (!started || !cur || cur.t0 == null) return;
    if (!ev.on) {
      clearTimeout(hintTimer);
      cur.away = true;
      return;
    }
    if (!cur.away) return;
    cur.away = false;
    // An OS-level item with no way to see it: the OS took the key. Offer the way out.
    if (cur.def.needs !== 'page' && !viaLink(cur.def)) return offerUnseen();
    if (cur.failed || cur.hinted) return;
    if (mode === 'cold') {
      // The prompt was read before leaving: this is no longer a cold attempt. Drop it unrecorded;
      // the item stays due and comes back next session.
      clearTimers();
      stats.dropped++;
      return advance();
    }
    cur.t0 = performance.now();
    armTimers(cur.def, false);
  }

  function begin() {
    started = true;
    el.classList.remove('waiting');
    nextTrial();
  }

  function finish() {
    if (finished) return;
    finished = true;
    clearTimers();
    clearTimeout(gapTimer);
    cur = null;
    onDone?.(summary());
  }

  function summary() {
    const cold = stats.cold;
    const coldN = cold.pass + cold.slow + cold.fail;
    return {
      kind: 'react', title, mode,
      trials: stats.trials, clean: stats.clean,
      accuracy: stats.trials ? stats.clean / stats.trials : null,
      medianMs: median(stats.times),
      errors: stats.errors, levelUps: stats.levelUps, cold, offPath: stats.offPath,
      missed: [...stats.missed.values()],
      lines: [
        `${stats.clean} of ${stats.trials} right first time, unaided (${fmtPct(stats.trials ? stats.clean / stats.trials : null)})`,
        `median ${fmtMs(median(stats.times))}`,
        ...(coldN ? [`Retention: ${cold.pass} held, ${cold.slow} right but over the time limit, ${cold.fail} wrong. "Held" means right first time within twice the item's target time.`] : []),
        ...(stats.unseen.length ? [`Left out, because nothing arrived for them: ${stats.unseen.map((d) => d.prompt).join(', ')}. Setup can bring them back.`] : []),
        ...(stats.skipped.length ? [`Skipped after repeated misses: ${stats.skipped.map((d) => d.prompt).join(', ')}. If the keys shown did not work, check that key in Setup's key test: the layout data may be wrong.`] : []),
        ...(stats.dropped ? [`${stats.dropped} prompt${stats.dropped === 1 ? ' was' : 's were'} dropped without scoring (the page lost focus, or could no longer see that key).`] : []),
      ],
    };
  }

  return {
    id: 'react', title, el,
    start() {
      el.classList.add('waiting');
      promptEl.textContent = title;
      promptEl.className = 'prompt title';
      subEl.textContent = mode === 'cold'
        ? `${defs.length} items, one try each, no hints. An item is held if it is right first time within twice its target time.`
        : mode === 'plain'
          ? `${defs.length} items, one try each, no hints.`
          : 'A new item shows its keys; after that the hint appears only if you hesitate. New items join as the old ones settle.';
      routeEl.textContent = 'Tap Space to start';
      routeEl.classList.add('on');
      board.show({ layer: defs[0]?.layer ?? 'BASE' });
    },
    onInput(ev) {
      if (finished) return;
      if (ev.type === 'key' && ev.phase === 'down') onKeyDown(ev);
      else if (ev.type === 'hid') onHid(ev);
      else if (ev.type === 'focus') onFocus(ev);
    },
    stop() {
      const s = summary();
      finished = true;
      clearTimers();
      clearTimeout(gapTimer);
      return s;
    },
  };
}

function fixedQueue(defs) {
  let pos = 0;
  const dropped = new Set();
  return {
    get position() { return pos; },
    get length() { return defs.length; },
    done: () => pos >= defs.length,
    next: () => {
      while (pos < defs.length && dropped.has(defs[pos].id)) pos++;
      return pos < defs.length ? defs[pos++] : null;
    },
    drop: (def) => dropped.add(def.id),
  };
}
