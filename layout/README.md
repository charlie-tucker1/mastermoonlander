# Moonlander layout: "quant driver" (built Dec 16, 2026)

This is the layout the trainer in this repository teaches. It is built in Oryx, ZSA's web configurator, as
layout `XQbmx` (<https://configure.zsa.io/moonlander/layouts/XQbmx/latest/0>). That layout is private in Oryx
at the time of writing, so the link opens only for its owner; everything about the layout is on this page and
in [`../src/layout.js`](../src/layout.js).

**State: flashed Dec 16, 2026.** Every timing number below is a starting value, not a measured one. One rule
stands above the rest: pain outranks speed.

## 1. The idea in four lines

1. **Hands stay on the home row.** Arrows, symbols, numbers, F-keys, window control and the mouse are all
   reached by holding a thumb key, never by moving a hand.
2. **Nothing was taken away.** QWERTY, the number row, both Shift keys, a plain Ctrl and Alt, and the four
   arrow keys are where the stock layout has them. Day one works exactly as before; the layers are added on top.
3. **One layout for Windows and Linux.** The keyboard sends Windows shortcuts (a Windows machine often cannot be
   reconfigured); Fedora is adjusted to match with the commands in §8.
4. **Thumb taps are unchanged** (Space, Backspace, Win · Esc, Alt, Tab, Enter). Only their *holds* are new.

## 2. BASE (layer 0)

```
Esc    1   2   3   4   5   Del            =      6   7   8   9   0   -
Tab    Q   W   E   R   T   NUM-lock       PrtSc  Y   U   I   O   P   \
Ctrl   A   S   D   F   G   -              _      H   J   K   L   ;   '
Shift  Z   X   C   V   B                         N   M   ,   .   /   Shift
`    CapsWord  Alt  Left Right                       Up  Down  [   ]   Win+L

thumb tap:   Space   Bksp   Win   (red) Menu      (red) Esc    Alt   Tab   Enter
thumb hold:  NAV     NUM    Win         MOUSE           Ctrl   Alt   SYS   SYM
```

**Home-row mods** (tap = the letter, hold = the modifier), mirrored on both hands:

```
A = Win   S = Alt   D = Ctrl   F = Shift      J = Shift   K = Ctrl   L = Alt   ; = Win
```

- **Use the hand opposite the letter.** Ctrl+C = hold `K`, tap `C`. Ctrl+Shift+T = hold `K`+`J`, tap `T`.
  A modifier and a letter on the *same* hand is read as typing (that is what stops misfires), so for
  one-handed chords use the plain `Ctrl` (left of A), `Shift`, or thumb `Alt`/`Esc-Ctrl`.
- `NUM-lock` toggles the NUM layer on and off (for long runs of number entry). `Menu` is the right-click key.
- `Win+L` (bottom-right corner) locks the screen: one key when leaving the desk.
- `CapsWord`: the next word comes out in capitals (`MAX_ROWS`), then it turns itself off.

**Combos** (press both at the same instant): `J`+`K` = Esc · `F`+`J` = Caps Word.

## 3. NAV (hold Space)

```
 .    .    .   Tab<  Tab>            Home  PgDn  PgUp  End    .
Win  Alt  Ctrl Shift AltTab          Left  Down  Up    Right  Bksp  Del
Undo Cut  Copy Paste Redo            wheel: left  down  up  right
```

- Left home row holds are **plain modifiers** here, so they combine with the arrows instantly:
  word jump = NAV + `D` + `H`/`L`; select to end of line = NAV + `F` + `O`.
- `Tab<` / `Tab>` = Ctrl+Shift+Tab / Ctrl+Tab (previous / next tab in a browser, editor or terminal).
- Redo sends Ctrl+Y (Excel, Office, most Windows apps). Many Linux apps want Ctrl+Shift+Z instead.

## 4. SYM (hold Enter)

```
`   <   >   -   |            ^   {   }   $   \
!   *   /   =   &            #   (   )   :   "
~   +   [   ]   %            @   ;   ,   .   ?
```

Brackets sit in open/close pairs under adjacent fingers; `( )` are on the right home row (`J K`), `=` and
`:` are on the home row because Python uses them constantly. `_` and `-` have their own keys on BASE
(inner column, home row). The arrangement is Pascal Getreuer's version 2 symbol layer with four keys changed: `\` in place of his arrow macro, `:` and `;` swapped, and `?` in place of `'` (§16).

## 5. NUM (hold Backspace, or lock with the NUM-lock key)

```
F1  F2  F3  F4  F5  .            .    F6  F7  F8  F9  F10  F11
                                 :    *   7   8   9   +    F12
                                 ,    0   4   5   6   -    =
                                      .   1   2   3   /
```

A numpad under the right hand with `4 5 6` on the home row. `*` and `+` are the numpad keycodes (same
result in almost every program). F-keys replace the number row: F2 (edit cell) = NUM + `2`.

## 6. SYS (hold Tab)

```
AltF4  TaskView  .   .   .               Desk<  WinMon<  WinMon>  Desk>  .   (top-right: RESET)
App1   App2   App3  App4  App5           Snap: left  down  up  right     Mute
                                         Prev  Vol-  Vol+  Next  Play
```

- `App1`–`App5` send Win+1 … Win+5: jump to (or launch) the first five pinned apps. See §9.
- `Snap` = Win+arrows (tile left/right, maximise, restore). `Desk<` `Desk>` = Ctrl+Win+Left/Right (virtual
  desktops). `WinMon<` `WinMon>` = Win+Shift+Left/Right (send the window to the other monitor).
- `RESET` (SYS + the top-right key) puts the board in flashing mode. No paperclip needed after the first flash.

## 7. MOUSE (hold the left red thumb key)

`H J K L` move the pointer · `N M , .` scroll left/down/up/right · `F` left click · `D` right click ·
`S` middle click · the Enter thumb is a second left click. For the occasional dialog box, not for real pointing.

## 8. Windows and Linux, one layout

Already identical on Fedora (GNOME defaults) and Windows: Win+1…5 pinned apps, Win+arrows snapping,
Win+Shift+arrows to the other monitor, Alt+Tab, Alt+F4, Win+L lock, Print Screen screenshot tool, media keys.

On GNOME (Fedora's default desktop), run these once so the two that differ match Windows:

```bash
gsettings set org.gnome.desktop.wm.keybindings switch-to-workspace-left "['<Control><Super>Left']"
gsettings set org.gnome.desktop.wm.keybindings switch-to-workspace-right "['<Control><Super>Right']"
# optional: Win+Tab opens the overview (Windows: Task View); Alt+Tab keeps switching apps
gsettings set org.gnome.desktop.wm.keybindings switch-applications "['<Alt>Tab']"
gsettings set org.gnome.shell.keybindings toggle-overview "['<Super>Tab']"
```

If it is KDE, Hyprland or Sway, the same four bindings are set in that desktop's own shortcut settings.

## 9. App slots (SYS + A S D F G)

Win+N opens the N-th pinned app: the taskbar order on Windows, the dash (favourites) order on GNOME.
The slot is the *role*, so the same finger means the same thing on both machines.

Fill in your own: one app per row, then pin the apps in that order on each machine. The SYS wallpaper
prints these names; empty cells print "App 1" to "App 5".

| Key (hold Tab +) | Sends | Linux | Windows |
|---|---|---|---|
| `A` | Win+1 | | |
| `S` | Win+2 | | |
| `D` | Win+3 | | |
| `F` | Win+4 | | |
| `G` | Win+5 | | |

## 10. Settings behind the feel (Oryx → gear icon)

| Setting | Value | What it does |
|---|---|---|
| Tapping term | 250 ms (300 ms on `A` and `;`) | How long a key must be held before it counts as a hold. Pinkies get longer so Win never fires by accident. |
| Chordal hold | on, thumbs excluded | Hold-key + another key on the **same hand** = typing, not a shortcut. |
| Permissive hold | on | Hold-key down, other key tapped and released inside it = shortcut at once, without waiting for the tapping term. |
| Tap flow | 100 ms | A hold-key pressed within 100 ms of the previous key is always a letter (fast typing never triggers a modifier). |

If letters turn into shortcuts while typing: raise Tap flow to 150. If shortcuts come out as letters: hold a
beat longer, or lower the tapping term to 220. Change one number at a time.

**Two known side effects of home-row mods.** (1) Holding `A` or `;` alone for a third of a second and letting
go sends a lone Win tap (Start menu / GNOME overview). (2) The same on `S` or `L` sends a lone Alt tap, which
in Excel lights up the ribbon key tips: press Esc. For Excel's Alt sequences (Alt, H, O, I …) tap the thumb
`Alt`, then the letters.

## 11. Flashing

1. Open the layout link in Chrome or Edge, signed in to Oryx → **Save to my keyboard** and follow the prompts;
   or **Download firmware** and flash the file with Keymapp (<https://zsa.io/flash>).
2. First time: put the board in flashing mode with the reset button (paperclip hole, top-left of the left half).
   Afterwards: SYS + top-right key.
3. On Fedora, Keymapp and browser flashing need ZSA's udev rules first
   (<https://github.com/zsa/wally/wiki/Linux-install>).
4. Keymapp (ZSA's desktop app) may not load a private layout in its live layer view. If it does not, "Make
   layout public" on the Oryx page is one click.

## 12. Learning order (one new thing per week; stop on pain)

1. **Week 1: NAV.** Hold Space + `H J K L`, then Home/End and Bksp/Del on the same layer. Stop reaching for the arrow keys.
2. **Week 2: SYM.** Type real Python (Monkeytype's code mode, or retype your own functions). Brackets first.
3. **Week 3: home-row mods.** Ctrl+C/V/X/Z/S/T/W with the opposite-hand rule. The old Ctrl key stays as the fallback.
4. **Week 4: NUM and SYS.** Number entry on the numpad; app slots and window snapping.
5. MOUSE and the combos whenever they come up.

Accuracy first (the trainer's bar is 95% right first time before speed counts), and do not start a new layer in a week that already
has a deadline in it.

**The trainer in this repository drills all of this** ([`../README.md`](../README.md); open `dist/trainer.html`
in Chrome or Edge). It follows the same order, measures every item against your own letter speed, and opens
the next stage when 80% of the current one is accurate. keybr.com stays the tool for letters; its *Add
punctuation characters* and *Add capital letters* sliders and its *Source code* lesson are worth turning on
there too.

## 13. Moves worth owning for spreadsheet, editor and terminal work

| Move | Keys |
|---|---|
| Jump / select to the edge of a data block (Excel) | NAV + `D` + arrow · NAV + `D`+`F` + arrow |
| Select column / row (Excel) | hold `K`, tap Space · hold `J`, tap Space |
| Next / previous sheet (Excel) | NAV + `D` + `U` / `I` (Ctrl+PgDn / PgUp) |
| Edit cell · toggle `$` references | NUM + `2` (F2) · NUM + `4` (F4) |
| Ribbon sequence (e.g. paste values: Alt, E, S, V) | tap thumb `Alt`, then the letters |
| Next / previous tab anywhere | NAV + `T` / `R` |
| Leave insert mode (Vim, Jupyter) | `J`+`K` together |
| Switch app · close window | NAV + `G` (Alt+Tab) · SYS + `Q` |
| Snap two windows side by side | SYS + `H`, then SYS + `L` on the other |
| Lock the screen | bottom-right corner key |

## 14. Left out on purpose

- **No alternative letter layout** (Colemak-DH, etc.): application shortcuts, Vim keys and every other keyboard
  are QWERTY.
- **No gaming layer, no macros that type text**, no lighting controls.
- The stock layout's Hyper/Meh keys: replaced by the SYS layer.

## 15. Reference wallpapers

[`wallpapers/`](wallpapers/) holds seven desktop backgrounds in two sizes (`2560x1600` for a 16:10 laptop panel,
`3840x2160` for a 16:9 monitor): `0-overview` (all six layers), then one per stage of §12:
`1-nav`, `2-sym`, `3-mods`, `4-num`, `5-sys`, `6-mouse`. Each shows the layer's keys in colour, the key to hold,
and the base letter in the corner of every key so the finger is easy to find. Set the one for the current week
(GNOME: Settings → Appearance → Add Picture; Windows: right-click the file → Set as desktop background).

Regenerate after a layout change, for another screen, or once the app-slot table in §9 is filled in (the SYS
image prints those names):

```bash
python3 layout/wallpapers/make_wallpapers.py                    # both sizes ("python" on Windows)
python3 layout/wallpapers/make_wallpapers.py --size 2256x1504   # any other screen
python3 layout/wallpapers/make_wallpapers.py --apps windows     # app names from the Windows column
```

It needs Python 3 and Edge, Chrome or Chromium. The layer data lives in that script as well as in Oryx, and a
third time in the trainer ([`../src/layout.js`](../src/layout.js)). After a change in Oryx, `npm run layout:check`
lists the keys where the trainer no longer matches, and `npm test` fails if the wallpaper script and the trainer
disagree with each other.

## 16. Sources

- Symbol layer: <https://getreuer.info/posts/keyboards/symbol-layer/index.html>
- ZSA "layout buffet" series: home-row mods <https://blog.zsa.io/layout-buffet-home-row-mods/> ·
  layers <https://blog.zsa.io/layout-buffet-layers/> · combos <https://blog.zsa.io/layout-buffet-combos/> ·
  mousing <https://blog.zsa.io/layout-buffet-mousing/>
- Timing features: <https://blog.zsa.io/chordal-hold/> · <https://blog.zsa.io/tap-flow/>
- Excel shortcut reference: <https://wallstreetprep.com/knowledge/excel-shortcuts>
