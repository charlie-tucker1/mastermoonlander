# Writing a drill

A drill is one file, `src/drills/<name>.js`, that exports a factory. `react.js` is the reference:
read it first. The app (`src/app.js`) owns the screen, the input stream and the learner's record; a
drill owns only its own element.

## The contract

```js
export function createXDrill(ctx, opts) {
  return {
    id: 'x',              // the registry key
    title: opts.title,
    el,                   // a single root element, class "drill x"
    native: false,        // true if the drill uses a real <textarea>/<input> and wants ordinary
                          // editing keys to act (the app then blocks only keys that would leave the page)
    start() {},           // called once, after `el` is in the page. Show an intro and wait for
                          // Space (or Enter) before timing anything.
    onInput(ev) {},       // every input event while the drill runs (shapes below)
    stop() { return summary; },   // the user ended it early: clean up timers, return the summary so far
  };
}
```

When the drill finishes on its own it calls `opts.onDone(summary)` exactly once.

`opts` always has `title` and `onDone`; from the daily session it also has `stage` (1 to 4) and
`minutes` (how long the drill should run, default 3); from a deck's button it has `deck` (the deck
id) plus whatever that deck's `context` entry lists in `opts`.

### ctx

| field | what it is |
|---|---|
| `ctx.state` | the learner's record (see `src/model.js`); read it, never replace it |
| `ctx.record(def, obs)` | record one attempt at an item; returns `{ levelBefore, levelAfter }`. `def` comes from `src/items.js` (`itemById`, `itemForChar`); `obs` is `{ ok, ms, mode: 'flow' \| 'rx', hinted?, got?, cls? }` |
| `ctx.hud({ position, length, acc, ms, extra })` | the progress bar and the numbers at the top; `extra` is free text (for example `42 wpm`) |
| `ctx.now()` / `ctx.rand()` | wall-clock ms / a seeded random number in [0, 1): use these, not `Date.now()` / `Math.random()` |
| `ctx.caps()` | `{ fullscreen, keyboardLock, hid }`: what the page can currently see |
| `ctx.hid` | the USB link's live state: `{ linked, layer, pressed: Set<keyIndex>, lastDown, recentlyDown(key) }`. `linked` is usually false: every drill must work without it |
| `ctx.params` | the model's tunable numbers |
| `ctx.save()` | ask for the record to be saved (after writing to `ctx.state` directly, e.g. `recordBigram`) |

### Input events (`onInput(ev)`)

```
{ type: 'key', phase: 'down'|'up', sig, key, code, mods, repeat, t, native }
{ type: 'wheel', dx, dy, t }
{ type: 'pointer', kind: 'move'|'down'|'up'|'menu', button, x, y, dx, dy, t, native }
{ type: 'focus', on }                       the page lost or regained focus
{ type: 'hid', kind: 'down'|'up'|'layer', key, layer, t }    only when the keyboard is linked
```

`sig` is the signature of a key-down (`src/signature.js`): a printing character is itself (`{`,
`A`, `7`), Space is `Space`, named keys keep their modifiers (`C-S-ArrowLeft`, `S-End`), shortcuts
are `C-c`, `C-S-t`, `M-1`. A bare modifier going down has `sig: null`. `t` is in the
`performance.now()` time base. The app already calls `preventDefault()` on keys while a drill
runs (all keys, or only page-leaving ones when `native` is true). Two Esc presses within 450 ms
end the drill: the app handles that, but the first Esc still reaches `onInput`, so a drill must
not score a lone Esc as a wrong answer. Ignore auto-repeat (`ev.repeat`) everywhere, including for
the Space that starts the drill. On `{ type: 'focus', on: false }` stop any clock and hint timer.

### What to record

- The item for a typed character: `itemForChar(ch)` (symbols, base punctuation, capitals, plain
  letters); digits and numpad operators typed on the NUM layer are `itemById('num:' + ch)`;
  navigation keys are `itemById('nav:' + sig)`; shortcuts `itemById('hrm:' + sig)`. If there is no
  item, record nothing.
- `ms` for `mode: 'flow'` is the time since the previous correct key. Leave out (do not record a
  time for) the first key after the drill starts, after a pause over 2 s, and after an error.
- Accuracy is scored only in the modes an item lists in `modes` (`['rx']` unless it says
  otherwise): a `flow` observation of a navigation item gives it a time and nothing else. Do not
  record a press your drill cannot judge as `ok: true` in a scored mode. In a prompted drill, pass
  `intro: true` when the keys were on screen from the start: it is then neither a try nor a miss.
- One observation per position: if the first key at a position is wrong, record
  `{ ok: false, got, cls }` (use `classify(expected, got, def.layer)` from `src/diagnose.js` for
  `cls`) and do not record the correcting press.
- Transitions: `recordBigram(ctx.state, prevItemId, curItemId, ms)` from `src/model.js`, then
  `ctx.save()` now and then.
- Plain letters must be recorded too (`itemForChar('a')` is a `letters` item): that is how the
  learner's own baseline speed is measured.

### The summary

```js
{
  kind: 'x', title,
  trials, clean,                 // attempts, and attempts right first time
  accuracy, medianMs,
  errors: { 'layer-miss': 3, … },     // by class from src/diagnose.js
  levelUps: [{ def, from, to }],      // from ctx.record's return value
  missed: [def, …],                   // items missed at least once (the session re-drills them)
  lines: ['42 wpm at 96%', …],        // two to four plain sentences for the result card
  cards: [{ title, lines: [...] }],   // optional extra cards on the result screen
}
```

### For the scripted tests

Set `el.dataset.expect` to what the drill is waiting for whenever that changes, and delete it
when it is waiting for nothing. For a single key this is the signature (`{`, `Enter`, `Space`,
`C-ArrowRight`). For a goal that takes several keys, use a JSON string describing the goal. Each
drill ships `tests/e2e/<name>.mjs`, a script in the style of `tests/e2e/run.mjs` that opens the
built page, starts the drill with `window.trainer.startBlock({ kind, title, opts })`, plays it to
the end with real key presses (`tests/e2e/helpers.mjs`), and asserts on the summary and on
`window.trainer.state`. Pure logic (generators, scoring) goes in its own module-level functions
with `tests/<name>.test.js` (`node --test`).

## Wiring it in

A drill that follows the contract still has to be connected in three places:

1. **Register it** in `src/drills/all.js`: import the factory and add it to the map passed to
   `registerDrill` (the key is the drill's `kind`).
2. **Give it a button** on a deck's card: add `{ kind, title, opts? }` to that deck's `context`
   list in `src/items.js`.
3. **Put it in the daily session**, if it belongs there: add it to `FLOW_DRILLS` for its stage in
   `src/session.js`.

## House rules

- One drill, one file, plus its own stylesheet `src/drills/<name>.css` (the build appends every
  `src/drills/*.css`; use the CSS variables from `src/styles.css`, prefix every selector with
  `.drill.<name>`) and its own content module under `src/content/` if it needs text.
- No dependencies, no network, no frameworks. Use `h()` and friends from `src/ui.js`.
- Never hard-code a key position: ask `bestPath(sig, layer)` / `describePath()` from
  `src/resolve.js` for the route (or look the key up in the tables of `src/layout.js`), and
  `createBoard()` from `src/board.js` to draw it.
- Accuracy before speed: a drill stops the cursor on a wrong key rather than letting errors pile up.
- Every number shown to the learner is either measured or labelled as an estimate.
- The trainer cannot see the physical key unless the keyboard is linked. Say so where it
  matters (for example: the page cannot tell the NUM layer from the number row).
