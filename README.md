# mastermoonlander

A trainer for everything a programmable keyboard asks of you *after* the letters: thumb-held
layers (navigation, symbols, numpad, window control, mouse keys), home-row modifiers, combos, and
real application shortcuts. It measures each one, works out which cost you the most time, names
the kind of mistake you keep making, and schedules practice to fix it.

It is built for one real layout, a [ZSA Moonlander](https://www.zsa.io/moonlander) layout called
"quant driver" ([`layout/`](layout/README.md)), and was written for its owner's own daily practice. If your
layout is similar (QWERTY, home-row mods, a navigation layer under a thumb), most of it will fit
you after an afternoon of editing; see [Your own layout](#your-own-layout).

One web page, no dependencies, no account, no network. Progress stays in your browser.

![A recall prompt: the symbol to produce, and the keys that make it lit on the board](docs/img/recall.png)

## Try it

Open <https://charlie-tucker1.github.io/mastermoonlander/> in Chrome or Edge and press
**Start today's session**. That page is the latest build of this repository.

Or run your own copy:

1. Download or clone this repository: `git clone https://github.com/charlie-tucker1/mastermoonlander`.
2. Open `dist/trainer.html` in Chrome or Edge (double-click it).
3. Press **Start today's session**.

| | |
|---|---|
| Chrome, Edge | everything is available; **Fullscreen** adds tab and window shortcuts (the USB link is untested: see [Status](#status-and-limits)) |
| Firefox | typing, symbols, navigation and numbers work; it has no key lock and no USB link and keeps its own tab shortcuts, so tab and window shortcuts are left out |
| For the USB keyboard link | use the published page, or serve your copy: `python3 serve.py`, then <http://localhost:8765/trainer.html> |

Use the same address every time: the browser keeps progress per address. **Setup → Export** writes
your progress to a file and **Import** reads it on another computer.

## What it trains

| Deck | What | Drill beside recall |
|---|---|---|
| Navigation | arrows on H J K L, Home/End, word jumps, selections, cut/copy/paste, tabs | editing real text toward a goal |
| Symbols, base punctuation | every programming symbol, weighted by how often real Python and C++ use it | typing code |
| Home-row mods, capitals | Ctrl / Shift / Alt / Win under the home row; shortcuts between typing | a lab that counts misfires per key |
| Numpad, function keys | digits and operators under the right hand, F1 to F12 | ledger-style number entry |
| Windows and desktops | app slots, snapping, virtual desktops, media | (recall only) |
| Combos, mouse layer | J+K = Esc, F+J = Caps Word; pointer, clicks and scrolling from the keyboard | a pointer drill |
| Applications | 319 default shortcuts in 21 decks: Neovim and LazyVim, VS Code, bash, terminals, browsers, GNOME, Windows, Jupyter, Excel | (recall only) |

![Typing code: a slip is named ("layer key not held") and the route is shown](docs/img/code.png)

## The daily session (about eight minutes)

1. **Baseline**: twelve plain letters the first day, six more once a week, to measure your own
   speed. Every target in the trainer is a multiple of that speed, not a fixed number.
2. **Cold check**: one unaided try at each item whose retention check is due (up to 24 a session,
   the most useful first; the rest wait). No hints, no second tries. An item is *held* if it is
   right first time within twice its target time. This is the measurement that counts.
3. **Learn** (90 prompts): the current stage's items, weakest first, with items from earlier
   stages mixed in by need. A new item shows its keys on the board the first two times; after that
   the hint appears only if you hesitate. New items join as the earlier ones settle. A missed item
   comes back within a few prompts until it is right twice running.
4. **Repair**: whatever slipped so far today.
5. **In context**: the stage's real-work drill: editing text (stage 1), typing code (2), shortcuts
   between typing and then capitals in prose (3), number entry (4).
6. **Review**: a short mixed set from earlier stages.

The stages are 1 navigation, 2 symbols, 3 home-row mods and capitals, 4 numbers and windows. A
stage opens the next when 80% of its items are *accurate* (level 3); once opened it stays open, and
the earlier stages stay in the daily mix. Any deck can also be practised on its own from the home
screen, and **Setup** can pin the stage. Combos, the mouse layer and the application decks are not
part of the daily session: practise them from their own cards.

Ways out, when something does not arrive: two Esc presses end any drill. In a recall drill, after
three wrong presses on one prompt a single Esc skips it (it is recorded as a miss); and for a key
the browser or the operating system may be keeping, the drill offers after nine seconds to leave
that item out in this browser from then on (Setup can bring it back).

## How it judges

Each thing to learn is an *item*: a symbol, a navigation key, a shortcut, a digit. Every attempt is
logged with whether it was right first time and unaided, and how long it took.

| | level | earned by |
|---|---|---|
| 0 | new | not yet seen |
| 1 | introduced | seen, with the keys shown |
| 2 | recalled | four of the last five unaided tries right |
| 3 | accurate | at least 12 recent unaided tries, 95% or more right first time |
| 4 | fluent | accurate, and at or under its target time in every way it has been timed |
| 5 | retained | fluent, and held on cold checks on two later days, with no failed check since |

The two introductions with the keys on screen are neither tries nor misses. A try where the hint
had to appear, or where the first key was wrong, is a miss. Only a drill that can see a wrong
answer counts toward accuracy: keys pressed in the editing drill are timed but not scored.

**Targets** are multiples of your own plain-letter speed (measured, then updated as you type): a
symbol on a layer may take 1.7 times as long as a letter in running text, a shortcut with two
modifiers 2.3 times, and so on (`CLASS_TARGET` in `src/model.js`). These multiples are judgement
calls, not measurements. As you get faster at letters, every target tightens with you.

**What to practise next** is one number per item: how much slower than target it is, plus what its
errors cost (an error counts as three target-times: notice, undo, redo), multiplied by the square
root of how often real work needs it, with a boost for items seen few times and for items due.
Symbol weights come from a count of real code: 76 million characters of Python and C++ were
counted ([`research/05-drill-content.md`](research/05-drill-content.md)), and the weights are a
65/35 blend (a judgement) of the two cleanest subsets, 17 million characters. So `(`, `)`, `=`, `:`
and `"` get the attention their frequency deserves and `^` does not. The weight of `_`, of
navigation keys and of shortcuts is a judgement (roughly 1 to 12); capitals follow English letter
frequency.

**Retention.** After an item is first prompted it is checked cold the next day; each pass pushes
the next check out (1, 3, 7, 14, 30 days) and each failure, or a right answer over the time limit,
pulls it back. Level 5 exists so that "I could do it at the end of yesterday's session" never
counts as known.

**Naming the slip.** A wrong key is classified from the layout itself (`src/diagnose.js`): layer
not held (the base letter arrived), right key on the wrong layer, neighbouring key, other hand,
bracket pair swapped, wrong direction, modifier missing, a home-row mod that came out as its
letter (including the same-hand chord the firmware refuses), a letter that came out as a shortcut,
a thumb held into its own layer. Advice appears only for a kind that happened at least three times
in a block and is a real share of it, one piece at most, and it names a keyboard setting only in
the two cases the layout's own notes support, never more than one change at a time.

![The home screen: stages, where the time goes, and the decks](docs/img/home.png)

## What a web page can and cannot see

A web page sees what the keyboard *sends*, not which key was pressed.

- **Always visible:** characters, arrows, Home/End, function keys, most Ctrl/Shift/Alt chords,
  mouse movement, buttons and scrolling.
- **Visible only in fullscreen** (Chrome, Edge): the browser's own tab shortcuts (Ctrl+T, Ctrl+W,
  Ctrl+Tab and the like). With **key lock**, which the Fullscreen button also requests, Alt+Tab
  and the Win-key shortcuts reach the page too. Leave by holding Esc for two seconds.
- **Never asked live:** Alt+F4 and Win+L. The system acts on them whatever the page does (one
  closes the trainer's window, the other locks the screen), so they stay in the decks as reference.
- **Never distinguishable without the link:** the route. The page cannot tell the navigation layer
  from the real arrow keys, the numpad layer from the number row, or the J+K combo from the Esc key.

**The keyboard link** (Setup → Link the keyboard) closes that last gap: ZSA's firmware can report
every physical key press and the active layer over USB (the same channel that live training uses in
Oryx, ZSA's web configurator). With it the trainer checks the route, verifies window shortcuts that the operating system
swallows (the system still acts on them: the window really snaps), and shows your fingers on the
board. The first time: quit Keymapp (ZSA's desktop app), link, then use the **Key test** on the
Setup page and press A, `;`, Space and Enter: each should light its own key. On Linux,
[ZSA's udev rules](https://github.com/zsa/wally/wiki/Linux-install) must be installed for the
browser to open the device.

## Status and limits

Read this before trusting a score.

- **It is new (December 2026) and has had little use on the physical keyboard yet.** The checks
  are logic tests, three simulated learners and nine scripted browser sessions, which run in
  headless Chromium and in stock Firefox (on every push). What the table above says about Edge
  comes from documentation, not from a run.
- **The first real session found what the scripted ones could not:** in the text-editing drill,
  Firefox draws nothing for a selected line break, so "select lines 2 to 3 with the line break
  after line 3" looked finished one character early. The drill now marks selected line breaks
  itself and says in words what a near miss lacks. After that, each drill was driven in real
  Firefox and Chromium by independent AI reviewers, and the model of how the cursor moves in a
  text field was rebuilt from about 150,000 measured key presses per browser
  (`tests/fixtures/caret-moves.json`); a browser test plays the drill's own best routes and
  requires each to finish its goal in exactly the presses it claims.
- **The keyboard link has never met a real board.** It is written from ZSA's firmware source
  ([`research/03-oryx-webhid-protocol.md`](research/03-oryx-webhid-protocol.md)) and tested against
  a stand-in device.
- **Without the link, a level does not prove the layer was used.** The page cannot tell the
  navigation layer from the ordinary arrow keys, the numpad layer from the number row, or the J+K
  combo from the Esc key, so those items can be "learned" on the wrong keys.
- **The layout tables agree with Oryx, key for key.** [`layout/oryx.json`](layout/oryx.json) is the
  layout as Oryx's public API returned it (the revision of 16 December 2026). A test fails if
  `src/layout.js` differs from it on any key of any layer or on a combo, and a weekly job compares
  the tables with whatever Oryx holds then. The first run of that comparison found one thing the
  hand-written tables had wrong: the keyboard numbers its layers in Oryx's order, not in the
  order the trainer lists them. Only the USB link uses those numbers; it now takes them from Oryx
  (`BOARD_LAYERS`) and, like the rest of the link, is untested on a board.
- Windows and Linux only. The layout sends Windows shortcuts and the application decks are for
  Windows and Linux; macOS is untested and its shortcuts differ.
- The slip classes for home-row mods are reasoned from the documented rules of QMK (the open
  firmware ZSA's is built on), not observed on the board. The **Key test** on the Setup page shows
  exactly what the page receives for any key, with timings; use it to check anything that looks wrong.
- Target multiples, the 95% bar and the review ladder are judgement calls
  ([`research/04-learning-science-and-scoring.md`](research/04-learning-science-and-scoring.md)
  marks which numbers have evidence behind them).
- Ten of the 319 application shortcuts are from memory, not checked at their source; they are
  marked when their keys are shown.
- Before publication the code was reviewed by four independent AI reviewers and an AI verifier:
  48 findings, 46 confirmed, all addressed. `tests/fixes.test.js` holds 15 regression tests for
  the ones a test can hold.

## Your own layout

The trainer is not generic yet: this layout is written into more places than one table. Adapting it
is real work, and the tests only catch part of it. Where the layout lives:

| What | Where |
|---|---|
| Every key on every layer, the order the keyboard numbers the layers in, the thumb that holds each layer, home-row mods, combos, keypad keys | `src/layout.js` |
| The layout as Oryx returned it, which a test compares with the line above | `layout/oryx.json` |
| The same layout as a cheat sheet and as wallpapers | `layout/README.md`, `layout/wallpapers/make_wallpapers.py` |
| The decks, by layer name (`NAV`, `SYM`, `NUM`, `SYS`, `MOUSE`), and their descriptions ("Hold Space: ...") | `src/items.js` |
| Which thumb belongs to which layer when naming a slip; key names in hints | `src/drills/text.js` (`THUMB_LAYER`), `src/drills/edit.js`, `src/diagnose.js` |
| Tapping term and tap-flow values shown in the mods lab | `SETTINGS` in `src/drills/mods.js` |
| Routes and speed classes of the application shortcuts (generated) | `src/content/appdecks.js` |
| Key geometry and the firmware's matrix positions (Moonlander only) | `src/layout.js`, `src/hid.js` |

A checklist that matches what a trial adaptation needed:

1. Save your layout from Oryx over `layout/oryx.json` (`node tools/oryx.mjs fetch <your layout id>`),
   then edit `LAYERS`, `BOARD_LAYERS`, `BASE`, `UPPER` and the small tables (`LAYER_HOLD`, `HRM`,
   `PLAIN_MODS`, `NAV_MODS`, `COMBOS`, `KEYPAD`) in `src/layout.js`. `node tools/oryx.mjs print`
   writes `BASE`, `UPPER` and `BOARD_LAYERS` from that file, ready to paste.
2. Make the same change in `layout/wallpapers/make_wallpapers.py`.
3. Run `python3 tools/make_appdecks.py`: the application decks store routes.
4. Run `npm test`. Failures in `layout.test.js`, `appdecks.test.js` and the `layout/oryx.json`
   test in `oryx.test.js` (your tables against your layout as Oryx has it) point at real work left.
   Failures in `core`, `fixes`, `shared` and `hid` tests, and in `tests/e2e`, are this layout's
   own routes written into the tests ("hold Space, tap Y"): rewrite them for yours.
5. The tests do not check wording. Search `src/items.js`, `src/diagnose.js` and `src/drills/` for
   key names (`Hold Space`, `J + K`, `THUMB_LAYER`) and correct them by hand.

A different set of layers also means new decks. Another keyboard needs its own geometry and
matrix mapping. To compare the tables with a layout in Oryx (it must be public there):

```bash
node tools/oryx.mjs fetch <your layout id>    # saves layout/oryx.json
node tools/oryx.mjs check                     # one line per key that differs
node tools/oryx.mjs print                     # the layer tables in src/layout.js notation
```

Layers are matched by title, so give each layer in Oryx the name the trainer uses for it
(`NAV`, `SYM`, ...; capitals do not matter). A layer with any other title takes whichever
trainer layer no title claimed, in `BOARD_LAYERS` order, and the tool says so.

## Keeping the trainer in step with the layout

The layout is edited in Oryx; the trainer has to follow. Once a week, and whenever the layout
tables, the comparison tool or `layout/oryx.json` change, the **Layout** workflow on GitHub
fetches the layout from Oryx and fails if `src/layout.js` no longer matches it. (If Oryx cannot be
reached or the layout is no longer public, the run only warns; and GitHub pauses scheduled
workflows in a repository that has seen no activity for 60 days.) After a change in Oryx:

1. `npm run layout:fetch -- XQbmx` saves the layout as Oryx has it now over `layout/oryx.json`
   (the layout must be public in Oryx; for a private one, save the answer a signed-in browser gets
   from Oryx's `/graphql` as that file instead: `node tools/oryx.mjs --help` says how).
2. `npm run layout:check` lists every key where `src/layout.js` no longer matches.
3. Change those keys in `src/layout.js`, in `layout/wallpapers/make_wallpapers.py` and in the
   cheat sheet `layout/README.md`; then run `python3 tools/make_appdecks.py`.
4. `npm test` (it fails if the trainer disagrees with `layout/oryx.json` or with the wallpaper
   script), then `node build.mjs`.
5. Commit the changed files, `layout/oryx.json`, `src/content/appdecks.js` and the rebuilt
   `dist/trainer.html` together.

## Development

```bash
npm install          # once: the bundler (esbuild) is the only npm dependency, and only for building
npm test             # logic tests, including three simulated learners over five weeks;
                     #   needs Python 3 on the PATH as python3 (python on Windows): two tests run the Python tools
node build.mjs       # writes dist/trainer.html (commit it: it is what people open)
npm run e2e          # nine scripted sessions in headless Chromium; needs Playwright:
                     #   npm install --no-save playwright && npx playwright install chromium
BROWSER=firefox npm run e2e   # the same nine in the Firefox installed on the machine
                     #   (FIREFOX_PATH=/path/to/firefox if Playwright does not find it)
```

```
src/layout.js      the keyboard as data: 72 keys, six layers, what each key sends
src/resolve.js     "how do I make X?": the keys for any symbol or shortcut, cheapest route first
src/signature.js   browser key events -> signatures ('{', 'C-S-ArrowLeft')
src/model.js       the learner model: levels, targets, priorities, the retention ladder, the queue
src/diagnose.js    naming a slip
src/items.js       the decks of items
src/session.js     the daily plan
src/input.js       one stream of keyboard, mouse, wheel and USB-link events
src/hid.js         the USB link
src/board.js       the on-screen keyboard
src/app.js         home, runner, results, stats, setup
src/drills/        one file per drill; README.md there is the contract a drill follows
src/content/       measured symbol weights, practice text, application shortcut decks
layout/            the layout itself: cheat sheet, wallpapers, their generator
research/          the digests the design rests on, with sources
tools/             generators and the Oryx checker
tests/             node --test for the logic; tests/e2e for whole sessions in a real browser
```

A new drill is one file that follows [`src/drills/README.md`](src/drills/README.md). Issues and
pull requests are welcome; a report of what the **Key test** shows on a real board is the most
useful thing anyone can send right now.

## Why not keybr or Monkeytype?

Both are good at what they do, and [keybr.com](https://www.keybr.com) is the tool for letters (its
settings also have *Add capital letters* and *Add punctuation characters* sliders and *Numbers*
and *Source code* lessons). Neither can measure a layer hold, a chord or a key that types nothing,
because they read only characters, and both are large applications with a server and a copyleft
licence. So this is a small page of its own that borrows *ideas*, each reimplemented from scratch:
keybr's speed-against-a-target confidence and its unlock-when-ready rule, Monkeytype's weak-spot
sampling, Typey Type's seen-then-memorised progression, vim-be-good's "check the end state, not
the keys". Added here: accuracy is part of the score, time is tracked per transition as well as
per key, and mastery has to hold on later days. The survey is in
[`research/01-open-source-typing-trainers.md`](research/01-open-source-typing-trainers.md).

## Credits

- The symbol layer is Pascal Getreuer's version 2 symbol layer with four keys changed, from his
  [symbol-layer study](https://getreuer.info/posts/keyboards/symbol-layer/index.html).
- The USB link speaks the protocol of ZSA's open firmware
  ([zsa/qmk_modules](https://github.com/zsa/qmk_modules), read, not copied).
- Shortcut decks cite the documentation or source each binding was read from
  (`src/content/appdecks.js`).
- The code, tests and research digests were written with Claude Code (Anthropic's coding agent)
  under the owner's direction, and reviewed as described under [Status](#status-and-limits).

## Licence

[MIT](LICENSE). It covers this project's own code, text and images, including the built page
`dist/trainer.html`, which carries the licence text in a comment at its top.

Not covered: `tests/fixtures/*.json` are ZSA Technology Labs' default layouts as their public API
returns them, included unmodified as test data ([note](tests/fixtures/README.md)).

Moonlander, Oryx and Keymapp are ZSA Technology Labs' names for their products. This project is
not affiliated with or endorsed by ZSA; other product names belong to their owners.
