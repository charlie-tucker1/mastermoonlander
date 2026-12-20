// Naming the mistake. Given what was asked for and what arrived, say which kind of slip it was,
// using the layout: the trainer then picks a repair drill for the kind, not just for the key.

import { KEYS, BINDINGS, LAYERS, HRM, LAYER_HOLD, parseSig, isCharSig, tapOf } from './layout.js';
import { bestPath, neighbours } from './resolve.js';

export const ERROR_CLASSES = {
  'layer-miss': 'Layer key not held: the key landed on the base layer.',
  'wrong-layer': 'Right key, wrong layer held.',
  neighbour: 'Right layer, neighbouring key.',
  mirror: 'Right position, other hand.',
  pair: 'Opening and closing bracket swapped.',
  direction: 'Wrong direction.',
  'mod-missing': 'A modifier was missing (released early, or not down yet).',
  'mod-extra': 'An extra modifier was down.',
  'mod-as-letter': 'A home-row modifier came out as its letter (hold was too short, or same-hand).',
  'letter-as-mod': 'A letter came out as a modifier shortcut (home-row mod fired while typing).',
  'shift-slip': 'Wrong case: Shift fired, or did not.',
  'base-reach': 'Used the base-layer key where the layer was asked for.',
  'thumb-roll': 'Space or Enter was still down when the next key went in, so its layer fired.',
  'thumb-missed': 'Space or Enter did not register: the next character came first.',
  'wrong-button': 'Wrong mouse button.',
  'off-target': 'Pressed outside the target.',
  other: 'Different key.',
};

const PAIRS = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<' };
const ARROWS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

function tapSigOn(layer, index) {
  const em = tapOf(BINDINGS[layer]?.[index]);
  return em && em.type === 'key' ? em.sig : null;
}

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

const HRM_KEYS = [...Object.values(HRM.L), ...Object.values(HRM.R)];
const HRM_MOD = Object.fromEntries(['L', 'R'].flatMap((hand) => Object.entries(HRM[hand]).map(([mod, key]) => [key, mod])));
const THUMBS = KEYS.filter((k) => k.thumb).map((k) => k.index);

/**
 * Classify a wrong key. `expected` is the item's signature, `got` the signature that arrived,
 * `layer` the layer the item is taught on, or the layer the drill is working on (optional).
 * Returns { cls, detail }.
 */
export function classify(expected, got, layer = null) {
  const exp = parseSig(expected);
  const g = parseSig(got);
  const path = bestPath(expected, layer);
  const layerSends = (lay, sigWanted) => Boolean(lay && lay !== 'BASE' && BINDINGS[lay]?.some((em, k) => em && tapSigOn(lay, k) === sigWanted));

  // A thumb tap (Space, Enter, Backspace, Tab) was wanted.
  if (!exp.mods.length) {
    const thumb = THUMBS.find((k) => tapSigOn('BASE', k) === expected);
    if (thumb != null) {
      // The thumb key next to it, on the same hand.
      if (THUMBS.some((k) => k !== thumb && KEYS[k].hand === KEYS[thumb].hand && tapSigOn('BASE', k) === got)) {
        return { cls: 'neighbour', detail: 'the thumb key next to it' };
      }
      // A key of the layer that thumb holds: the thumb was still down when the next key went in.
      // (Not when the layer the drill is working on sends that character itself.)
      const held = Object.entries(LAYER_HOLD).find(([, k]) => k === thumb)?.[0];
      if (held && !layerSends(layer, got) && layerSends(held, got)) {
        return { cls: 'thumb-roll', detail: `${expected} was held into ${held}` };
      }
    }
  }

  // Case slips first: same letter, different case.
  if (isCharSig(expected) && isCharSig(got) && expected !== got && expected.toLowerCase() === got.toLowerCase()) {
    return { cls: 'shift-slip', detail: /[A-Z]/.test(got) ? 'Shift was down' : 'Shift was not down' };
  }
  if (PAIRS[expected] === got) return { cls: 'pair', detail: `${got} for ${expected}` };

  // A key that sends the whole shortcut from a layer (NAV copy, SYS snap) pressed without the
  // layer: the base letter arrives. That is a missed layer, not a missing modifier.
  if (path && path.layer !== 'BASE' && path.holds.every((h) => h.role === 'layer') && tapSigOn('BASE', path.tap) === got) {
    return { cls: 'layer-miss', detail: `${path.layer} was not held` };
  }

  // Same key, different modifiers.
  if (exp.key.toLowerCase() === g.key.toLowerCase() && !sameSet(exp.mods, g.mods)) {
    const missing = exp.mods.filter((m) => !g.mods.includes(m));
    const extra = g.mods.filter((m) => !exp.mods.includes(m));
    if (missing.length && !extra.length) return { cls: 'mod-missing', detail: missing.join(' + ') + ' missing' };
    if (extra.length && !missing.length) {
      return isCharSig(expected)
        ? { cls: 'letter-as-mod', detail: extra.join(' + ') + ' was down' }
        : { cls: 'mod-extra', detail: extra.join(' + ') + ' extra' };
    }
    return { cls: 'mod-missing', detail: `had ${g.mods.join(' + ') || 'none'}, wanted ${exp.mods.join(' + ')}` };
  }

  // A character was wanted and a Ctrl/Alt/Win shortcut arrived: a home-row mod fired mid-word.
  if (isCharSig(expected) && g.mods.some((m) => m !== 'Shift')) {
    return { cls: 'letter-as-mod', detail: `${got} arrived` };
  }
  // A home-row Shift letter (f, j) was wanted and a different capital arrived: it was held into the next letter.
  if (isCharSig(expected) && /^[A-Z]$/.test(got) && HRM_KEYS.some((k) => HRM_MOD[k] === 'Shift' && tapSigOn('BASE', k) === expected)) {
    return { cls: 'letter-as-mod', detail: `${expected} was still down when the next letter went in, so it acted as Shift` };
  }

  if (path) {
    // A home-row modifier on the SAME hand as the key: the firmware treats that as typing.
    if (path.layer === 'BASE' && exp.mods.length && !KEYS[path.tap].thumb) {
      const sameHand = HRM_KEYS.find((k) => KEYS[k].hand === KEYS[path.tap].hand && exp.mods.includes(HRM_MOD[k]) && tapSigOn('BASE', k) === got);
      if (sameHand != null) {
        return { cls: 'mod-as-letter', detail: `${got} typed: a home-row modifier only works from the hand opposite the key` };
      }
    }
    // The hold key of the path came out as its own tap (K instead of Ctrl, or Space instead of NAV).
    for (const h of path.holds) {
      const tap = tapSigOn('BASE', h.key);
      if (tap && tap === got) {
        return h.role === 'mod' && path.layer === 'BASE' && HRM_KEYS.includes(h.key)
          ? { cls: 'mod-as-letter', detail: `${tap} typed instead of holding ${h.mod}` }
          : h.role === 'layer'
            ? { cls: 'layer-miss', detail: `${tap} typed: the hold was released too early` }
            : { cls: 'layer-miss', detail: `${tap} typed: ${path.layer} was not on yet` };
      }
    }
    // The tap key was right but the layer was not active.
    if (path.layer !== 'BASE') {
      if (tapSigOn('BASE', path.tap) === g.key && g.mods.every((m) => exp.mods.includes(m) || m === 'Shift')) {
        return { cls: 'layer-miss', detail: `${path.layer} was not held` };
      }
      for (const other of LAYERS) {
        if (other === path.layer || other === 'BASE') continue;
        if (tapSigOn(other, path.tap) === got) return { cls: 'wrong-layer', detail: `${other} instead of ${path.layer}` };
      }
      // A base-layer character from a key that the layer replaces, and that the layer itself
      // cannot send: the layer cannot have been active, whichever key was aimed at.
      if (isCharSig(got) && !layerSends(path.layer, got)) {
        for (let k = 0; k < KEYS.length; k++) {
          if (BINDINGS[path.layer][k] && tapSigOn('BASE', k) === got) {
            return { cls: 'layer-miss', detail: `${path.layer} was not held (and the key was a different one)` };
          }
        }
      }
    }
    // A neighbouring key, or the mirror key, on the intended layer.
    const onLayer = (k) => tapSigOn(path.layer, k) ?? (path.layer === 'BASE' ? null : tapSigOn('BASE', k));
    const gotBare = g.key;
    for (const k of neighbours(path.tap)) {
      const s = onLayer(k);
      if (s && (s === got || parseSig(s).key === gotBare)) {
        return ARROWS.has(exp.key) && ARROWS.has(g.key)
          ? { cls: 'direction', detail: `${g.key} for ${exp.key}` }
          : { cls: 'neighbour', detail: 'one key over' };
      }
    }
    const mirror = KEYS[path.tap].mirror;
    if (mirror != null) {
      const s = onLayer(mirror);
      if (s && (s === got || parseSig(s).key === gotBare)) return { cls: 'mirror', detail: 'other hand' };
    }
  }
  if (ARROWS.has(exp.key) && ARROWS.has(g.key)) return { cls: 'direction', detail: `${g.key} for ${exp.key}` };
  return { cls: 'other', detail: '' };
}

/**
 * Read a stream of key events from plain typing for home-row-mod misfires.
 * `events`: [{ t, type: 'down'|'up', key, sig }] in order; `text`: what was being typed.
 * Returns counts: letters that became shortcuts, stray modifier taps, and which mod keys fired.
 */
export function scanMisfires(events) {
  const out = { shortcuts: 0, strayMods: 0, byMod: {}, samples: [] };
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.type !== 'down') continue;
    if (e.sig == null) {
      // A bare modifier went down during typing. Shift is expected for capitals; the others are not.
      if (e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') {
        out.strayMods++;
        out.byMod[e.key] = (out.byMod[e.key] ?? 0) + 1;
      }
    } else if (/^(C-|A-|M-)/.test(e.sig)) {
      out.shortcuts++;
      if (out.samples.length < 8) out.samples.push(e.sig);
    }
  }
  return out;
}

// What to say about a kind of slip once it repeats. `setting: true` marks advice that names a
// keyboard setting: only the two changes the layout's own notes support (layout/README.md
// section 10) are ever suggested, and never more than one at a time.
const ADVICE = {
  'layer-miss': { share: 0.04, text: 'The layer thumb is arriving late or leaving early. Press the thumb first, feel it down, then the key, and keep it down until the character is on screen. Typing code (Symbols → Type code) gives runs of several symbols on one hold.' },
  'mod-as-letter': { share: 0.03, setting: true, text: 'Shortcuts are coming out as letters. Use the home-row modifier on the hand opposite the letter and hold it a beat longer. Only if that does not cure it: lower the tapping term from 250 to 220 ms in Oryx, and change nothing else at the same time.' },
  'letter-as-mod': { share: 0.01, setting: true, text: 'Letters are turning into shortcuts while typing. If it keeps happening, raise Tap flow from 100 to 150 ms in Oryx, and change nothing else at the same time.' },
  pair: { share: 0.03, text: 'Opening and closing brackets are swapping. The opener is always the left key of its pair: W E and C V on the left hand, U I and J K on the right.' },
  direction: { share: 0.03, text: 'Arrow directions are swapping. H J K L = left, down, up, right: the two outside keys go sideways, the two inside keys go down and up.' },
  neighbour: { share: 0.05, text: 'Fingers are landing one key over. Slow down until every press is on target; the speed comes back.' },
  'thumb-roll': { share: 0.01, text: 'Space or Enter is still down when the next key lands, so its layer fires. Lift the thumb before the next key.' },
  'mod-missing': { share: 0.03, text: 'A modifier is missing from chords. Put every modifier down before the key, and lift the key first.' },
};
export const ADVICE_MIN_COUNT = 3; // a slip has to repeat before it earns advice

/**
 * Advice for a tally of slips: at most one tip, for the kind that repeated most, and only once it
 * has happened at least three times and makes up a real share of the attempts.
 */
export function advise(classCounts, total) {
  const ranked = Object.entries(classCounts)
    .filter(([cls, n]) => ADVICE[cls] && n >= ADVICE_MIN_COUNT && n / Math.max(1, total) > ADVICE[cls].share)
    .sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return [];
  const [cls, count] = ranked[0];
  return [{ cls, count, text: ADVICE[cls].text, setting: Boolean(ADVICE[cls].setting) }];
}
