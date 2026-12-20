# 05 — Drill content: symbol frequencies from real code, and shortcut decks

Read on 2026-12-20. Facts and sources as found that day; nothing here was re-checked afterwards.

Two data files sit beside it: `symbol-frequencies.json` (Part A) and `shortcut-decks.json` (Part B, 21 decks, 322 items).

## Bottom line

In real code the symbol load is concentrated on a few characters. Python is dominated by `, " ( ) . =` (each 17–31 per 1,000 code characters), then `: [ ]`. C++ is dominated by `:` (from `::`), then `( ) , ; < > =`. The symbol pairs worth drilling as units are mostly bracket-closings followed by punctuation (`):`, `),`, `],`, `")`, `("`, `()`, `))`, and in C++ `::`, `);`, `();`, `>(`, `->`, `==`, `&&`). The mixed tokens that matter are a short list: `np.`, `pd.`, `self.`, `df.`, `df[`, `[:,` for Python, and `std::`, `cuda::`, `#include`, `#endif`, `#define`, `nullptr`, `const&` for C++. For shortcuts, the facts that change the design are these. Linux and Windows differ in places that hit the SYS layer directly: GNOME has no Ctrl+Super+Left/Right for workspaces, but Windows uses Win+Ctrl+Left/Right for virtual desktops. VS Code's multi-cursor, format and block-comment keys differ by OS. About a third of the core material is sequences (Vim, LazyVim's Space leader, Jupyter command mode, Excel Alt ribbon keys), not chords. And the browser or OS takes most of the window, tab and Super/Win shortcuts before a web page can see them.

## Part A — symbol frequencies (VERIFIED: computed here)

**Method.** Shallow clones (`git clone --depth 1`). Python: pandas `4df45fc08a4d`, numpy `13e23cf43bda`, scikit-learn `3426b1c6a974` (3,064 `.py` files, 27.9 M code characters). C++: fmt `3bbc14e19390`, nlohmann/json `7c4236557e83`, leveldb `29465588d3df`, NVIDIA/cccl `e5fc8d4e1514` (the CUDA code base: CUB, Thrust, libcu++; 9,920 files, 48.3 M characters). The script drops blank lines, comment-only lines (`#`, `//`), `/* */` blocks (which removes licence headers) and Python docstring lines, and strips leading indentation. String contents are kept. It is a regex filter, not a parser. Two control sets are also saved: Python with `tests/` directories excluded (9.0 M chars) and C++ without cccl (8.1 M chars). Full commit hashes are in the JSON `method` field.

**Per 1,000 code characters (top of each list):**

| Rank | Python (all) | Python (no tests) | C++ (all, incl. cccl) | C++ (no cccl) |
|---|---|---|---|---|
| 1 | `,` 30.7 | `,` 21.4 | `:` 30.7 | `(` 21.9 |
| 2 | `"` 22.2 | `.` 18.7 | `(` `)` 18.5 | `)` 21.9 |
| 3 | `(` `)` 22.0 | `(` `)` 17.5 | `,` 15.7 | `:` 21.1 |
| 4 | `.` 21.9 | `=` 17.4 | `;` 11.4 | `,` 17.5 |
| 5 | `=` 18.5 | `"` 14.1 | `>` 8.5 / `<` 8.5 | `;` 13.2 |
| 6 | `:` 8.8 | `:` 10.9 | `=` 7.8 | `"` 11.2 |
| 7 | `[` `]` 8.2 | `[` `]` 5.0 | `.` 6.4 | `=` 9.4 |
| 8 | `-` 3.1 | `'` 3.4 | `"` 6.1 | `{` `}` 7.2 |
| 9 | `'` 2.8 | `-` 3.3 | `{` `}` 5.4 | `>` 6.2 / `<` 5.8 |
| 10 | `*` 1.4 | `*` 1.8 | `/` 4.6, `#` 3.2, `&` 2.8, `*` 2.5 | `&` 3.5, `/` 3.3, `-` 3.1 |

Rare in both languages (below 0.5): `~ $ ^ ? ;` (Python) and `` ` @ $ ~ `` (C++). The test suites inflate Python's `"` and `[` (parametrised test data); the no-tests column is the better guide for hand-written analysis code.

**Symbol-only bigrams** (counted inside runs of two or more adjacent symbols): Python: `",` `):` `),` `],` `")` `("` `()` `])` `))` `["` `"]` `([` `":` `="` `==` `).` `]]` `',` `)]` `{"` `[[` `=[` `[:` `--` `**` `->`. C++: `::` (715k, five times the next) `);` `()` `))` `>(` `),` `==` `};` `//` `",` `")` `..` `{}` `("` `},` `>)` `&&` `*>` `>>` `++` `->` `(!` `(&`.
**Trigrams:** Python `"),` `"],` `"])` `():` `]),` `)),` `(["` `=["` `({"` `[:,`; C++ `));` `())` `();` `>()` `(),` `>::` `");` `>);` `*>(` `)))` `...`.

**Mixed tokens worth drilling as units** (counted from a fixed list of candidate shapes, so this is a ranking, not open discovery): Python `np.` 86k, `pd.` 59k, `self.` 41k, `df.` 13k, `[:,` 3.8k, `df[` 3.2k, `plt.` 2.6k, `__name__`, `os.`, `cls.`, `[:]`, `__all__`, `__future__`, `__class__`, `__init__`. C++ (all) `cuda::` 221k, `std::` 203k, `#include` 69k, `ptx::`, `#endif`, `thrust::`, `#if`, `detail::`, `#define`, `#pragma`, `nullptr` 8.5k, `cub::`, `#ifdef`, `const&`, `auto&`, `__device__`. Without cccl, `std::` leads (32k), then `json::`, `#include`, `#endif`, `#define`, `nullptr`, `#if`.

**What it implies for the layout (inference).** On the SYM layer, `( ) :` sit together on the right home row and `"` next to them, which suits Python's top pairs `):` `("` `")`. `,` and `.` are on the base layer too, so most commas never need SYM. `::` and `->` (C++) need a fast same-key double tap and a cross-hand `-` then `>` (both left top row). Weight drills by these rates, not uniformly.

## Part B — shortcut decks (sources opened; JSON has the URL on every item)

Sources opened with curl on 2026-12-20, all VERIFIED unless the item says otherwise:
- GNOME: help page https://help.gnome.org/gnome-help/shell-keyboard-shortcuts.html and https://help.gnome.org/gnome-help/shell-windows-tiled.html; default keys read from the GSettings schemas (gsettings-desktop-schemas `org.gnome.desktop.wm.keybindings`, gnome-shell `org.gnome.shell.gschema`, mutter `org.gnome.mutter.gschema`, HEADs f8a2714f5a07 / 9f080c599528 / 41875922dabb).
- Windows 11: https://support.microsoft.com/en-us/windows/keyboard-shortcuts-in-windows-dcc61a57-8ff0-cffe-9796-cb9706c75eec
- Chrome: https://support.google.com/chrome/answer/157179 (Windows & Linux tab). Firefox: support.mozilla.org returned a bot-challenge page, so the keys were read from Firefox source (`browser/base/content/browser-sets.inc.xhtml`, `browserSets.ftl`, `DevToolsStartup.sys.mjs`, HEAD cc211618aae8).
- VS Code: the official PDFs https://code.visualstudio.com/shortcuts/keyboard-shortcuts-linux.pdf and `…-windows.pdf`.
- Readline: https://tiswww.case.edu/php/chet/readline/rluserman.html (gnu.org reset the connection).
- Ptyxis: `src/org.gnome.Ptyxis.gschema.xml.in` at commit 2df3d4cfc2e2 (git clone from gitlab.gnome.org). Windows Terminal: `defaults.json` in microsoft/terminal (HEAD 296816d52f92).
- Neovim: `runtime/doc/quickref.txt` (HEAD 45a6de49c079). LazyVim: `lua/lazyvim/config/keymaps.lua` and `options.lua` (`mapleader = " "`, version 16.0.3, HEAD e2208579f588) and https://www.lazyvim.org/keymaps.
- JupyterLab: `packages/notebook-extension/schema/tracker.json` and `apputils-extension/schema/palette.json` (HEAD 9007ee13c20c).
- Excel: https://support.microsoft.com/en-us/office/keyboard-shortcuts-in-excel-1798d9d5-842a-42b8-9c99-9b7213f0040f

**Decks (id: items):** gnome-windows 20 · gnome-capture 9 · win-windows 19 · win-tools 12 · browser-tabs 17 · browser-find 15 · vscode-nav 18 · vscode-edit-linux 19 · vscode-edit-windows 20 · readline 18 · ptyxis 14 · windows-terminal 16 · vim-motions 20 · vim-insert-undo 10 · lazyvim-leader 16 · lazyvim-direct 12 · jupyter-command 16 · jupyter-edit 8 · excel-nav 13 · excel-edit 18 · excel-ribbon 12. Importance is my judgement for someone who writes Python and C++ analysis code, not a documented fact.

**Where Linux and Windows differ (VERIFIED from the sources above):**
- **Workspaces/desktops.** GNOME: Super+PageUp/PageDown, also Super+Alt+Left/Right and Ctrl+Alt+Left/Right. Windows: Win+Ctrl+Left/Right. **The SYS layer's Ctrl+Win+Left/Right is not a GNOME default** (absent from the wm schema), so on Fedora it does nothing unless rebound. Win/Super+Shift+Left/Right (move to monitor) and Super/Win+Left/Right/Up are the same on both. Super+1..9 (GNOME dash) and Win+1..9 (taskbar) both open or switch to the pinned app, so the SYS Win+1..5 slots work on both.
- **GNOME minimize** is Super+H; Windows Win+Down minimizes (GNOME Super+Down only unmaximizes). Task View: Win+Tab on Windows vs Super (overview) on GNOME, where Super+Tab is the app switcher.
- **Screenshots:** GNOME Print / Alt+Print / Shift+Print; Windows Win+Shift+S (region), Win+PrintScreen (file), PrintScreen opens snipping by default.
- **VS Code:** insert cursor above/below = Shift+Alt+Up/Down (Linux) vs Ctrl+Alt+Up/Down (Windows; Shift+Alt+Up/Down copies the line there); format document Ctrl+Shift+I vs Shift+Alt+F; block comment Ctrl+Shift+A vs Shift+Alt+A; go back Ctrl+Alt+- vs Alt+Left; peek definition Ctrl+Shift+F10 vs Alt+F12. Note that the Linux PDF's Ctrl+Shift+C opens an external terminal and the Windows close-window key is Ctrl+Shift+W.
- **Firefox:** downloads Ctrl+Shift+Y on Linux, Ctrl+J elsewhere (VERIFIED in `browserSets.ftl`). Search bar alt key Ctrl+J on Linux vs Ctrl+E.
- **Terminals:** both Ptyxis and Windows Terminal use Ctrl+Shift+C/V/T/W. Tab switching differs: Ptyxis Ctrl+PageUp/PageDown and Alt+1..0; Windows Terminal Ctrl+Tab and Ctrl+Alt+1..8. Ptyxis reopens a closed tab with Ctrl+Shift+Alt+T.

## Part C — what a web page cannot verify, and what is a sequence

**Taken before the page sees them (best judgement; another digest covers this).** Any Super/Win chord on either OS (overview, tiling, workspaces, Win+1..9, Win+Shift+S, Win+V, Win+L); Alt+Tab, Alt+F4, Ctrl+Alt+Del, Ctrl+Shift+Esc, Print-key screenshots; GNOME Ctrl+Alt+Left/Right and Alt+F2. Browser-reserved chords: Ctrl+T, Ctrl+N, Ctrl+W, Ctrl+Shift+W (Firefox marks these `reserved="true"`: VERIFIED in `browser-sets.inc.xhtml`); Ctrl+Shift+T, Ctrl+Tab, Ctrl+Shift+N, Ctrl+1..9 and F11/F12 are, from memory, also not cancellable in Chrome (UNVERIFIED). The Keyboard Lock API in Chromium full-screen can capture some of these (UNVERIFIED here). Most app shortcuts (VS Code, Excel, readline, Jupyter) are ordinary chords that a page can capture with `preventDefault`, as long as they do not collide with a reserved browser key. Ctrl+L, Ctrl+K, Ctrl+D, Ctrl+H, Ctrl+P can be cancelled in practice (UNVERIFIED). So the trainer should use a "did you press the right physical keys/layer" check for OS and browser shortcuts, not a live capture.

**Sequences rather than chords:** all Vim motions and operators (`gg`, `ciw`, `dd`, `f{char}`), LazyVim leader bindings (Space then letters, e.g. Space f r), LazyVim `]d` / `gd`, Jupyter command-mode keys (`D D`, `I I`, `0 0`, single letters A/B/M/Y), Excel Alt ribbon keys (Alt, H, O, I: press and release Alt, then letters), readline's `C-x C-u` undo, VS Code's `Ctrl+K` two-step chords (Ctrl+K Ctrl+S, Ctrl+K Ctrl+C), and tmux-style prefixes. In the JSON, a sequence is a `keys` list with more than one step.

## Not verified or not reachable

- **Items marked `UNVERIFIED (memory)` in `shortcut-decks.json` (10):** Vim `ciw` / `ci(` and Escape (true, but not in the quickref lines I opened); Jupyter `I I` (interrupt), `0 0` (restart) and Ctrl+S (not found in `tracker.json`; they live in another schema); Excel Ctrl+Shift+L (filter), Alt H O I (autofit), Alt W F F (freeze panes), Alt A S S (sort): not found on the support page as extracted.
- Firefox's Alt+1..9 tab keys on Linux (the modifier is a build macro I did not resolve) and Ctrl+Shift+P for private window: not checked. support.mozilla.org served a bot challenge.
- Jupyter Shift+Enter is defined only for edit mode in `tracker.json`. I did not find where command-mode Shift+Enter is bound.
- That Ptyxis is Fedora Workstation's default terminal: from memory. The GNOME Terminal help page downloaded but its shortcut table did not extract.
- Windows Terminal's Ctrl+C/Ctrl+V copy and paste come from the user settings template, not `defaults.json`. Not checked.
- The VS Code PDFs are undated and may lag the current default keybindings. Not cross-checked against `code --list-keybindings` or the docs site.
- The GNOME version of any particular Fedora release was not checked; the schemas are upstream HEAD, so a given Fedora release may differ slightly.
- Symbol counts include string contents and test code (see the control columns). No R, SQL, shell or notebook (`.ipynb`) code was counted. A Jupyter-heavy workflow would likely raise `df[`, `[:,`, `.loc[`, `.iloc[`, which this regex did not list.
- Nothing was run from the cloned repositories; they were only read.
