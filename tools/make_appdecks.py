#!/usr/bin/env python3
"""Turn research/shortcut-decks.json into src/content/appdecks.js (the application decks).

    python3 tools/make_appdecks.py            (run from the repository root)
    python3 tools/make_appdecks.py --check    exit 1 if src/content/appdecks.js is out of date

Standard library only. It asks Node (src/resolve.js, the same route finder the trainer uses)
whether each key step can be produced on the layout, so a deck never asks for a key the
keyboard cannot send; items it cannot express or produce are dropped and listed on stdout.

Signatures follow src/signature.js: modifier prefixes in the order C- A- S- M-; a printing
character with no Ctrl/Alt/Win is itself (Shift implied: 'G', ':'); with Ctrl/Alt/Win a letter is
lower case with Shift as a flag ('C-S-t') and any other character is the character produced
('C-_' for Ctrl+Shift+-); named keys keep every modifier ('S-Tab', 'C-S-ArrowUp').
"""

import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_JSON = os.path.join(ROOT, 'research', 'shortcut-decks.json')
OUT_JS = os.path.join(ROOT, 'src', 'content', 'appdecks.js')

MOD_NAMES = {
    'ctrl': 'C', 'control': 'C', 'alt': 'A', 'option': 'A', 'shift': 'S',
    'super': 'M', 'win': 'M', 'windows': 'M', 'meta': 'M', 'cmd': 'M',
}
MOD_ORDER = ['C', 'A', 'S', 'M']

NAMED = {
    'left': 'ArrowLeft', 'right': 'ArrowRight', 'up': 'ArrowUp', 'down': 'ArrowDown',
    'arrowleft': 'ArrowLeft', 'arrowright': 'ArrowRight', 'arrowup': 'ArrowUp', 'arrowdown': 'ArrowDown',
    'pgup': 'PageUp', 'pageup': 'PageUp', 'pgdn': 'PageDown', 'pagedown': 'PageDown',
    'esc': 'Escape', 'escape': 'Escape', 'return': 'Enter', 'enter': 'Enter',
    'space': 'Space', 'leader': 'Space',  # LazyVim's leader is Space (options.lua: mapleader = " ")
    'del': 'Delete', 'delete': 'Delete', 'bksp': 'Backspace', 'backspace': 'Backspace',
    'tab': 'Tab', 'home': 'Home', 'end': 'End', 'insert': 'Insert', 'ins': 'Insert',
    'print': 'PrintScreen', 'printscreen': 'PrintScreen', 'prtsc': 'PrintScreen',
    'menu': 'ContextMenu', 'apps': 'ContextMenu',
}
CHAR_NAMES = {'plus': '+', 'minus': '-', 'comma': ',', 'period': '.', 'backtick': '`', 'equal': '=', 'equals': '='}

# US-ANSI Shift pairs (the same table as SHIFT_PAIRS in src/layout.js).
SHIFT_PAIRS = {
    '1': '!', '2': '@', '3': '#', '4': '$', '5': '%', '6': '^', '7': '&', '8': '*', '9': '(', '0': ')',
    '-': '_', '=': '+', '[': '{', ']': '}', '\\': '|', ';': ':', "'": '"', ',': '<', '.': '>', '/': '?', '`': '~',
}
SHIFTED = set(SHIFT_PAIRS.values())

# Decks whose single capital letters name a key cap, not a capital: JupyterLab command mode
# ('A' inserts a cell above; its Shift+M is listed separately) and Excel KeyTips (case-free).
KEYCAP_DECKS = {'jupyter-command', 'excel-ribbon'}

# The OS shells: everything in these decks is taken by the OS before a browser sees it.
OS_APPS = {'GNOME Shell', 'Windows shell'}

# Kept by Chrome (and partly Firefox) in a normal window, handed to the page in fullscreen
# (research/02: chromium accelerator_table.cc kReservedCommandIds, plus Back/Forward and Alt+Home).
# Ctrl+Shift+PageUp/PageDown (move tab) are not confirmed reserved; listed to be safe, since a
# key the page never receives would leave the drill waiting. Firefox also reserves Ctrl+Shift+P
# (private window); it is left out because Chrome, the browser with fullscreen pass-through and
# key lock, hands it to the page (VS Code's command palette would otherwise be locked away).
FULLSCREEN = {
    'C-t', 'C-n', 'C-w', 'C-S-t', 'C-S-n', 'C-S-w', 'C-Tab', 'C-S-Tab', 'C-PageUp', 'C-PageDown',
    'C-S-PageUp', 'C-S-PageDown', 'A-ArrowLeft', 'A-ArrowRight', 'A-Home', 'C-S-Delete',
} | {f'C-{d}' for d in '123456789'}
# Never delivered to a page even in fullscreen: Chrome's exit (Ctrl+Shift+Q on Linux) and
# toggle-fullscreen (F11) (research/02, IsReservedCommandOrKey). Only the USB link can check them.
OS_SIGS = {'A-Tab', 'A-F4', 'C-S-Escape', 'C-A-Delete', 'C-S-q', 'F11'}

WEIGHT = {'core': 8, 'useful': 5, 'advanced': 2}

# Where the source action names several directions but the key does one of them.
PROMPT_OVERRIDES = {
    ('lazyvim-direct', 'Window left/down/up/right'): 'Window left',
    ('jupyter-command', 'Cell up/down'): 'Select the cell above',
    ('windows-terminal', 'Move focus between panes'): 'Focus the pane to the left',
    ('excel-nav', 'Edge of data region'): 'Down to the edge of the data',
    ('excel-nav', 'Extend selection to edge'): 'Extend selection down to the edge',
}

PRETTY = {
    'ArrowLeft': '←', 'ArrowRight': '→', 'ArrowUp': '↑', 'ArrowDown': '↓', 'Escape': 'Esc',
    'Backspace': 'Bksp', 'Delete': 'Del', 'PageUp': 'PgUp', 'PageDown': 'PgDn', 'ContextMenu': 'Menu',
    'PrintScreen': 'PrtSc',
}
PRETTY_MOD = {'C': 'Ctrl', 'A': 'Alt', 'S': 'Shift', 'M': 'Win'}


class Drop(Exception):
    """An item that cannot be written as key signatures."""


def make_sig(key, mods):
    return ''.join(m + '-' for m in MOD_ORDER if m in mods) + key


def step_sig(names, deck_id):
    """One step (a list of key names pressed together) -> a signature."""
    mods, keys = set(), []
    for raw in names:
        name = raw.strip()
        low = name.lower()
        if low in MOD_NAMES:
            mods.add(MOD_NAMES[low])
        elif low in ('hold', 'click', 'drag', 'scroll', 'mouse') or low.startswith('mouse'):
            raise Drop('mouse or hold instruction')
        elif '..' in name:
            raise Drop('key range')
        else:
            keys.append(name)
    if not keys:
        return None  # a bare modifier: the caller decides
    if len(keys) > 1:
        raise Drop('two non-modifier keys in one step')
    name = keys[0]
    low = name.lower()
    if low in NAMED:
        return make_sig(NAMED[low], mods)
    if re.fullmatch(r'f([1-9]|1[0-9]|2[0-4])', low):
        return make_sig(name.upper(), mods)
    ch = CHAR_NAMES.get(low, name)
    if len(ch) != 1:
        raise Drop(f'unknown key name {name!r}')
    if ch.isalpha() and ch.isascii():
        letter = ch.lower() if (deck_id in KEYCAP_DECKS or mods) else ch
        if 'S' in mods:
            if mods == {'S'}:
                return letter.upper()
            return make_sig(letter.lower(), mods)
        return letter if not mods else make_sig(letter.lower(), mods)
    # Other printing characters: Shift turns the key into its shifted character.
    if 'S' in mods:
        mods.discard('S')
        if ch in SHIFT_PAIRS:
            ch = SHIFT_PAIRS[ch]
        elif ch not in SHIFTED:
            raise Drop(f'Shift with {ch!r} has no US shifted character')
    return make_sig(ch, mods) if mods else ch


def item_steps(keys, deck_id):
    """All steps of an item -> list of signatures, or raise Drop."""
    steps = []
    i = 0
    while i < len(keys):
        sig = step_sig(keys[i], deck_id)
        if sig is None:
            mods = [n for n in keys[i]]
            # Excel KeyTips: Alt tapped alone, then letters. Excel accepts Alt held with the first
            # letter too; a lone Alt has no signature, so the step is stored in the held form and the
            # item is flagged altTap (below) so the drill also accepts tap-then-letter.
            if [m.lower() for m in mods] == ['alt'] and i + 1 < len(keys):
                nxt = step_sig(['Alt'] + list(keys[i + 1]), deck_id)
                steps.append(nxt)
                i += 2
                continue
            raise Drop('bare modifier press')
        steps.append(sig)
        i += 1
    if not steps:
        raise Drop('no keys')
    return steps


def needs_of(steps, app):
    if app in OS_APPS:
        return 'os'
    need = 'page'
    for s in steps:
        if re.search(r'(^|-)M-', s) or s.startswith('M-') or 'PrintScreen' in s or s in OS_SIGS \
                or re.match(r'^(Audio|Media)', s.split('-')[-1]):
            return 'os'
        if s in FULLSCREEN:
            need = 'fullscreen'
    return need


def pretty_sig(s):
    parts = []
    rest = s
    while len(rest) > 2 and rest[1] == '-' and rest[0] in PRETTY_MOD:
        parts.append(PRETTY_MOD[rest[0]])
        rest = rest[2:]
    key = PRETTY.get(rest, rest.upper() if (len(rest) == 1 and parts) else rest)
    return ' + '.join(parts + [key])


def shorten(text, limit=40):
    text = re.sub(r'\s*\([^)]*\)', '', text).strip()
    if len(text) <= limit:
        return text
    cut = text[:limit - 1]
    if ' ' in cut:
        cut = cut[:cut.rfind(' ')]
    return cut.rstrip(' ,;:/-') + '…'


def slugify(text, limit=32):
    text = re.sub(r'\s*\([^)]*\)', '', text)  # notes in brackets are not part of the action
    s = re.sub(r'[^a-z0-9]+', '-', text.lower()).strip('-')
    if len(s) > limit:
        s = s[:limit]
        if '-' in s:
            s = s[:s.rfind('-')]
    return s or 'item'


NODE_CHECK = r"""
import { bestPath } from %(resolve)s;
import { parseSig, sig } from %(layout)s;
import { CLASS_TARGET } from %(model)s;
const sigs = JSON.parse(process.argv[1]);
const out = {};
for (const s of sigs) {
  const p = bestPath(s);
  const { key, mods } = parseSig(s);
  out[s] = { roundTrip: sig(key, mods) === s, path: p && { layer: p.layer, mods: p.holds.filter((h) => h.role === 'mod').length } };
}
console.log(JSON.stringify({ out, CLASS_TARGET }));
"""


def check_on_layout(sigs):
    url = lambda p: json.dumps('file://' + os.path.join(ROOT, 'src', p))
    script = NODE_CHECK % {'resolve': url('resolve.js'), 'layout': url('layout.js'), 'model': url('model.js')}
    res = subprocess.run(['node', '--input-type=module', '-e', script, json.dumps(sorted(sigs))],
                         capture_output=True, text=True, check=True)
    data = json.loads(res.stdout)
    return data['out'], data['CLASS_TARGET']


def class_of(sig, path):
    """Speed class of one step, the way src/items.js classOf names it (see CLASS_TARGET)."""
    if path['layer'] != 'BASE':
        return ['layer', 'layerMod', 'layerMod2'][min(path['mods'], 2)]
    if path['mods'] == 0:
        return 'punct'  # never 'letter': that class feeds the learner's baseline
    if path['mods'] == 1:
        return 'shift' if re.fullmatch(r'[A-Z]', sig) else 'chord'
    return 'chord2'


def main():
    with open(SRC_JSON, encoding='utf-8') as f:
        source = json.load(f)

    # Pass 1: signatures.
    parsed = []
    for deck in source:
        rows = []
        for n, it in enumerate(deck['items'], start=1):
            try:
                steps = item_steps(it['keys'], deck['id'])
                rows.append((n, it, steps, None))
            except Drop as e:
                rows.append((n, it, None, str(e)))
        parsed.append((deck, rows))

    all_sigs = {s for _, rows in parsed for _, _, steps, _ in rows if steps for s in steps}
    layout, class_target = check_on_layout(all_sigs)

    decks_out = []
    report = []
    total_kept = total_dropped = 0
    for deck, rows in parsed:
        deck_id = 'app-' + deck['id']
        items, dropped = [], []
        for n, it, steps, why in rows:
            label = ' then '.join('+'.join(step) for step in it['keys'])
            if steps is None:
                dropped.append(f'{label} ({it["action"]}): {why}')
                continue
            bad = [s for s in steps if not layout[s]['path']]
            if bad:
                dropped.append(f'{label} ({it["action"]}): not producible on this layout: {", ".join(bad)}')
                continue
            broken = [s for s in steps if not layout[s]['roundTrip']]
            if broken:
                dropped.append(f'{label} ({it["action"]}): signature does not round-trip: {", ".join(broken)}')
                continue
            classes = [class_of(s, layout[s]['path']) for s in steps]
            cls = max(classes, key=lambda c: class_target[c]['rx'])
            action = it['action']
            item = {
                'id': f'{deck_id}:{n}-{slugify(action)}',
                'deck': deck_id,
                'sig': steps[0],
                'steps': steps,
                'layer': None,
                'cls': cls,
                'weight': WEIGHT[it['importance']],
                'name': action,
                'prompt': PROMPT_OVERRIDES.get((deck['id'], action), shorten(action)),
                'sub': ' then '.join(pretty_sig(s) for s in steps),
                'needs': needs_of(steps, deck['app']),
                'modes': ['rx'],
                'source': it['source'],
            }
            if 'UNVERIFIED' in it['source']:
                item['verified'] = False
            # Excel's ribbon keys are "tap Alt, let go, then the letters" (the layout's own note says
            # to use the thumb Alt for them). The first step is stored as Alt+letter, which Excel
            # also accepts; the flag lets the drill accept the tapped form too and hint it.
            if [k.lower() for k in it['keys'][0]] == ['alt'] and len(it['keys']) > 1:
                item['altTap'] = True
                letters = [pretty_sig(steps[0]).split(' + ')[-1]] + [pretty_sig(s) for s in steps[1:]]
                item['sub'] = 'tap Alt, then ' + ', '.join(letters)
            items.append((n, item))
        dedupe_prompts(items)
        items.sort(key=lambda p: (-p[1]['weight'], p[0]))
        items = [it for _, it in items]
        total_kept += len(items)
        total_dropped += len(dropped)
        report.append((deck_id, len(items), dropped))
        if not items:
            continue
        decks_out.append({
            'id': deck_id, 'title': deck['title'], 'app': deck['app'], 'os': deck['os'],
            'layer': 'BASE', 'stage': 6, 'group': 'apps',
            'blurb': blurb(deck, items),
            'items': items,
        })

    text = render_js(decks_out)
    if '--check' in sys.argv:
        with open(OUT_JS, encoding='utf-8') as f:
            current = f.read()
        if current != text:
            sys.exit(f'{os.path.relpath(OUT_JS, ROOT)} is out of date: run python3 tools/make_appdecks.py')
        print(f'{os.path.relpath(OUT_JS, ROOT)} is up to date ({total_kept} items)')
        return
    with open(OUT_JS, 'w', encoding='utf-8') as f:
        f.write(text)
    for deck_id, kept, dropped in report:
        print(f'{deck_id}: {kept} kept, {len(dropped)} dropped')
        for d in dropped:
            print(f'    dropped  {d}')
    print(f'{len(decks_out)} decks, {total_kept} items kept, {total_dropped} dropped -> {os.path.relpath(OUT_JS, ROOT)}')


def dedupe_prompts(items):
    """Two items in a deck must not ask the same question: give each its bracketed note back."""
    groups = {}
    for _, it in items:
        groups.setdefault(it['prompt'], []).append(it)
    for prompt, group in groups.items():
        if len(group) < 2:
            continue
        for it in group:
            note = re.search(r'\(([^)]*)\)', it['name'])
            note = note.group(1).split(';')[0].strip() if note else ''
            if re.match(r'alt(ernate)?\b', note):
                it['prompt'] = shorten(prompt + ', second binding')
            elif note:
                it['prompt'] = shorten(f'{prompt}, {note}', 44)
        if len({it['prompt'] for it in group}) < len(group):
            for it in group[1:]:
                it['prompt'] = shorten(f"{it['prompt']}, {it['sub']}", 48)


def blurb(deck, items):
    n = len(items)
    seqs = sum(1 for it in items if len(it['steps']) > 1)
    parts = [f'{deck["app"]}: {n} shortcut{"s" if n != 1 else ""}']
    if seqs:
        parts[0] += f', {seqs} of them key sequences'
    needs = {k: sum(1 for it in items if it['needs'] == k) for k in ('os', 'fullscreen')}
    if needs['os'] == n:
        parts.append('The OS takes these before the page: they need fullscreen with key lock or the USB link')
    elif needs['os']:
        parts.append(f'{needs["os"]} need key lock or the USB link')
    if needs['fullscreen']:
        parts.append(f'{needs["fullscreen"]} need fullscreen')
    return '. '.join(parts) + '.'


def render_js(decks):
    lines = [
        '// Generated by tools/make_appdecks.py from research/shortcut-decks.json. Do not edit by hand:',
        '// change the JSON or the tool and run `python3 tools/make_appdecks.py`.',
        'export const APP_DECKS = [',
    ]
    for d in decks:
        head = {k: v for k, v in d.items() if k != 'items'}
        lines.append('  {')
        for k, v in head.items():
            lines.append(f'    {k}: {json.dumps(v, ensure_ascii=False)},')
        lines.append('    items: [')
        for it in d['items']:
            lines.append('      ' + json.dumps(it, ensure_ascii=False) + ',')
        lines.append('    ],')
        lines.append('  },')
    lines.append('];')
    return '\n'.join(lines) + '\n'


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError as e:
        sys.exit('node check failed:\n' + e.stderr)
