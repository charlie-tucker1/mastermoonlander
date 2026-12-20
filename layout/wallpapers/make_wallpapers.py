#!/usr/bin/env python3
"""Reference wallpapers for the Moonlander layout "quant driver".

Draws each layer as SVG and renders PNGs with a headless Chromium-family browser
(Edge, Chrome or Chromium). Standard library only.

    python make_wallpapers.py                     # 2560x1600 and 3840x2160
    python make_wallpapers.py --size 2256x1504    # any other screen (repeatable)
    python make_wallpapers.py --apps windows      # app-slot names from the "Windows desktop" column

The layer data below mirrors ../README.md (the layout's cheat sheet) and ../../src/layout.js.
If the Oryx layout changes, change it here too: `npm test` fails when this file and
src/layout.js disagree. App-slot names on the SYS wallpaper are read from the table in
section 9 of the cheat sheet; empty cells fall back to "App 1" ... "App 5".
"""
from __future__ import annotations

import argparse
import html
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
LAYOUT_MD = HERE.parent / "README.md"

# ---------------------------------------------------------------- colours
BG = "#0c111b"
BG_EDGE, BG_CENTRE = BG, "#131b2a"   # kept as names for the colour mixes below
KEY, KEY_STROKE = "#171f2e", "#2c374b"
TXT, DIM = "#d3dbe8", "#56627b"
INK = "#080b12"  # text on a filled (held) key
MOD = "#6ea8fe"
NAV, SYM, NUM, SYS, MOUSE = "#4cc9f0", "#f6b756", "#6fdc8c", "#b69cff", "#ff7da6"

SANS = "'Segoe UI', Inter, Cantarell, 'Noto Sans', 'DejaVu Sans', sans-serif"
MONO = "'Cascadia Code', Consolas, 'DejaVu Sans Mono', monospace"


def mix(a: str, b: str, t: float) -> str:
    pa = [int(a[i:i + 2], 16) for i in (1, 3, 5)]
    pb = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
    return "#%02x%02x%02x" % tuple(round(x + (y - x) * t) for x, y in zip(pa, pb))


# ---------------------------------------------------------------- geometry (key units)
# How far each column of a half sits below the middle-finger column, outer column first.
STAGGER = [0.42, 0.28, 0.14, 0.0, 0.14, 0.28, 0.42]
ROWS = [7, 7, 7, 6, 5]          # keys per row on one half (inner column has three keys)
THUMB_ANGLE = 35.0
BOARD_W, BOARD_H = 18.3, 7.75


def _left_half() -> dict[int, tuple[float, float, float, float, float]]:
    """Oryx key index -> (centre x, centre y, width, height, rotation)."""
    keys, idx = {}, 0
    for row, ncols in enumerate(ROWS):
        for col in range(ncols):
            keys[idx] = (col + 0.5, STAGGER[col] + row + 0.5, 0.92, 0.92, 0.0)
            idx += 1
    a = math.radians(THUMB_ANGLE)
    keys[32] = (7.44, 4.33, 0.95, 1.45, THUMB_ANGLE)            # red key
    for i, ix in enumerate((33, 34, 35)):                       # the three piano keys
        keys[ix] = (6.39 + i * 1.04 * math.cos(a), 5.64 + i * 1.04 * math.sin(a), 0.95, 1.45, THUMB_ANGLE)
    return keys


def geometry() -> dict[int, tuple[float, float, float, float, float]]:
    left = _left_half()
    keys = dict(left)
    # The right half is the mirror image; its indices run from the inner column outwards.
    mirror, li, ri = {}, 0, 36
    for ncols in ROWS:
        row = list(range(li, li + ncols))
        for j in range(ncols):
            mirror[ri + j] = row[ncols - 1 - j]
        li, ri = li + ncols, ri + ncols
    mirror.update({68: 32, 69: 35, 70: 34, 71: 33})
    for r, l in mirror.items():
        cx, cy, w, h, rot = left[l]
        keys[r] = (BOARD_W - cx, cy, w, h, -rot)
    return keys


GEO = geometry()

# ---------------------------------------------------------------- the layout
BASE = [
    "Esc", "1", "2", "3", "4", "5", "Del",
    "Tab", "Q", "W", "E", "R", "T", "NUM\nlock",
    "Ctrl", "A", "S", "D", "F", "G", "-",
    "Shift", "Z", "X", "C", "V", "B",
    "`", "Caps\nWord", "Alt", "←", "→",
    "Menu", "Space", "Bksp", "Win",
    "=", "6", "7", "8", "9", "0", "-",
    "PrtSc", "Y", "U", "I", "O", "P", "\\",
    "_", "H", "J", "K", "L", ";", "'",
    "N", "M", ",", ".", "/", "Shift",
    "↑", "↓", "[", "]", "Lock",
    "Esc", "Alt", "Tab", "Enter",
]
assert len(BASE) == 72

# What a BASE key does when held: (label, colour).
BASE_HOLDS = {
    15: ("Win", MOD), 16: ("Alt", MOD), 17: ("Ctrl", MOD), 18: ("Shift", MOD),
    52: ("Shift", MOD), 53: ("Ctrl", MOD), 54: ("Alt", MOD), 55: ("Win", MOD),
    32: ("MOUSE", MOUSE), 33: ("NAV", NAV), 34: ("NUM", NUM),
    68: ("Ctrl", MOD), 70: ("SYS", SYS), 71: ("SYM", SYM),
}


def layers(apps: list[str]) -> dict[str, dict]:
    def seq(start: int, labels) -> dict[int, str]:
        return {start + i: s for i, s in enumerate(labels)}

    return {
        "NAV": dict(colour=NAV, hold=33, how="hold Space", keys={
            11: "prev\ntab", 12: "next\ntab",
            **seq(15, ["Win", "Alt", "Ctrl", "Shift", "Alt\nTab"]),
            **seq(22, ["Undo", "Cut", "Copy", "Paste", "Redo"]),
            **seq(44, ["Home", "PgDn", "PgUp", "End"]),
            **seq(51, ["←", "↓", "↑", "→", "Bksp", "Del"]),
            **seq(57, ["scroll\n←", "scroll\n↓", "scroll\n↑", "scroll\n→"]),
        }),
        "SYM": dict(colour=SYM, hold=71, how="hold Enter", keys={
            **seq(8, ["`", "<", ">", "-", "|"]), **seq(15, ["!", "*", "/", "=", "&"]),
            **seq(22, ["~", "+", "[", "]", "%"]),
            **seq(44, ["^", "{", "}", "$", "\\"]), **seq(51, ["#", "(", ")", ":", '"']),
            **seq(57, ["@", ";", ",", ".", "?"]),
        }),
        "NUM": dict(colour=NUM, hold=34, how="hold Backspace, or tap NUM lock", keys={
            **seq(1, ["F1", "F2", "F3", "F4", "F5"]), 13: "NUM\nlock",
            **seq(37, ["F6", "F7", "F8", "F9", "F10", "F11"]),
            **seq(43, [":", "*", "7", "8", "9", "+", "F12"]),
            **seq(50, [",", "0", "4", "5", "6", "-", "="]),
            **seq(57, [".", "1", "2", "3", "/"]),
        }),
        "SYS": dict(colour=SYS, hold=70, how="hold Tab", keys={
            8: "close\nwindow", 9: "task\nview", **seq(15, apps),
            42: "RESET",
            **seq(44, ["desk\n←", "window\n← screen", "window\nscreen →", "desk\n→"]),
            **seq(51, ["snap\n←", "restore\n↓", "max\n↑", "snap\n→", "mute"]),
            **seq(57, ["prev", "vol −", "vol +", "next", "play"]),
        }),
        "MOUSE": dict(colour=MOUSE, hold=32, how="hold the left red thumb key", keys={
            16: "middle\nclick", 17: "right\nclick", 18: "left\nclick",
            **seq(51, ["move\n←", "move\n↓", "move\n↑", "move\n→"]),
            **seq(57, ["scroll\n←", "scroll\n↓", "scroll\n↑", "scroll\n→"]),
            71: "left\nclick",
        }),
    }


def app_slots(column: str) -> list[str]:
    """Names for Win+1..5 from the cheat sheet's table; 'App N' where a cell is empty."""
    names = [f"App {i}" for i in range(1, 6)]
    if LAYOUT_MD.exists():
        for line in LAYOUT_MD.read_text(encoding="utf-8").splitlines():
            m = re.match(r"\|\s*`[ASDFG]`\s*\|\s*Win\+([1-5])\s*\|([^|]*)\|([^|]*)\|", line)
            if m:
                value = (m.group(2) if column == "linux" else m.group(3)).strip()
                if value:
                    names[int(m.group(1)) - 1] = value.replace(" ", "\n", 1) if len(value) > 8 else value
    return names


# ---------------------------------------------------------------- drawing
def text(x, y, s, size, fill, *, weight=500, family=SANS, anchor="middle", spacing=0.0) -> str:
    extra = f' letter-spacing="{spacing:.2f}"' if spacing else ""
    return (f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size:.1f}" fill="{fill}" font-weight="{weight}" '
            f'font-family="{family}" text-anchor="{anchor}" dominant-baseline="central"{extra}>{html.escape(s)}</text>')


def em_width(s: str) -> float:
    """Rough width of a string in ems (proportional sans, semi-bold)."""
    total = 0.0
    for ch in s:
        if ch in "il.,:;'|!`\"":
            total += 0.28
        elif ch in "fjrt()[]{}/\\-− ":
            total += 0.36
        elif ch in "mwMW":
            total += 0.86
        elif ch.isupper() or ch.isdigit() or ch in "←→↑↓+=<>~^&%$#@?*_":
            total += 0.64
        else:
            total += 0.55
    return total


def label(cx, cy, s, u, fill, *, max_size=0.40, weight=600, tight=False) -> str:
    """A key legend, shrunk to fit; one or two lines. Single characters are large, words share one size."""
    lines = s.split("\n")
    if len(s) == 1:
        cap = max_size
    elif len(lines) == 1:
        cap = min(max_size, 0.26 if tight else 0.29)
    else:
        cap = min(max_size, 0.215 if tight else 0.25)
    size = min(cap, 0.76 / max(em_width(ln) for ln in lines)) * u
    family = MONO if len(s) == 1 and not s.isalnum() else SANS
    step = size * 1.12
    top = cy - step * (len(lines) - 1) / 2
    return "".join(text(cx, top + i * step, ln, size, fill, weight=weight, family=family) for i, ln in enumerate(lines))


def key_shape(cx, cy, w, h, rot, u, fill, stroke, width=1.0) -> str:
    return (f'<rect x="{-w * u / 2:.1f}" y="{-h * u / 2:.1f}" width="{w * u:.1f}" height="{h * u:.1f}" rx="{0.13 * u:.1f}" '
            f'fill="{fill}" stroke="{stroke}" stroke-width="{max(1.0, width * u / 60):.1f}" '
            f'transform="translate({cx:.1f} {cy:.1f}) rotate({rot:.1f})"/>')


def board(ox: float, oy: float, u: float, layer: dict | None, hints: bool = True) -> str:
    """All 72 keys. layer=None draws BASE (letters, home-row mods, thumb holds)."""
    out = []
    for i in range(72):
        gx, gy, w, h, rot = GEO[i]
        cx, cy = ox + gx * u, oy + gy * u
        if layer is None:
            if i in BASE_HOLDS:
                held, colour = BASE_HOLDS[i]
                out.append(key_shape(cx, cy, w, h, rot, u, mix(KEY, colour, 0.16), colour, 1.4))
                out.append(label(cx, cy - 0.15 * u, BASE[i], u, TXT, max_size=0.36))
                out.append(label(cx, cy + 0.24 * u, held, u, colour, max_size=0.21, weight=700))
            else:
                colour = NUM if i == 13 else TXT
                out.append(key_shape(cx, cy, w, h, rot, u, KEY, mix(KEY_STROKE, colour, 0.5) if i == 13 else KEY_STROKE))
                out.append(label(cx, cy, BASE[i], u, colour))
        elif i == layer["hold"]:
            colour = layer["colour"]
            out.append(key_shape(cx, cy, w, h, rot, u, colour, colour))
            out.append(label(cx, cy - 0.20 * u, "HOLD", u, INK, max_size=0.19, weight=800))
            out.append(label(cx, cy + 0.12 * u, BASE[i], u, INK, max_size=0.30, weight=700))
        elif i in layer["keys"]:
            colour, legend = layer["colour"], layer["keys"][i]
            hint = BASE[i].split("\n")[0]
            show_hint = hints and rot == 0 and hint != legend
            out.append(key_shape(cx, cy, w, h, rot, u, mix(KEY, colour, 0.17), colour, 1.4))
            out.append(label(cx, cy + (0.08 * u if show_hint else 0), legend, u, "#ffffff",
                             max_size=0.38 if show_hint else 0.40, tight=show_hint))
            if show_hint:
                out.append(text(cx - 0.36 * u, cy - 0.30 * u, hint, 0.17 * u, mix(DIM, colour, 0.45),
                                weight=600, anchor="start"))
        else:
            out.append(key_shape(cx, cy, w, h, rot, u, mix(BG_EDGE, KEY, 0.55), mix(BG_EDGE, KEY_STROKE, 0.55)))
            out.append(label(cx, cy, BASE[i], u, mix(BG_EDGE, DIM, 0.75), weight=500))
    return "".join(out)


def note_line(x: float, y: float, size: float, segments: list[tuple[str, str]], colour: str) -> str:
    """One centred line; segments are ('d', dim text) or ('k', key names)."""
    spans = ""
    for kind, s in segments:
        style = f'fill="{colour}" font-weight="700"' if kind == "k" else f'fill="{TXT}" fill-opacity="0.72" font-weight="400"'
        spans += f"<tspan {style}>{html.escape(s)}</tspan>"
    return (f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size:.1f}" font-family="{SANS}" text-anchor="middle" '
            f'dominant-baseline="central" style="white-space:pre">{spans}</text>')


def frame(W: int, H: int, body: str) -> str:
    # Flat background on purpose: a gradient makes each PNG about five times larger.
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">'
            f'<rect width="{W}" height="{H}" fill="{BG}"/>{body}</svg>')


def single(W, H, *, kicker, title, subtitle, colour, layer, notes) -> str:
    u = min(0.76 * W / BOARD_W, 0.52 * H / BOARD_H)
    # Everything sits between 9% and 90% of the height, clear of a top bar and a taskbar.
    ox, oy = (W - BOARD_W * u) / 2, 0.245 * H
    body = [
        text(W / 2, 0.100 * H, kicker, 0.017 * H, mix(BG_CENTRE, colour, 0.8), weight=700, spacing=0.0055 * H),
        text(W / 2, 0.148 * H, title, 0.058 * H, colour, weight=700),
        text(W / 2, 0.202 * H, subtitle, 0.022 * H, TXT, weight=400),
        board(ox, oy, u, layer),
    ]
    size, y = 0.0205 * H, oy + BOARD_H * u + 0.052 * H
    for segments in notes:
        body.append(note_line(W / 2, y, size, segments, colour))
        y += size * 1.8
    return frame(W, H, "".join(body))


def overview(W, H, all_layers: dict[str, dict]) -> str:
    u = min(0.44 * W / BOARD_W, 0.235 * H / BOARD_H)
    cells = [("BASE", MOD, "tap = letter · hold = modifier or layer", None)] + [
        (name, d["colour"], d["how"], d) for name, d in all_layers.items()]
    body = [text(W / 2, 0.046 * H, "QUANT DRIVER  ·  MOONLANDER", 0.014 * H, DIM, weight=700, spacing=0.005 * H)]
    row_h = 0.292 * H
    for n, (name, colour, how, layer) in enumerate(cells):
        col, row = n % 2, n // 2
        ox = W * (0.27 if col == 0 else 0.73) - BOARD_W * u / 2
        top = 0.094 * H + row * row_h
        # One text element so the description starts right after the name, whatever its width.
        body.append(
            f'<text x="{ox:.1f}" y="{top:.1f}" font-family="{SANS}" style="white-space:pre">'
            f'<tspan font-size="{0.026 * H:.1f}" font-weight="700" fill="{colour}">{name}</tspan>'
            f'<tspan font-size="{0.0165 * H:.1f}" font-weight="400" fill="{TXT}" fill-opacity="0.8">   {html.escape(how)}</tspan></text>')
        body.append(board(ox, top + 0.014 * H, u, layer, hints=False))
    return frame(W, H, "".join(body))


def pages(W: int, H: int, apps: list[str]) -> dict[str, str]:
    L = layers(apps)
    d, k = "d", "k"
    gap = "       "
    return {
        "0-overview": overview(W, H, L),
        "1-nav": single(W, H, kicker="WEEK 1", title="NAV", colour=NAV, layer=L["NAV"],
                        subtitle="hold Space with the left thumb  ·  the left home row becomes plain Win, Alt, Ctrl, Shift",
                        notes=[
                            [(d, "word left / right  "), (k, "D + H / L"), (d, gap + "select  "), (k, "F + arrow"),
                             (d, gap + "line start / end  "), (k, "Y / O")],
                            [(d, "Excel:  edge of a data block  "), (k, "D + arrow"), (d, gap + "select to the edge  "),
                             (k, "D + F + arrow"), (d, gap + "next / previous sheet  "), (k, "D + U / I")],
                            [(d, "next / previous tab  "), (k, "T / R"), (d, gap + "switch app  "), (k, "G"),
                             (d, gap + "undo, cut, copy, paste, redo  "), (k, "Z  X  C  V  B")],
                        ]),
        "2-sym": single(W, H, kicker="WEEK 2", title="SYM", colour=SYM, layer=L["SYM"],
                        subtitle="hold Enter with the right thumb",
                        notes=[
                            [(d, "pairs sit under neighbouring fingers:  "), (k, "< >"), (d, "  on W E" + gap), (k, "[ ]"),
                             (d, "  on C V" + gap), (k, "{ }"), (d, "  on U I" + gap), (k, "( )"), (d, "  on J K")],
                            [(d, "home row for Python:  "), (k, "="), (d, "  on F" + gap), (k, ":"), (d, "  on L" + gap),
                             (k, "#"), (d, "  on H" + gap), (k, '"'), (d, "  on ;")],
                            [(d, "no layer needed:  "), (k, "_"), (d, "  and  "), (k, "-"),
                             (d, "  on the two inner home-row keys" + gap), (k, "="), (d, "  top row, right inner key")],
                        ]),
        "3-mods": single(W, H, kicker="WEEK 3", title="BASE  ·  home-row mods", colour=MOD, layer=None,
                         subtitle="tap = the letter  ·  hold = the modifier  ·  use the hand opposite the letter",
                         notes=[
                             [(d, "left-hand letter, hold K:  "), (k, "K + C"), (d, " copy" + gap), (k, "K + V"),
                              (d, " paste" + gap), (k, "K + S"), (d, " save" + gap), (k, "K + Z"), (d, " undo" + gap),
                              (k, "K + T"), (d, " new tab")],
                             [(d, "right-hand letter, hold D or F:  "), (k, "D + L"), (d, " address bar" + gap),
                              (k, "D + /"), (d, " comment" + gap), (k, "F + Enter"), (d, " run cell")],
                             [(d, "pressed together:  "), (k, "J + K"), (d, " Esc" + gap), (k, "F + J"),
                              (d, " Caps Word" + gap + "one-handed chord: the plain Ctrl, Shift or thumb Alt")],
                         ]),
        "4-num": single(W, H, kicker="WEEK 4", title="NUM", colour=NUM, layer=L["NUM"],
                        subtitle="hold Backspace with the left thumb  ·  or tap NUM lock to stay in it",
                        notes=[
                            [(d, "4 5 6 on the home row  "), (k, "J K L"), (d, gap + "0 under  "), (k, "H"),
                             (d, gap + "decimal point under  "), (k, "N")],
                            [(d, "F-keys replace the number row.  Excel:  edit cell  "), (k, "F2"),
                             (d, gap + "toggle $ references  "), (k, "F4"), (d, gap + "recalculate  "), (k, "F9")],
                        ]),
        "5-sys": single(W, H, kicker="WEEK 4", title="SYS", colour=SYS, layer=L["SYS"],
                        subtitle="hold Tab with the right thumb",
                        notes=[
                            [(d, "the five home-row keys open pinned apps 1 to 5:  taskbar order on Windows, dash order on GNOME")],
                            [(d, "two windows side by side:  "), (k, "H"), (d, "  on one,  "), (k, "L"), (d, "  on the other" + gap + "flashing mode:  "),
                             (k, "RESET"), (d, "  (top-right key)")],
                        ]),
        "6-mouse": single(W, H, kicker="WHEN NEEDED", title="MOUSE", colour=MOUSE, layer=L["MOUSE"],
                          subtitle="hold the left red thumb key",
                          notes=[[(d, "for the occasional dialog box, not for real pointing")]]),
    }


# ---------------------------------------------------------------- rendering
def find_browser() -> str:
    candidates = [os.environ.get("MOONLANDER_BROWSER", "")]
    for root in (os.environ.get("ProgramFiles(x86)", ""), os.environ.get("ProgramFiles", "")):
        if root:
            candidates += [os.path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
                           os.path.join(root, "Google", "Chrome", "Application", "chrome.exe")]
    candidates += [shutil.which(n) or "" for n in
                   ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "microsoft-edge", "brave-browser")]
    for c in candidates:
        if c and os.path.isfile(c):
            return c
    sys.exit("No Chromium-family browser found. Set MOONLANDER_BROWSER to the path of chrome, chromium or msedge.")


def png_size(path: Path) -> tuple[int, int]:
    with open(path, "rb") as f:
        head = f.read(24)
    return struct.unpack(">II", head[16:24])


def render(browser: str, svg: str, png: Path, W: int, H: int, profile: str) -> None:
    page = Path(profile) / "page.html"
    page.write_text('<!doctype html><meta charset="utf-8"><style>html,body{margin:0;overflow:hidden;background:'
                    + BG_EDGE + '}svg{display:block}</style>' + svg, encoding="utf-8")
    for mode in ("--headless=new", "--headless"):
        if png.exists():
            png.unlink()
        subprocess.run([browser, mode, "--disable-gpu", "--hide-scrollbars", "--no-first-run",
                        "--force-device-scale-factor=1", f"--user-data-dir={profile}",
                        f"--window-size={W},{H}", f"--screenshot={png}", page.as_uri()],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120, check=False)
        # Edge's launcher returns before the screenshot is on disk: wait for a file that has stopped growing.
        last, deadline = -1, time.time() + 30
        while time.time() < deadline:
            now = png.stat().st_size if png.exists() else -1
            if now > 0 and now == last:
                break
            last = now
            time.sleep(0.5)
        if png.exists() and png_size(png) == (W, H):
            return
    sys.exit(f"Rendering failed for {png.name} (got {png_size(png) if png.exists() else 'no file'}, wanted {W}x{H}).")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--size", action="append", metavar="WxH", help="screen size in pixels (repeatable)")
    ap.add_argument("--apps", choices=("linux", "windows"), default="linux", help="which column of the cheat sheet names the app slots")
    ap.add_argument("--only", metavar="NAME", help="render one page, e.g. 1-nav")
    args = ap.parse_args()

    apps = app_slots(args.apps)
    names = list(pages(2560, 1600, apps))
    if args.only and args.only not in names:
        sys.exit(f"No page called {args.only!r}. The pages are: {', '.join(names)}.")
    browser = find_browser()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        for size in args.size or ["2560x1600", "3840x2160"]:
            W, H = (int(n) for n in size.lower().split("x"))
            out = HERE / f"{W}x{H}"
            out.mkdir(exist_ok=True)
            for name, svg in pages(W, H, apps).items():
                if args.only and args.only != name:
                    continue
                png = out / f"moonlander-{name}.png"
                render(browser, svg, png, W, H, profile)
                print(f"{png.relative_to(HERE)}  {png.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
