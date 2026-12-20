# 02 — Shortcut / layer trainers, and what a web page can observe

Read on 2026-12-20. Facts and sources as found that day; nothing here was re-checked afterwards.

Sources were read at source where marked VERIFIED (file path + commit, or URL opened with curl). The cloned repositories were not kept.

## Bottom line

No existing tool trains a personal layer layout plus OS shortcuts. The useful borrowings are ideas, not code: Typey Type's "seen vs memorised" exposure counts and its rotating study-session types (its code is AGPL-3.0). KeyCombiner's per-shortcut "confidence" from accuracy and speed, which makes weak items come up more often. ShortcutFoo's learn → fight → test ladder. vim-be-good's habit of checking the **end state** rather than the keystrokes. ZSA Whack-a-Key: hit a single key on a function layer with the layout hidden. In the browser, **plain typing, symbols, numbers, arrows, Home/End, PgUp/PgDn, Ctrl/Shift chords that the browser does not reserve, mouse buttons, pointer movement and wheel can all be verified from DOM events in every browser.** The hard cases are these:
- **Browser-reserved chords.** In Chrome, outside fullscreen, the page never receives Ctrl+W/T/N/Tab and similar keys.
- **OS chords.** Alt+Tab, Win+anything, Alt+F4 and Ctrl+Win+arrow are taken by the OS unless the page is in JavaScript fullscreen with Keyboard Lock. That combination is Chromium-only, and on Linux it needs GNOME's permission prompt or an X11 key grab.
- **Media keys.** Whether a page receives them is not established; probe them on each machine.
- **Home-row mods.** The firmware withholds events until it decides between tap and hold. The page sees the decision, not the physical press, so it cannot time keys finer than the tapping term.

The design that follows from this: a capture mode ("fullscreen + lock" in Chrome/Edge) for OS chords. Where that is unavailable, verify by outcome: focus/blur and visibility events, or a "did it work?" self-report. WebHID, the physical-position route, is a separate digest.

---

## Half 1 — Tools that train shortcuts, layers, chords or motions

| Tool | Open source / licence | Drill structure | Mastery measure | Worth borrowing | Status |
|---|---|---|---|---|---|
| **Typey Type** (Plover steno trainer) | Yes, **AGPL-3.0** (`typey-type/LICENSE`, commit `a7dbc6c6`) | Lessons of words/briefs; a recommended study cycle `practice → drill → revise → discover → wildcard → break` (`src/utils/recommendations.ts`) | Per-word exposure counter `metWords[word]++` on each correctly typed word (`src/App.tsx` `updateMetWords`). **Seen = 1–29 meetings, memorised = ≥30** (`src/utils/calculateSeenWordCount.ts`, `calculateMemorisedWordCount.ts`). Stroke accuracy fails a word when attempts reach the target stroke count (`src/utils/strokeAccuracy.ts`). Progress in `localStorage` (`src/utils/storage.ts`) | The session-type rotation and seen/memorised buckets (a simple, legible mastery state); "misstroke = used more strokes than needed", which maps to "used more keypresses than the optimal path". Do **not** copy code: AGPL would bind the trainer | VERIFIED |
| **vim-be-good** (Neovim plugin) | Code public, but **no LICENSE file at HEAD** (repo root listing, commit `0ae3de14`): legally all rights reserved | Games (relative, ci{, hjkl, whackamole, words, snake), 10 rounds by default (`lua/vim-be-good/game-utils.lua` `getRoundCount`). Difficulty sets a per-round time limit: noob 100 s … easy 10 s … nightmare 4 s … "tpope" 2 s (`difficultyToTime`) | Per-round success and time, optionally appended to a CSV log (`statistics.lua`) | **Outcome checking**: `RelativeRound:checkForWin()` scans the buffer for `DELETE_ME` and ignores which keys were used (`games/relative.lua`). Difficulty = shrinking time budget | VERIFIED |
| **openvim** | Yes, **MIT** (`LICENSE`, commit `4ed23224`) | Scripted tutorial (`js/tutorial/sections.js`), a sandbox, and a "problems" mode; an in-page Vim emulator | No scoring model beyond step completion (from the files listed; not read in depth) | Guided steps that wait for the exact command; an in-page simulated editor lets Vim/Neovim motions be checked by outcome without launching Neovim | VERIFIED (licence, layout); scoring partly UNVERIFIED |
| **KeyCombiner** | Not established (a GitHub wiki exists; source not checked) | 60-second timed runs over a collection; key hints shown after a delay; skip shows the answer | Per-combination **confidence** from correctness and time per input ("along with some machine learning"); low-confidence items come up more often; confidence 3 = mastered. Uncapturable combos are flagged (yellow) and filtered out | Confidence from speed and accuracy; delayed hints (recall first, cue second); explicitly marking which items the browser cannot capture | VERIFIED from the author's article (dev.to, opened with curl); the formula is not published |
| **ShortcutFoo** | Closed, paid | Per-app "dojos", each with Learn / Fight / Test; later encounters drop hints | Says it uses a spaced-repetition algorithm that predicts forgetting | The three-stage ladder (learn with cue → repetition drill → cue-free test) | UNVERIFIED (search snippets of its blog and a PCWorld review) |
| **Vim Adventures** | Closed, paid game | Game levels unlocking motions | — | — | UNVERIFIED (memory) |
| **ZSA Live Training (Oryx) / Whack-a-Key / typ.ing** | Firmware is open; the trainer is not | Live keymap view with layer changes. Typing lessons. **Whack-a-Key**: choose a function layer, it asks for a few keys one at a time **without showing the layout**, no time limit. A Numbers & Symbols mode moved to typ.ing | Not documented in what was read | Hidden-layout single-key recall per layer. Untimed precision first. The CEO **drops to layer 0 while training so media keys don't actually fire**, which shows that the WebHID route sees positions without depending on OS output | VERIFIED: blog.zsa.io/whack-a-key, blog.zsa.io/2002-live-training-improvements, blog.zsa.io/1912-live-training (opened). Live Training uses **WebHID, Chromium only**, and "only sends the physical positions of the keys"; it needs the layout stored in Oryx. typ.ing modes: UNVERIFIED (search snippet) |
| Symbol-layer / QMK-ZMK layer trainers | None found beyond keybr's custom-layout docs | — | — | Gap confirmed: the trainer must build this itself | UNVERIFIED (search only) |

## Half 2 — What a page can observe

### KeyboardEvent basics
- `key` is the produced value; `code` is the physical position on a US layout. `repeat` is true while a held key auto-repeats. **On some GTK environments auto-repeat sends synthetic keyups, so repeats cannot be told apart from real presses** (MDN `KeyboardEvent` "Auto-repeat on some GTK environments"). `location` separates left from right for Ctrl/Shift/Alt/Meta. VERIFIED: mdn/content `files/en-us/web/api/keyboardevent/*`, commit `1423d75a`.
- `getModifierState("Meta")` reports the Windows key in Firefox from version 118 (before that, `"OS"`). The Meta `code` values were `OSLeft/OSRight` before Firefox 118 and Chrome 52. VERIFIED (MDN getModifierState and code-values tables, same commit).
- Firefox no longer fires `keypress` for non-printable keys (since 65). Use `keydown` only. VERIFIED (MDN KeyboardEvent).
- Volume `code` values differ by browser on Windows: Chrome `"AudioVolumeUp"`, Firefox `"VolumeUp"` (MDN code-values table, marked "Not the same on Chrome"). Match both. VERIFIED.
- **Event order with firmware modifiers.** The page sees whatever order the HID reports arrive in. QMK: "until the tap-or-hold decision completes … key events are delayed and not transmitted to the host"; in default mode a held dual-role key waits for the whole tapping term. Permissive Hold settles as hold when another key is pressed **and released** inside the held key; a roll settles as tap. Chordal Hold makes a same-hand press settle as tap. Flow Tap forces a tap when the key is pressed within `FLOW_TAP_TERM` of the previous alpha/space key. Speculative Hold (optional) sends the modifier at once on press. VERIFIED: qmk_firmware `docs/tap_hold.md`, master `8c04f471`. **What the page sees:**
  - A tapped home-row key arrives as keydown+keyup of the letter at release or decision time.
  - A held one arrives as `keydown Shift` (etc.) at decision time, then the other key.
  - A misfire looks like a modifier chord, e.g. `J` uppercase, or Ctrl+D firing a browser action.

  Physical press time is invisible, so key latency on mod-tap keys is floored by the decision. This part is inference from the QMK documentation, not a browser test.

### Keys the page cannot prevent or cannot see
- **Chrome/Edge, normal window.** Reserved commands are executed by the browser and the event is marked HANDLED, so it never reaches the page:
  - close tab (Ctrl+W) and close window (Ctrl+Shift+W)
  - new tab, new window, new incognito window (Ctrl+T, Ctrl+N, Ctrl+Shift+N)
  - restore tab (Ctrl+Shift+T)
  - next/previous tab (Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+PgDn/PgUp)
  - exit
  
  Non-reserved browser shortcuts (e.g. Ctrl+F) reach the page first and can be cancelled. VERIFIED: chromium/src main `cddef8e1`, `chrome/browser/ui/accelerator_table.cc` `kReservedCommandIds`; `chrome/browser/ui/views/frame/browser_view.cc` `PreHandleKeyboardEvent`.
- **Chrome/Edge in fullscreen** (`window()->IsFullscreen()`): **every browser command except exit and toggle-fullscreen is delivered to the page**, so Ctrl+W/T/N/Tab become trainable in fullscreen even without Keyboard Lock. **In app windows (TYPE_APP) nothing is reserved.** VERIFIED: `browser_command_controller.cc` `IsReservedCommandOrKey`. Whether a `--app=file:///…` window counts as TYPE_APP: UNVERIFIED.
- **Firefox.** Its main keyset marks as `reserved="true"`:
  - new window and new tab (Ctrl+N, Ctrl+T)
  - close (Ctrl+W) and close window (Ctrl+Shift+W)
  - private window (Ctrl+Shift+P)
  - quit
  - the F11 exit-fullscreen keys
  
  VERIFIED: `browser/base/content/browser-sets.inc` in the `mozilla/gecko-dev` mirror, master `5836a062` (a mirror: it may lag the current Firefox repository). Ctrl+Tab is handled outside that file. Whether reserved keys reach content as keydown, and Firefox's behaviour in fullscreen: UNVERIFIED.
- **OS level.** Alt+Tab, Alt+F4, Win/Super chords, Ctrl+Win+arrow, Win+L and PrintScreen are consumed by Windows or GNOME before the browser sees them, unless Keyboard Lock is active. The Keyboard Lock spec names Alt+Tab as captured by the OS by default, and says Ctrl+Alt+Delete is never available on Windows. VERIFIED (wicg.github.io/keyboard-lock, opened). Per-key behaviour for Win+L, PrintScreen and the lone Super key on GNOME: UNVERIFIED. **Fallback signal:** when the OS takes focus (Alt+Tab, Win, Task View), the page gets `blur`/`visibilitychange` and later `focus`. This is standard DOM, but whether each chord produces it was not tested.
- **Menu key** produces `code "ContextMenu"` and fires `contextmenu`, which can be cancelled (MDN `contextmenu_event`; exception: Firefox Shift+right-click). VERIFIED.
- **Media keys.** Chromium's Windows media hook intercepts only next, previous, play/pause and stop, not volume (`ui/events/win/media_keyboard_hook_win.cc`, VERIFIED). **Whether a focused page receives keydown for volume or play keys on Windows or GNOME is UNVERIFIED.** GNOME's settings daemon probably grabs them first (memory). Build a probe screen and do not plan drills that depend on it.

### Keyboard Lock and fullscreen
- **Support:** Chrome 68+, Edge (mirrors Chrome); **Firefox and Safari: none**. VERIFIED: mdn/browser-compat-data `api/Keyboard.json`, commit `f48c7769`.
- **Conditions:**
  - Secure context.
  - Called from the top-level document, with transient user activation.
  - It takes effect **only while JavaScript-initiated fullscreen is active**; F11 fullscreen does not count.
  - `lock()` with no arguments locks all keys; `lock(["KeyW"])` locks that key with every modifier.
  
  VERIFIED: MDN `keyboard/lock`; Chrome docs developer.chrome.com/docs/capabilities/web-apis/keyboard-lock (opened); spec §4.2.
- **Exit:** hold Esc for two seconds (Chrome docs, VERIFIED). The spec recommends calling `lock()` before `requestFullscreen()`.
- **Permission:** Chrome's blog says a keyboard-lock permission was planned from Chrome 130/131, then states **"We have decided not to launch the Keyboard Lock and Pointer Lock permissions"** (updated Mar 17, 2026). The capabilities doc still carries the old note. VERIFIED that both pages say this. The live behaviour today: UNVERIFIED.
- **Windows:** Chromium uses a low-level keyboard hook that **intercepts only Ctrl, Alt and Win (not Shift)** and passes other keys through. That is enough to block Alt+Tab, Win+arrow, Alt+F4 and so on. Repeat state is tracked by Chromium itself. VERIFIED: `ui/events/win/modifier_keyboard_hook_win.cc` (header comment). Win+L and Ctrl+Alt+Del stay with the OS: Win+L UNVERIFIED, Ctrl+Alt+Del VERIFIED (spec).
- **Linux X11:** lock-all calls `XGrabKey` on Esc, ContextMenu and left/right Ctrl, Shift, Alt and Meta for every lock-modifier mask. It deliberately avoids `XGrabKeyboard` so the screen locker still works. VERIFIED: `ui/ozone/platform/x11/x11_keyboard_hook.cc`.
- **Linux Wayland (GNOME):** Chromium's keyboard lock relies **solely** on `keyboard-shortcuts-inhibit-unstable-v1`. This is all or nothing, because the protocol cannot name keys, and it is used only when an app-requested fullscreen window is active. It is not used when Esc is the only requested key (commit `78141ba6`, May 2025). VERIFIED: `ui/ozone/platform/wayland/host/wayland_keyboard.cc`.
- **GNOME prompt:** "Allow inhibiting shortcuts — The app %s wants to inhibit shortcuts", with Deny/Allow. The answer is stored per app ID in the permission store, so Chrome is asked once. The prompt shows the restore shortcut, default **Super+Escape**. VERIFIED: gnome-shell `js/ui/inhibitShortcutsDialog.js` main `9f080c59`; mutter `data/org.gnome.mutter.wayland.gschema.xml.in` main `41875922`.
- **file:// and localhost:** MDN lists both `file:///` and `http://localhost` as secure contexts (VERIFIED, MDN Secure Contexts). That **Keyboard Lock actually works from file://** was not tested: UNVERIFIED. Expect localhost to be the safer host.

### Mouse-key input
- QMK mouse keys emit ordinary HID mouse reports: movement with acceleration modes, buttons 1–8, and wheel up/down/left/right with step size and interval settings (`docs/features/mouse_keys.md`, VERIFIED). So the page sees ordinary `mousemove`, `mousedown/up`, `click`, `auxclick` (middle) and `contextmenu` (right) events. Middle-button default actions (autoscroll on Windows, paste on Linux) are cancelled on `mousedown` (MDN `auxclick_event`, VERIFIED).
- `wheel.deltaMode` is pixel/line/page. Which mode each browser reports for HID wheel steps is not documented in what was read: UNVERIFIED. Count events and direction signs, not magnitudes.
- **Pointer Lock** gives unbounded `movementX/Y` with no screen-edge clamping. `unadjustedMovement: true` requests raw input where the platform supports it (MDN, VERIFIED; Firefox 50+ per BCD). It makes the cursor invisible, so it suits "move N counts right" drills but not "move to the target". Use the visible cursor and target hit-testing for those.

### file://, storage, modules
- `localStorage` for `file:` URLs is **undefined behaviour**. Browsers currently seem to give each `file:` URL its own area, and this has changed over time (MDN `localStorage`, VERIFIED). Moving or renaming the HTML file probably loses progress, so build **export/import of progress to a JSON file** from day one. IndexedDB from file://: UNVERIFIED.
- ES modules: the current MDN guide only says to serve over a local server. That module `import` fails from file:// in Chrome (CORS, origin `null`) is from memory: UNVERIFIED. **Ship one classic script (or inline code) to be safe.**

### WebHID
WebHID is in Chrome 89+ and Edge; Firefox and Safari do not support it; Chrome for Android does not (BCD `api/HID.json`, VERIFIED). ZSA Live Training uses it, and needs extra setup on Linux (udev rules) per ZSA's blog (VERIFIED as a statement on blog.zsa.io/1912-live-training). The protocol is covered in digest 03.

## Verification table

| Drill | Most reliable check | Fallback |
|---|---|---|
| Typing symbols / numbers | `keydown.key` (and `beforeinput` text) against the target, any browser. Flag unexpected modifiers (mod-tap misfire) | — |
| Arrows, Home/End, PgUp/PgDn, Backspace/Delete | `keydown.code`/`key`, plus outcome in a `<textarea>` (caret position, text) | Outcome-only checking, vim-be-good style |
| Ctrl/Shift chords (copy, cut, paste, undo, redo) | `keydown` with `ctrlKey`/`shiftKey` + `preventDefault`, or outcome in a sandbox textarea | — |
| Browser-reserved chords (Ctrl+W/T/N/Tab) | Chrome/Edge **fullscreen** (delivered to the page) | Firefox / windowed: self-report "did it work?", or real-task mode |
| Alt+Tab, Alt+F4 | Chrome/Edge fullscreen + `keyboard.lock()` (Windows hook; X11 grab; GNOME Wayland after Allow) | `blur`/`visibilitychange` timing + self-report. Never make the page close itself |
| Win chords (Win+digit, Win+arrow, Ctrl+Win+arrow, Win+Shift+arrow) | Same capture mode; check `metaKey` + `code` | Real-task mode: perform it, then confirm by self-report; time to `blur` |
| Media keys | Probe screen per machine/browser; accept `AudioVolumeUp` and `VolumeUp` codes | Self-report (heard the volume change); or WebHID physical position |
| Pointer movement | `mousemove` + hit-testing visible targets (time, path efficiency) | Pointer Lock `movementX/Y` for direction/distance drills |
| Scrolling | `wheel` events: count and direction sign, not `deltaY` magnitude | `scroll` events on a long element |
| Mouse buttons | `mousedown.button` 0/1/2, `auxclick`, `contextmenu` (cancel defaults) | — |
| Layer accuracy independent of OS output | WebHID physical positions (digest 03), Chromium only | DOM `code` inference |

## Not verified or not reachable

- Whether a focused page receives keydown for media and volume keys on Windows 11 and GNOME, in any browser.
- Win+L, PrintScreen and the lone Super key under Keyboard Lock. GNOME's behaviour with Super while inhibited.
- Whether Keyboard Lock and Pointer Lock work from `file://` (only "file is a secure context" was verified). Whether `--app=file://…` windows count as Chromium app windows.
- Firefox: whether reserved keys reach content as keydown; Ctrl+Tab handling; behaviour in fullscreen. The file read was the `mozilla/gecko-dev` mirror, not the current Firefox repository.
- ES module imports and IndexedDB from `file://`. Wheel `deltaMode` per browser for HID wheel steps.
- KeyCombiner's source and licence. ShortcutFoo and Vim Adventures details (search snippets or memory only). typ.ing's current modes.
- `api.github.com` was blocked from the research environment, so no GitHub metadata (stars, last push) was checked.
