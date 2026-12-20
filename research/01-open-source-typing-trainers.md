# 01: Open-source typing trainers (survey for the Moonlander trainer)

Read on 2026-12-20. Facts and sources as found that day; nothing here was re-checked afterwards.

The repositories were cloned and read. Short hashes are the HEAD commits read. Nothing downloaded was run.

## Bottom line

None of these projects should be adopted as the base. The best algorithms sit in large build-chain apps under copyleft licences: keybr.com is AGPL-3.0, TypeScript/React, about 100k lines, NodeJS 26. Monkeytype is GPL-3.0, a pnpm monorepo with a backend. The small static ones (keyzen, ngram-type) have **no licence file**, so their code is not free to copy. None of them measures chords, layer holds or non-printing keys. keybr ignores Ctrl/Alt/Meta in its text input, and Monkeytype and keyzen read only characters. The one shortcut drill found (shortype) has no licence either, and it shows the real browser limit: reserved combinations can be scored only in fullscreen with the Keyboard Lock API. **Recommendation:** build a small dependency-free page and reimplement named formulas independently (ideas are not copyrightable): keybr's per-key confidence, its unlock and focus rule, and its learning-rate forecast; Monkeytype's weak-spot word sampler; ngram-type's pass-threshold drill shape; Amphetype's idea of mining your own text. Copy data only from permissively licensed files (ttyper/toipe word lists, MIT), or generate your own corpora from your own Python/C++ code.

## Survey table

Licence = read from the LICENSE file at the commit shown (VERIFIED unless marked otherwise).

| Project | Licence | Stack / size | Static? | Lessons and adaptation | Punct / nums / code | Chords or non-printing keys | Verdict |
|---|---|---|---|---|---|---|---|
| keybr.com `05a37bc` | AGPL-3.0 | TS/React monorepo, ~100k lines of .ts/.tsx; NodeJS 26 build (`docs/getting_started.md`) | Needs a build; server for accounts | Phonetic pseudo-words; per-key EMA speed → confidence; unlocks letters; focuses the weakest key | Yes: punctuation/capitals in guided mode, plus Numbers and Code lessons (§b) | No (modifiers are read only by UI hotkeys, `keybr-widget/lib/hooks/use-hotkeys.ts`) | Borrow the formulas, not the code (AGPL) |
| Monkeytype `b03a287` | GPL-3.0 | TS monorepo (frontend + backend), 2,295 files | Needs a build | Random words; "weakspot" funbox biases word choice | Punctuation/numbers toggles (`packages/schemas/src/configs.ts:413-414`); 446 language files, incl. `code_python`, `code_c++`, `code_cuda`, `code_vim`, `code_bash` | No | Borrow the weak-spot idea; GPL blocks copying |
| keyzen (wwwtyro) `c677231` | **None in repo** (README credits only an icon) | 355-line jQuery `keyzen.js`, static | Yes | One char unlocked at a time; a char "trains" until typed correctly 5 times in a row | All ASCII symbols; a `code-es6` order | No (`keypress` → char only) | Idea only; no licence to copy |
| keyzen-colemak `f6e17c8` | MIT (© 2012 Josh Kaufman) | Static, 15 files | Yes | Same as keyzen, Colemak order; punctuation after the letters | Yes | No | MIT, but trivial; idea only |
| keyzen-ergol `d422667` (fork of keyzen-colemak) | MIT (same text) | Static | Yes | Same | Yes | No | Same |
| keyzen-mlp | Not found | n/a | n/a | n/a | n/a | n/a | UNVERIFIED: no repo by that name found |
| ngram-type `b31347e` | **None** | Static: Vue 2, jQuery, Bootstrap vendored; `app.js` 420 lines | Yes | Fixed bigram/trigram/tetragram/word lists; a lesson repeats until min WPM **and** min accuracy are met (`app.js:347-354`; README "Features") | Letters only in the shipped n-gram sets; custom source allowed | No | Borrow the "gate on WPM and accuracy, repeat, widen" shape |
| ngrrram `8ea13c3` | GPL-3.0 | Rust CLI | Binary | ngram-type in a terminal, with layout emulation (README) | Per its data | No | Skip |
| speedtyper.dev `7778555` | MIT | NestJS backend + Next.js webapp; TypeORM/Postgres entities (`packages/back-nest/src/projects/…`) | Needs a server and DB | Real code snippets pulled from GitHub projects (README) | Real code | No | Skip; too heavy for a static page |
| Amphetype | GPL-3.0 (PyPI classifier; homepage gitlab.com/franksh/amphetype; v1.2.1) | Python 3 + Qt5 desktop app | Desktop | Per README/PyPI: mines your own texts and drills your slow words | Any text you load | No | Not cloned. Idea only: generate drills from your own corpus |
| ttyper `e218bad` | MIT | Rust TUI | Binary | Random words from a language file | Code word lists (README lists `c`, `csharp`, …) | No | MIT word lists are copyable data |
| toipe `93a0fb6` | MIT | Rust TUI | Binary | Random words; `-p` adds punctuation and sentence case (README) | Punctuation | No | Skip |
| tt `70bc8a3` | MIT/X | Go TUI | Binary | Top-1000 words or quotes | Little | No | Skip |
| thokr `adb3758` | MIT | Rust TUI | Binary | english/1k/10k word sets | No | No | Skip |
| smassh `3a09797` | GPL-3.0 | Python TUI (pyproject) | Python | Monkeytype-like | Per README | No | Skip |
| clavirio `48ad38a` | Apache-2.0 | Rust TUI, 125 files | Binary | 27 fixed drills (rows → numbers → symbols); weak-key practice from saved per-key accuracy (README l.57-63) | Numbers, symbols (lessons 22-27), code terms | No | The closest terminal analogue; Apache code is copyable with notice. Not read beyond the README |
| shortype `95890ec` | **None** (no LICENSE, no `license` field) | Preact/Vite, 176 files | Build | 350 Chrome/Terminal/macOS shortcut questions; raises the frequency of unmastered shortcuts; keeps the last 2 answers per question (README) | n/a | **Yes**, via `KeyboardEvent`, with fullscreen + `navigator.keyboard.lock()` (`src/utils/lock-keyboard.ts:39-43`); self-scoring fallback when a combination cannot be captured | The design pattern to copy (lock, then self-score fallback); its code cannot be copied |
| Techtonica keyboard-shortcuts-practice `8af3435` | ISC (`package.json`) | Express + webpack | Server | macOS shortcut quiz | n/a | Yes, browser-catchable combinations | Skip; not read beyond the file list |
| Keyflow (Userwithaname) `0f39ad7` | **None** | Unity/C#, 1,071 files | Desktop | Scores each key on seek time, contextual seek time (neighbours), improvement trend and accuracy, with bias sliders (README) | Can include symbols (toggle) | No | Borrow the "contextual seek time" and "trend" metric ideas only |

## (a) keybr's adaptive algorithm, from source (`05a37bc`, all VERIFIED)

**What is stored.** One `Result` per lesson (`packages/keybr-result/lib/result.ts`) holds the layout, text type, timestamp, length, time, errors and a **histogram**. The histogram has one row per code point: `hitCount`, `missCount`, and the mean `timeToType` in ms over the correct presses only (`packages/keybr-textinput/lib/histogram.ts`, `Histogram.from`). Per-keystroke steps (`codePoint`, `timeToType`, `typo`) are collapsed into that histogram; they are not stored individually. Samples under 40 ms or over 12,000 ms are invalid, and a lesson needs at least 3 distinct characters, length ≥ 10 and time ≥ 1 s. Results live in IndexedDB database `"history"` (`keybr-result-loader/lib/internal/local.ts:11`); settings live in localStorage (`keybr-settings/lib/preferences.ts`).

**Per-key speed.** `MutableKeyStats.append` (`keybr-result/lib/keystats.ts`) runs an exponential filter with α = 0.1 over the per-lesson mean times (`keybr-math/lib/filter.ts`): `f₁ = x₁; fₙ = 0.1·xₙ + 0.9·fₙ₋₁`. `timeToType` = the latest filtered value; `bestTimeToType` = the minimum filtered value ever.

**Confidence.** `packages/keybr-lesson/lib/target.ts`: `confidence = speedToTime(targetCPM) / filteredTimeToType`, where `speedToTime(v) = 60000 / v` ms (`result.ts:118`). Confidence ≥ 1 means the key is at target. The default target is **175 CPM (35 WPM)**, range 75–750 (`lesson/lib/settings.ts`, `lessonProps.targetSpeed`). **Accuracy plays no part in confidence**: misses are counted but excluded from the time.

**Unlocking and focus** (`packages/keybr-lesson/lib/guided.ts`, `update`). Letters are taken in frequency order (or keyboard order if `keyboardOrder`). At least 6 are always included, more if the `alphabetSize` slider asks. Every key with `bestConfidence ≥ 1` stays included. The next key is added when **every included key has `bestConfidence ≥ 1`**, or, with `recoverKeys` on, current `confidence ≥ 1`. The **focused key** is the included key with the lowest confidence below 1.

**Weighting the text toward the weak key.** No numeric weighting. The phonetic model's `Filter(included, focused)` makes **every generated pseudo-word contain the focused letter** (`keybr-phonetic-model/lib/filter.ts`; `phoneticmodel.ts:200-214`, `findPrefixes` starts words from prefixes containing it). With "natural words" on, dictionary words passing the filter are used first (up to 1,000), topped up with pseudo-words to at least 15.

**Learning rate and forecast** (`packages/keybr-lesson/lib/learningrate.ts`, `learningsession.ts`):
- It takes the last 30 samples of a key, then trims them to the latest "session". It walks back from the newest sample and cuts at the first gap over 1 hour, or at the first slowdown once at least 5 samples are behind it.
- It fits a polynomial of speed (CPM, from the filtered times) against lesson index: degree 1 if n ≤ 10, 2 if 11–20, 3 if more than 20.
- If R² ≥ 0.5, the learning rate is the derivative at the last index, and `remainingLessons` is the first i ≤ 50 where the fit reaches the target.

**Lesson score** (`result.ts`): `speed = length/(time/1000)·60` CPM; `accuracy = (length − errors)/length`; `score = speed·complexity/(errors+1)·(length/50)`, where `complexity` = the number of distinct characters.

**What can be reimplemented independently.** All of the above are short formulas and rules, so they can be rewritten from this description without copying code: the EMA α = 0.1, confidence = target time / filtered time, best-vs-current unlocking, min-6 alphabet, focus = lowest confidence, a word must contain the focused key, the session cut, polynomial degree by n, the R² ≥ 0.5 gate, the 50-lesson horizon, the score formula and the 40/12,000 ms validity bounds. Any copied code (or the phonetic model data) would bring AGPL-3.0 obligations; for a page served to others, that means publishing the source. Design gaps worth fixing in ours: confidence ignores errors, and there is no per-bigram or per-transition stat.

## (b) What keybr.com already offers beyond letters (VERIFIED from source)

- **Lesson types** (`keybr-lesson/lib/lessontype.ts`; UI labels in `page-practice/lib/settings`): Guided lessons, Common words (word list), Books, Custom text, **Source code**, **Numbers**.
- **Guided lessons options:**
  - "Add capital letters:" (`lesson.capitals`, 0–1 probability per word).
  - "Add punctuation characters:" (`lesson.punctuators`, 0–1). It draws `, . ! ? ; : ' " -` weighted 9, 8, 2, 2, 1, 1, 1, 1, 1 (`keybr-phonetic-model/lib/letter.ts:37-47`) and attaches them to words (`text/words.ts`, `mangledWords`).
  - Other options: "Prefer natural words", "Sort letters in the order of keyboard keys", "Unlock more letters:" (alphabet size), the recover-keys option, "Repeat each word:", "Target typing speed:", "Daily goal:".
  - **Caveat:** guided mode tracks and unlocks only the language's letters (`guided.ts`, `letters` = model letters). Punctuation is sprinkled in but never measured or focused adaptively.
- **Numbers:** 3–6-digit groups with no repeated adjacent digit and an optional "Benford's law" first digit (`numbers.ts`). All digits are included at once, with no unlocking.
- **Source code:** "Syntax:" covers C/C++ (also function prototypes and statements), C#, CSS, Go, HTML, Java, JavaScript expressions, PHP, **Python**, **Regex**, Rust, **Shell**, TypeScript (`keybr-code/lib/syntax.ts`). Flags: capitals, comments, defs, numbers, strings, types. The text is generated from grammars (`keybr-code/lib/syntax/*.g`). It tracks `Letter.programming` (`( ) { } "` …) but again includes all of them at once, with no unlocking.
- **Custom text:** up to 10,000 characters; options "Remove punctuation characters", "Transform to lowercase", "Shuffle words".
- **Books:** Alice in Wonderland, Jekyll and Hyde, The Call of the Wild and others (`keybr-content/lib/books/book.ts`), with letters-only and lowercase options.
- **Typing behaviour** (`textInput.*`): stopOnError, forgiveErrors, spaceSkipsWords.
- **Keyboard:** a "Matrix/Ergonomic" geometry (`keybr-keyboard/lib/geometry.ts:105`) and a layout-emulation setting.

So keybr.com can carry a learner who has finished its letters straight on to punctuation (the guided sliders), Python/Shell/C++ code and numbers. It has no adaptive tracking of symbols, and nothing for layers, navigation or shortcuts.

## Other mechanisms worth borrowing (ideas)

- **Monkeytype weak spot** (`frontend/src/ts/test/weak-spot.ts`, VERIFIED): each character keeps a running average of "ms since the previous keystroke, plus 5,000 ms if wrong". The average is cumulative for the first 50 presses and then an EMA with rate 1/50. Each next word is the highest-scoring of 20 random candidates. This is a simple way to fold errors into the score; keybr's confidence lacks it.
- **keyzen's mastery rule** (`keyzen.js`, VERIFIED): a character is "in training" until it has been typed correctly 5 times in a row. Any miss resets the counter for both the expected and the typed character. Words are 7 characters drawn from the training set, falling back to unlocked characters. This rule is a good fit for discrete layer facts (which key gives `{`).
- **ngram-type:** pass/fail gates on minimum WPM and accuracy per n-gram lesson, with the combination and repetition widened over time.
- **shortype:** reserved browser shortcuts need fullscreen plus Keyboard Lock; otherwise it falls back to "press C to reveal, Y/N to self-score". MDN marks `Keyboard.lock()` "Limited availability, not Baseline" (developer.mozilla.org/en-US/docs/Web/API/Keyboard/lock, opened Dec 20).

## Not verified or not reachable

- keyzen-mlp: no repository found by that name.
- Amphetype: the source was not cloned. The licence (GPL-3.0) and homepage come from the PyPI JSON; the features come from PyPI and search snippets.
- Which browsers support Keyboard Lock, and which OS-level combinations it can capture on Windows, GNOME and Fedora (Win key, Alt+Tab, Super+arrows): not tested. It is probably Chromium-only, and Firefox almost certainly cannot. **Assume OS-level shortcuts cannot be captured in a page and must be self-scored or inferred.**
- clavirio, Techtonica, smassh, tt, thokr, toipe, ttyper: read at README or file-list level only, not their adaptation code.
- keybr's UI label for `recoverKeys` (only its description text was found), and the full book list: partly read.
- How keybr.com's production site differs from this commit: not checked.
- The licence status of keybr's phonetic-model and word-list data files individually: not checked; assume AGPL with the repo.
