# Research

The evidence the trainer's design rests on. Five digests and two data files, all read or computed on
2026-12-20. Each digest marks its claims VERIFIED (read at the source named: a file at a commit, or a
page opened that day) or UNVERIFIED (search snippet, a secondary citation, or recall), and ends with a
list of what was not verified or could not be reached. "UNVERIFIED (memory)" means the research
assistant's own recall, not a source.

## The digests

### [01 Open-source typing trainers](01-open-source-typing-trainers.md)

A survey of about twenty open-source typing and shortcut trainers (keybr.com, Monkeytype, keyzen,
ngram-type, terminal trainers, shortype and others), with licence, stack and adaptation method for
each, and keybr's adaptive algorithm read from its source. Conclusion: none is a usable base, so the
trainer is a small dependency-free page that reimplements named ideas independently.

- None of the surveyed trainers measures chords, layer holds or non-printing keys; the ones with the
  best algorithms are AGPL-3.0 (keybr) or GPL-3.0 (Monkeytype), and the small static ones have no
  licence at all.
- keybr's per-key model: an exponential filter (α = 0.1) over per-lesson mean times, confidence =
  target time / filtered time, a new letter unlocked when every included key has best confidence ≥ 1,
  and the weakest key focused. Accuracy plays no part in confidence.
- Browser-reserved and OS shortcuts can be scored only in fullscreen with the Keyboard Lock API;
  otherwise they must be self-scored (shortype's pattern).

### [02 Shortcut trainers and browser limits](02-shortcut-trainers-and-browser-limits.md)

Tools that train shortcuts, layers or motions (Typey Type, vim-be-good, KeyCombiner, ShortcutFoo,
ZSA's Whack-a-Key), and, from Chromium, Firefox, MDN, the Keyboard Lock spec and GNOME source, what a
web page can and cannot observe from the keyboard and mouse.

- Plain typing, symbols, arrows, unreserved Ctrl/Shift chords, mouse buttons, pointer movement and
  wheel are visible from DOM events in every browser. Chrome withholds reserved chords (Ctrl+W/T/N/Tab)
  outside fullscreen, but delivers them in fullscreen.
- OS chords (Alt+Tab, Win/Super chords) need JavaScript fullscreen plus `navigator.keyboard.lock()`,
  which is Chromium-only and on GNOME Wayland needs a one-time Allow in GNOME's shortcut-inhibition prompt.
- Home-row mods: the firmware withholds events until it decides tap or hold, so a page sees the
  decision, not the physical press. `localStorage` on `file://` is undefined behaviour, so progress
  needs export and import.

### [03 The Oryx raw-HID protocol](03-oryx-webhid-protocol.md)

The ZSA Oryx raw-HID protocol as implemented in ZSA's firmware and module source and in Kontroll and
zapp, read at pinned commits, plus WebHID's rules and an untested minimal client.

- Current firmware pairs on a single `0x01` byte over the raw interface (vendor 0x3297, usage page
  0xFF60, usage 0x61, 32-byte reports, report ID 0); the board then pushes the highest active layer
  (`05 layer FE`) and every physical key-down and key-up (`06/07 col row FE`).
- Key events are emitted before tap-hold resolution and before combo processing, so they show each
  physical press at the moment it happens but say nothing about the outcome.
- WebHID is Chromium-only, needs a secure context (serve from `localhost`; `file://` is unverified),
  needs firmware built by Oryx with Live Training on, and shares the one USB session with Keymapp.

### [04 Learning science and scoring](04-learning-science-and-scoring.md)

Typing at scale (Dhakal et al., CHI 2018), learning curves, the "85% rule", contextual interference,
spacing, keybr's item model and QMK's tap-hold rules, turned into scoring and scheduling proposals,
each labelled as grounded in a source or as judgement.

- Speed and accuracy rise together across typists (168,000 people; mean uncorrected error 1.17%), and
  fast typing is roll-heavy, which is what causes accidental home-row-mod holds.
- The 85%-success result (Wilson et al. 2019) is for binary classification by gradient descent; it can
  set the difficulty of recall prompts but is not evidence for an 85% accuracy target in typing.
- Interleaving helps retention and transfer, but only modestly in applied studies (transfer SMD 0.34,
  not significant) and it lowers performance during practice; spacing helps (mean effect 0.46).

### [05 Drill content](05-drill-content.md)

Symbol frequencies measured from real Python (pandas, numpy, scikit-learn) and C++ (fmt,
nlohmann/json, leveldb, NVIDIA cccl) at pinned commits, and 21 application shortcut decks (322 items)
taken from official documentation and source.

- In Python code `, " ( ) . =` dominate; in C++ `:` (from `::`), then `( ) , ; < > =`. The pairs and
  tokens worth drilling as units are mostly bracket closings followed by punctuation, plus `np.`,
  `self.`, `std::`, `#include` and similar.
- GNOME has no Ctrl+Super+Left/Right for workspaces (Windows uses Win+Ctrl+Left/Right), and VS Code's
  multi-cursor, format and block-comment keys differ between Linux and Windows.
- About a third of the shortcut material is sequences (Vim, LazyVim's Space leader, Jupyter command
  mode, Excel's Alt ribbon keys), not chords; the browser or OS takes most window, tab and Super/Win
  shortcuts before a page can see them.

## The two data files

| File | What it is | Turned into code by |
|---|---|---|
| `symbol-frequencies.json` | Per-1,000-character symbol rates, symbol bigrams and trigrams, and mixed tokens, for four corpora (Python, Python without tests, C++, C++ without cccl), with the repositories, commits, file counts and filters in its `method` field | `tools/make_freq.py` → `src/content/freq.js` |
| `shortcut-decks.json` | 21 decks of application shortcuts; every item has an action, its keys (a list of steps; more than one step is a sequence), an importance and the source it was read from | `tools/make_appdecks.py` → `src/content/appdecks.js` |

The generated files carry these sources through: an item whose `source` contains `UNVERIFIED` is
marked unverified in the trainer. `make_appdecks.py` drops items the layout cannot produce and lists
them when run, so the trainer's item count can be lower than the JSON's. Edit the JSON and re-run the
tool; do not edit the generated files by hand.

## Limits

These digests were written by AI research assistants reading sources on one day. Claims marked
UNVERIFIED were not checked at source. Nothing here was tested on a physical keyboard: the
protocol, the browser behaviour and the misfire classes are read from source and documentation, not
observed on a Moonlander. Sources change; check a fact against its source before relying on it.
