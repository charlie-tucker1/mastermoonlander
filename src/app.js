// The app shell: home, the drill runner, results, stats and setup.

import { h, mount, clear, fmtMs, fmtPct, LEVEL_NAMES } from './ui.js';
import { createStore } from './store.js';
import { createInput } from './input.js';
import { createHidLink } from './hid.js';
import { createBoard } from './board.js';
import { DRILLS } from './drills/index.js';
import { DECKS, ALL_ITEMS, deckById, available, itemById } from './items.js';
import {
  PARAMS, record as modelRecord, recordBaseline, baselines, levelOf, windowAccuracy, latencyMs, targetMs,
  costBreakdown, deckProgress, dueItems, errorClasses, confusions, rng, dayOf, needIsAssumed,
} from './model.js';
import { planNext, stageStatus, noteStage, estimateMinutes, shuffle } from './session.js';
import { bestPath, describePath } from './resolve.js';
import { advise, ERROR_CLASSES } from './diagnose.js';
import { prettySig } from './signature.js';
import { KEYS, LAYER_COLOUR } from './layout.js';

export function createApp(root) {
  const store = createStore();
  let state = store.load();
  const rand = rng((Date.now() ^ (Math.random() * 2 ** 31)) >>> 0);
  let screen = 'home';
  let run = null; // { drill, block, session }
  let lastEsc = 0;
  let hudState = {};

  const hid = createHidLink({
    layerMap: state.settings.layerMap ?? {},
    onStatus: () => { if (screen === 'setup' || screen === 'home') render(); },
    onEvent: (ev) => {
      if (ev.kind === 'layermap') { state.settings.layerMap = ev.map; store.save(state); return; }
      input.inject(ev);
    },
  });

  const input = createInput(onInput);
  const caps = () => ({ ...input.caps(), hid: hid.state.linked, unseen: state.settings.unseen ?? {} });

  const ctx = {
    get state() { return state; },
    params: PARAMS,
    now: () => Date.now(),
    rand,
    caps,
    hid: hid.state,
    hud: (s) => { hudState = { ...hudState, ...s }; paintHud(); },
    record(def, obs) {
      if (def.cls === 'letter' && obs.ok && !obs.hinted && Number.isFinite(obs.ms)) {
        recordBaseline(state, obs.mode === 'flow' ? 'flow' : 'rx', obs.ms, PARAMS, Date.now());
      }
      const res = modelRecord(state, def, obs, Date.now());
      store.save(state);
      return res;
    },
    save: () => store.save(state),
    /** This browser never delivered that key: leave its items out until the link or Setup says otherwise. */
    markUnseen(sig) {
      (state.settings.unseen ??= {})[sig] = dayOf(Date.now());
      store.save(state);
    },
  };

  // ------------------------------------------------------------------ input routing
  function onInput(ev) {
    if (ev.type === 'screen') { if (screen !== 'run') render(); else paintHud(); return; }
    if (screen === 'setup' && setupLog) setupLog(ev);
    if (screen === 'run' && run) {
      // Two Esc presses close together end the drill, unless Esc is the answer being asked for.
      if (ev.type === 'key' && ev.phase === 'down' && ev.key === 'Escape' && !ev.repeat && run.drill.el.dataset.expect !== 'Escape') {
        if (ev.t - lastEsc < 450) { endBlock(run.drill.stop(), true); return; }
        lastEsc = ev.t;
      }
      run.drill.onInput(ev);
      return;
    }
    // The result screen moves on with Space or Enter: a fresh press, not the tail of the drill's
    // last key or a key still held down.
    if (screen === 'result' && ev.type === 'key' && ev.phase === 'down' && !ev.repeat && (ev.sig === 'Space' || ev.sig === 'Enter')
      && performance.now() - (resultView?.shownAt ?? 0) > 800) continueSession();
  }

  // ------------------------------------------------------------------ running drills
  function startBlock(block, session = null) {
    const create = DRILLS[block.kind];
    if (!create) return;
    screen = 'run';
    hudState = { title: block.title, why: block.why };
    const drill = create(ctx, { ...block.opts, title: block.title, onDone: (summary) => endBlock(summary, false) });
    run = { drill, block, session };
    render();
    input.capture(true, { native: Boolean(drill.native) });
    drill.start();
  }

  function endBlock(summary, aborted) {
    if (!run) return;
    const { block, session } = run;
    input.capture(false);
    run = null;
    store.flush(state);
    if (session) session.done.push({ kind: block.kind, tag: block.tag, summary, aborted });
    if (noteStage(state, caps(), Date.now())) store.flush(state);
    screen = 'result';
    resultView = { block, summary, session, aborted, shownAt: performance.now() };
    render();
    input.capture(true, { only: ['Space', 'Enter'] });
  }

  let resultView = null;
  function continueSession() {
    if (screen !== 'result') return;
    const session = resultView?.session;
    input.capture(false);
    if (session && !resultView.aborted) {
      const next = planNext({ state, caps: caps(), now: Date.now(), rand, done: session.done, registry: DRILLS });
      if (next) return startBlock(next, session);
      state.settings.lastSessionDay = dayOf(Date.now());
      store.flush(state);
    }
    screen = 'home';
    resultView = null;
    render();
  }

  function startSession() {
    const session = { done: [], startedAt: Date.now() };
    const first = planNext({ state, caps: caps(), now: Date.now(), rand, done: session.done, registry: DRILLS });
    if (first) startBlock(first, session);
  }

  function practiceDeck(deck, kind) {
    const defs = deck.items.filter((d) => available(d, caps()));
    if (kind === 'react') {
      startBlock({ kind: 'react', tag: 'free', title: deck.title, why: deck.blurb, opts: { defs, mode: 'learn', grow: true, length: 36 } });
    } else if (kind === 'all') {
      startBlock({ kind: 'react', tag: 'free', title: `${deck.title}: everything`, why: 'Every item in the deck once, unaided.', opts: { defs: shuffle(defs, rand), mode: 'plain' } });
    } else {
      startBlock({ kind, tag: 'free', title: `${deck.title} in context`, why: deck.blurb, opts: { deck: deck.id, stage: deck.stage, minutes: 3 } });
    }
  }

  // ------------------------------------------------------------------ views
  let hudEls = null;
  function paintHud() {
    if (!hudEls) return;
    const { position, length, acc, ms, title, extra } = hudState;
    hudEls.title.textContent = title ?? '';
    hudEls.bar.style.width = length ? `${Math.min(100, (100 * (position ?? 0)) / length)}%` : '0%';
    hudEls.acc.textContent = acc == null ? '' : `${fmtPct(acc)} clean`;
    hudEls.ms.textContent = ms == null ? '' : fmtMs(ms);
    hudEls.extra.textContent = extra ?? '';
    const c = caps();
    hudEls.fs.textContent = c.keyboardLock ? 'Fullscreen + key lock' : c.fullscreen ? 'Fullscreen' : 'Go fullscreen';
  }

  function chip(text, on, title) {
    return h('span.chip' + (on ? '.on' : ''), { title }, text);
  }

  function viewRun() {
    const title = h('div.hud-title');
    const bar = h('div.bar-fill');
    const acc = h('span.hud-num');
    const ms = h('span.hud-num');
    const extra = h('span.hud-num');
    const fs = h('button.ghost', { onclick: async () => { await input.enterFullscreen(); paintHud(); } });
    hudEls = { title, bar, acc, ms, extra, fs };
    const view = h('div.run',
      h('div.hud', title, h('div.bar', bar), acc, ms, extra, fs,
        h('button.ghost', { onclick: () => run && endBlock(run.drill.stop(), true) }, 'End')),
      run.drill.el,
      h('div.footnote', 'Esc twice stops the drill. ', run.block.why ?? ''));
    paintHud();
    return view;
  }

  function viewResult() {
    const { summary: s, block, session, aborted } = resultView;
    // The mods lab gives its own verdict; everywhere else, one piece of advice at most.
    const tips = block.kind === 'mods' ? [] : advise(s.errors ?? {}, s.trials ?? 0);
    const errRows = Object.entries(s.errors ?? {}).sort((a, b) => b[1] - a[1]);
    return h('div.page.result',
      h('h1', block.title, aborted ? ' (stopped early)' : ''),
      h('div.cards',
        h('div.card', h('h3', 'Result'), ...(s.lines ?? []).map((l) => h('p', l)),
          s.offPath ? h('p.warn', `${s.offPath} right answers came from a different key than the trained route.`) : null),
        s.levelUps?.length ? h('div.card', h('h3', 'Moved up'),
          ...s.levelUps.slice(0, 12).map((u) => h('p', h('b', u.def.prompt), ` ${LEVEL_NAMES[u.from]} → ${LEVEL_NAMES[u.to]}`))) : null,
        errRows.length ? h('div.card', h('h3', 'Slips, by kind'),
          ...errRows.map(([cls, n]) => h('p', h('b', String(n)), ' × ', ERROR_CLASSES[cls] ?? cls)),
          ...tips.map((t) => h('p.tip', t.text))) : null,
        ...(s.cards ?? []).map((c) => h('div.card', h('h3', c.title), ...c.lines.map((l) => h('p', l))))),
      h('div.actions',
        h('button.primary', { onclick: continueSession }, session && !aborted ? 'Continue (Space)' : 'Done (Space)')));
  }

  function levelDots(defs) {
    const p = deckProgress(state, defs, Date.now());
    return h('div.levels', { title: p.levels.map((n, i) => `${LEVEL_NAMES[i]}: ${n}`).join(' · ') },
      ...p.levels.map((n, i) => (n ? h(`span.seg.l${i}`, { style: { flex: n } }) : null)));
  }

  function viewHome() {
    const now = Date.now();
    const c = caps();
    const { rows, current } = stageStatus(state, c, now);
    const usable = ALL_ITEMS.filter((d) => available(d, c) && d.deck !== 'letters');
    const due = dueItems(state, usable, now).length;
    const today = state.days[dayOf(now)];
    const started = usable.filter((d) => (state.items[d.id]?.n ?? 0) > 0);
    const costs = costBreakdown(state, started, now).filter((r) => r.need > 0.15).slice(0, 6);
    const blocked = ALL_ITEMS.filter((d) => !available(d, c)).length;
    const ua = globalThis.navigator?.userAgent ?? '';
    const hereOs = /Windows/.test(ua) ? 'windows' : /Linux|X11/.test(ua) ? 'linux' : null;
    // Application decks: this system's first, then the shared ones, then the other system's.
    const osRank = (d) => (d.os === hereOs ? 0 : d.os === 'any' || !d.os ? 1 : 2);
    const appDecks = DECKS.filter((d) => d.group === 'apps').sort((a, b) => osRank(a) - osRank(b));
    const base = baselines(state);
    return h('div.page.home',
      h('header',
        h('h1', 'Moonlander trainer'),
        h('nav',
          chip(c.keyboardLock ? 'fullscreen + key lock' : c.fullscreen ? 'fullscreen' : 'windowed', c.fullscreen, 'Fullscreen lets the page see tab shortcuts; with key lock, Alt+Tab and the Win key too.'),
          chip(c.hid ? 'keyboard linked' : 'keyboard not linked', c.hid, 'The USB link lets the trainer see which physical keys you press.'),
          h('button.ghost', { onclick: () => go('stats') }, 'Stats'),
          h('button.ghost', { onclick: () => go('setup') }, 'Setup'))),
      h('div.cards',
        h('div.card.today',
          h('h3', `Today · stage ${current.n}: ${current.title}`),
          h('p.muted', current.why),
          h('p', due ? `${due} retention checks due. ` : '', today ? `${today.trials} attempts today (${fmtPct(today.clean / Math.max(1, today.trials))} clean).` : 'Nothing done yet today.'),
          h('button.primary', { onclick: startSession }, `Start today's session (about ${estimateMinutes({ state, caps: c, now })} min)`),
          !base.measured ? h('p.muted', 'The first session starts with a one-minute baseline of plain letters.') : h('p.muted', `Your baseline: ${fmtMs(base.rx)} to answer a letter prompt, ${fmtMs(base.flow)} between letters in text${base.flowMeasured ? '' : ' (assumed until a typing drill measures it)'}.`),
          blocked ? h('p.muted', `${blocked} items are left out for now: they need fullscreen or the keyboard link (Setup), or are never asked live because the system would act on them (close window, lock screen).`) : null),
        h('div.card',
          h('h3', 'Stages'),
          ...rows.map((r) => h('div.stage-row' + (r.n === current.n ? '.current' : ''),
            h('span.stage-name', `${r.n}. ${r.title}`), levelDots(r.defs), h('span.muted', `${r.solid}/${r.total}`))),
          h('p.muted', 'A stage opens the next one when 80% of it is accurate (level 3). Grey: new. Green: fluent. Bright green: held on later days.')),
        h('div.card',
          h('h3', 'Where the time goes'),
          costs.length ? costs.map((r) => h('div.cost-row',
            h('span.cost-key', r.def.prompt), h('div.bar', h('div.bar-fill.warn', { style: { width: `${Math.round(r.share * 100)}%` } })),
            h('span.muted', `${Math.round(r.share * 100)}%${needIsAssumed(state, r.def) ? ' (assumed: not timed yet)' : ''} · ${describePath(bestPath(r.def.sig, r.def.layer))}`)))
            : h('p.muted', 'After a session, this lists the items costing you the most time in real work, biggest first.'),
          costs.length ? h('p.muted', 'An estimate: how far each item is from its target, times how often real work needs it.') : null)),
      h('h2', 'Practise a deck'),
      h('div.cards.decks', ...DECKS.filter((d) => !d.hidden && d.group !== 'apps').map(deckCard)),
      appDecks.length ? h('details.apps', { open: state.settings.appsOpen ? true : null, ontoggle: (e) => { state.settings.appsOpen = e.target.open; store.save(state); } },
        h('summary', `Application shortcuts (${appDecks.length} decks: editors, terminal, browser, desktop, Excel)`),
        h('p.muted', `Default shortcuts read from each application's own documentation or source (the source of every item is in src/content/appdecks.js). ${appDecks.flatMap((d) => d.items).filter((i) => i.verified === false).length} of them are from memory and are marked when their keys are shown. Decks for the other operating system are marked; this one looks like ${hereOs === 'windows' ? 'Windows' : hereOs === 'linux' ? 'Linux' : 'neither Windows nor Linux'}.`),
        h('div.cards.decks', ...appDecks.map(deckCard))) : null,
      store.error ? h('p.warn', 'Progress could not be saved in this browser: use Setup → Export.') : null);

    function deckCard(d) {
        const usableDefs = d.items.filter((x) => available(x, c));
        const otherOs = d.os && d.os !== 'any' && hereOs && d.os !== hereOs;
        return h('div.card.deck', { style: { '--layer': LAYER_COLOUR[d.layer] ?? LAYER_COLOUR.BASE } },
          h('h3', d.title, d.os && d.os !== 'any' ? h('span.chip.os', d.os === 'windows' ? 'Windows' : 'Linux', otherOs ? ' (other system)' : '') : null),
          h('p.muted', d.blurb), levelDots(d.items),
          h('div.actions',
            d.recall === false ? null : h('button', { onclick: () => practiceDeck(d, 'react'), disabled: usableDefs.length === 0 }, 'Recall'),
            d.recall === false ? null : h('button.ghost', { onclick: () => practiceDeck(d, 'all'), disabled: usableDefs.length === 0 }, 'Test all'),
            ...(d.context ?? []).filter((k) => DRILLS[k.kind]).map((k) => h('button.ghost', { onclick: () => startBlock({ kind: k.kind, tag: 'free', title: k.title, why: d.blurb, opts: { deck: d.id, stage: d.stage, minutes: 3, ...(k.opts ?? {}) } }) }, k.title))),
          usableDefs.length < d.items.length ? h('p.muted', `${d.items.length - usableDefs.length} of ${d.items.length} are left out here (they need fullscreen or the link, or are never asked live).`) : null);
    }
  }

  function viewStats() {
    const now = Date.now();
    // The attempt log keeps the last 5,000 to 6,000 attempts, which heavy typing fills in about a
    // week: report the span it really covers, up to 14 days.
    const since = Math.max(now - 14 * 86400e3, state.trials[0]?.[0] ?? now);
    const spanDays = Math.max(1, Math.round((now - since) / 86400e3));
    const classes = errorClasses(state, { since });
    const totalRecent = state.trials.filter(([t]) => t >= since).length;
    const tips = advise(classes, totalRecent);
    const conf = confusions(state, { since });
    const sections = DECKS.filter((d) => !d.hidden || d.items.some((x) => state.items[x.id])).map((d) => {
      const boardWrap = h('div.board-wrap.small');
      const board = createBoard(boardWrap, { compact: true });
      const levels = new Map();
      for (const it of d.items) {
        const p = bestPath(it.sig, it.layer);
        if (p) levels.set(p.tap, Math.max(levels.get(p.tap) ?? 0, levelOf(state, it, now)));
      }
      board.show({ layer: d.layer, levels });
      const rows = d.items.filter((it) => state.items[it.id]).map((it) => {
        const rec = state.items[it.id];
        const { acc, n } = windowAccuracy(rec);
        const rx = latencyMs(rec, 'rx');
        const flow = latencyMs(rec, 'flow');
        const top = Object.entries(rec.conf).sort((a, b) => b[1] - a[1])[0];
        return h('tr',
          h('td.k', it.prompt), h('td.muted', describePath(bestPath(it.sig, it.layer))),
          h(`td.lv.l${levelOf(state, it, now)}`, LEVEL_NAMES[levelOf(state, it, now)]),
          h('td', n ? `${Math.round(acc * n)}/${n}` : '–'),
          h('td', rx ? `${fmtMs(rx)} / ${fmtMs(targetMs(state, it, 'rx'))}` : '–'),
          h('td', flow ? `${fmtMs(flow)} / ${fmtMs(targetMs(state, it, 'flow'))}` : '–'),
          h('td', rec.cold.map(([, ok]) => (ok ? '●' : '○')).join('')),
          h('td.muted', top ? `${prettySig(top[0])} ×${top[1]}` : ''));
      });
      return h('section', h('h2', d.title), boardWrap,
        rows.length ? h('table',
          h('tr', ...['item', 'route', 'level', 'last tries', 'prompted / target', 'in text / target', 'cold checks', 'most often confused with'].map((t) => h('th', t))), ...rows)
          : h('p.muted', 'Not started.'));
    });
    return h('div.page.stats',
      h('header', h('h1', 'Stats'), h('nav', h('button.ghost', { onclick: () => go('home') }, 'Back'))),
      h('div.cards',
        h('div.card', h('h3', `Slips in the last ${spanDays} day${spanDays === 1 ? '' : 's'} (${totalRecent} attempts)`),
          Object.keys(classes).length ? Object.entries(classes).sort((a, b) => b[1] - a[1]).map(([cls, n]) => h('p', h('b', String(n)), ' × ', ERROR_CLASSES[cls] ?? cls)) : h('p.muted', 'None recorded.'),
          ...tips.map((t) => h('p.tip', t.text))),
        h('div.card', h('h3', 'Mixed up most'),
          conf.length ? conf.map((x) => h('p', h('b', itemById(x.id)?.prompt ?? x.id), ' came out as ', h('b', prettySig(x.got)), ` × ${x.count}`)) : h('p.muted', 'Nothing repeated.')),
        h('div.card', h('h3', 'Days'),
          ...Object.entries(state.days).slice(-10).reverse().map(([day, d]) => h('p', `${day}: ${d.trials} attempts, ${fmtPct(d.clean / Math.max(1, d.trials))} clean, ${Math.round(d.ms / 60000)} min of answer time`)))),
      ...sections);
  }

  let setupLog = null;
  const keyTestLines = []; // kept outside the view so a re-render does not empty the log
  let keyTestLast = null;
  function viewSetup() {
    const c = caps();
    const logEl = h('pre.log');
    const lines = keyTestLines;
    let lastT = keyTestLast;
    logEl.textContent = lines.join('\n');
    const boardWrap = h('div.board-wrap.small');
    const board = createBoard(boardWrap, { compact: true });
    setupLog = (ev) => {
      let line = null;
      if (ev.type === 'key') line = `${ev.phase === 'down' ? 'down' : 'up  '}  key=${JSON.stringify(ev.key)} code=${ev.code} mods=${ev.mods}${ev.repeat ? ' repeat' : ''}${ev.sig ? '  →  ' + ev.sig : ''}`;
      else if (ev.type === 'hid' && ev.kind !== 'layermap') { line = `usb ${ev.kind} ${ev.kind === 'layer' ? ev.layer + ' (' + ev.number + ')' : 'key ' + ev.key + ' ' + (KEYS[ev.key] ? '[' + describeKey(ev.key) + ']' : '')}`; board.show({ layer: hid.state.layer, pressed: hid.state.pressed }); }
      else if (ev.type === 'wheel') line = `wheel dx=${ev.dx} dy=${ev.dy}`;
      else if (ev.type === 'pointer' && ev.kind !== 'move') line = `mouse ${ev.kind} button=${ev.button}`;
      else if (ev.type === 'focus') line = ev.on ? 'page focused' : 'page lost focus (the OS or browser took that key)';
      if (!line) return;
      const dt = lastT == null ? '' : `+${Math.round(ev.t - lastT)} ms`.padStart(9);
      lastT = ev.t;
      keyTestLast = ev.t;
      lines.push(`${dt.padStart(9)}  ${line}`);
      if (lines.length > 40) lines.shift();
      logEl.textContent = lines.join('\n');
    };
    const stageSel = h('select', { onchange: (e) => { state.settings.stage = Number(e.target.value) || null; store.flush(state); } },
      h('option', { value: '' }, 'automatic'), ...[1, 2, 3, 4].map((n) => h('option', { value: n, selected: state.settings.stage === n }, `stage ${n}`)));
    const fileIn = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const incoming = store.importText(await f.text());
        // Prove the record can be read before it replaces the one in the browser.
        for (const d of ALL_ITEMS) levelOf(incoming, d, Date.now());
        state = incoming;
        store.flush(state);
        alert('Imported.');
        go('home');
      } catch (err) { alert(`Not imported: ${err.message}`); }
    } });
    const testBtn = h('button', { onclick: () => { const on = !input.capturing; input.capture(on); testBtn.textContent = on ? 'Stop the key test' : 'Start the key test'; } },
      input.capturing ? 'Stop the key test' : 'Start the key test');
    return h('div.page.setup',
      h('header', h('h1', 'Setup'), h('nav', h('button.ghost', { onclick: () => { input.capture(false); setupLog = null; go('home'); } }, 'Back'))),
      h('div.cards',
        h('div.card', h('h3', 'Fullscreen and key lock'),
          h('p', 'In a normal window the browser keeps some shortcuts (new tab, close tab, next tab) and the operating system keeps others (Alt+Tab, anything with Win). In fullscreen, Chrome and Edge pass the browser ones to the page; with key lock they pass the OS ones too.'),
          h('p.muted', `Now: ${c.keyboardLock ? 'fullscreen with key lock' : c.fullscreen ? 'fullscreen' : 'windowed'}. ${c.canLock ? 'Leave fullscreen by holding Esc for two seconds.' : 'This browser has no key lock (Firefox does not) and keeps its tab shortcuts even in fullscreen, so those items and the OS-level ones need the keyboard link. Leave fullscreen with Esc.'}`),
          h('button', { onclick: async () => { const r = await input.enterFullscreen(); if (r.error) alert(r.error); render(); } }, 'Go fullscreen'),
          h('button.ghost', { onclick: async () => { await input.exitFullscreen(); render(); } }, 'Leave fullscreen')),
        h('div.card', h('h3', 'Keyboard link (USB)'),
          h('p', 'Lets the trainer see the physical keys: it can then check window shortcuts the OS swallows, tell you when a right answer came from the wrong key, and show your fingers on the board.'),
          h('p.muted', c.canHid ? `Status: ${hid.state.linked ? `linked${hid.state.firmware ? ' · layout ' + hid.state.firmware : ''}${hid.state.protocol ? ' · protocol ' + hid.state.protocol : ''}` : 'not linked'}. Quit Keymapp first; on Linux the ZSA udev rule must be installed.` : 'Not available here: it needs Chrome or Edge and a page opened from http://localhost (run serve.py).'),
          h('p.warn', 'Written from the firmware source and not yet tried on a real board. After linking, press A, ;, Space and Enter below: each should light its own key.'),
          h('button', { disabled: !c.canHid, onclick: async () => { await hid.connect(); render(); } }, 'Link the keyboard'),
          h('button.ghost', { disabled: !hid.state.linked, onclick: async () => { await hid.disconnect(); render(); } }, 'Unlink')),
        h('div.card', h('h3', 'Progress'),
          h('p', 'Progress is kept in this browser. Export it to move it to another computer or to keep a copy.'),
          h('button', { onclick: () => download('moonlander-trainer-progress.json', store.exportText(state)) }, 'Export'),
          h('button.ghost', { onclick: () => fileIn.click() }, 'Import'), fileIn,
          h('button.ghost.danger', { onclick: () => { if (confirm('Erase all progress in this browser?')) { store.clear(); state = store.load(); go('home'); } } }, 'Erase'),
          h('p', 'Stage for the daily session: ', stageSel),
          h('p.muted', `Letter-speed baseline: ${fmtMs(baselines(state).rx)} to answer a prompted letter${baselines(state).measured ? '' : ' (assumed, not measured yet)'}. It is re-measured once a week.`),
          h('button.ghost', { onclick: () => {
            input.capture(false); setupLog = null;
            startBlock({ kind: 'react', tag: 'baseline', title: 'Baseline', why: 'Twelve plain letters.', opts: { defs: shuffle(deckById('letters').items, rand).slice(0, 12), mode: 'plain' } });
          } }, 'Measure my letter speed again')),
        Object.keys(state.settings.unseen ?? {}).length ? h('div.card', h('h3', 'Keys this browser kept'),
          h('p', `${Object.keys(state.settings.unseen).map(prettySig).join(', ')}: these never reached the page here, so their items are left out (the keyboard link can still check them).`),
          h('button.ghost', { onclick: () => { state.settings.unseen = {}; store.flush(state); render(); } }, 'Try them again')) : null),
      h('h2', 'Key test'),
      h('p.muted', 'Shows exactly what the page receives for each key, with the time since the previous event. Use it to check a layer, a home-row mod or a combo on the real board.'),
      testBtn, boardWrap, logEl);
  }

  function describeKey(index) {
    const k = KEYS[index];
    return `${k.hand} ${k.thumb ? 'thumb' : 'row ' + k.row + ' col ' + k.col}`;
  }

  function download(name, text) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function go(next) {
    if (screen === 'setup' && next !== 'setup') { input.capture(false); setupLog = null; }
    screen = next;
    render();
  }

  function render() {
    hudEls = null;
    if (screen !== 'setup') setupLog = null;
    const view = screen === 'run' && run ? viewRun()
      : screen === 'result' && resultView ? viewResult()
        : screen === 'stats' ? viewStats()
          : screen === 'setup' ? viewSetup()
            : viewHome();
    mount(root, view);
    root.dataset.screen = screen;
  }

  window.addEventListener('beforeunload', () => store.flush(state));
  document.addEventListener('visibilitychange', () => { if (document.hidden) store.flush(state); });
  hid.resume().catch(() => {});
  render();

  // Handles for the end-to-end tests and for poking at the app from the console.
  return { get state() { return state; }, get resultShownAt() { return resultView?.shownAt ?? null; }, ctx, input, hid, decks: DECKS, startBlock, startSession, go, render, clear: () => clear(root) };
}
