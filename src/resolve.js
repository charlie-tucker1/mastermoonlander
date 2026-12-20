// "How do I make X on this keyboard?"
//
// resolve(signature) returns the ways the layout can produce a character or shortcut, cheapest
// first. A path is { layer, tap, holds: [{ key, role: 'layer' | 'mod', mod? }], cost, via }.
// The trainer uses the best path for hints (which keys to light) and, when the keyboard is
// linked over USB, to check that the intended keys were the ones pressed.

import {
  KEYS, LAYERS, BINDINGS, LAYER_HOLD, HRM, PLAIN_MODS, NAV_MODS, UNSHIFT, COMBOS, KEYPAD,
  parseSig, isCharSig, sig, keyName,
} from './layout.js';

// What each key effectively sends on each layer when tapped (transparent keys fall to BASE).
// Layer-hold thumbs are not available as taps on their own layer.
function tapEmission(layer, index) {
  const own = BINDINGS[layer]?.[index];
  const em = own ?? (layer === 'BASE' ? null : BINDINGS.BASE[index]);
  if (!em) return null;
  const tap = em.type === 'taphold' ? em.tap : em;
  return tap && tap.type === 'key' ? { ...tap, own: Boolean(own) || layer === 'BASE' } : null;
}

const fingerOf = (k) => KEYS[k].hand + ':' + KEYS[k].finger + (KEYS[k].thumb ? '' : ':' + KEYS[k].col);

// One finger holds one key. Thumbs: one key per thumb.
function fingersClash(keys) {
  const seen = new Set();
  for (const k of keys) {
    const f = KEYS[k].thumb ? KEYS[k].hand + ':thumb' : KEYS[k].hand + ':' + KEYS[k].finger;
    if (seen.has(f)) return true;
    seen.add(f);
  }
  return false;
}

const FINGER_COST = { thumb: 0, index: 0, middle: 0, ring: 0.15, pinky: 0.35 };
function reachCost(k) {
  const key = KEYS[k];
  if (key.thumb) return 0.1;
  const rowCost = [0.9, 0.25, 0, 0.3, 1.3][key.row]; // home row is free; the number row and the lowest row are a reach
  const colCost = key.col === 0 || key.col === 6 ? 0.35 : key.col === 5 ? 0.1 : 0;
  return rowCost + colCost + FINGER_COST[key.finger];
}

// Ways to hold modifier `mod` while tapping `tapKey` on `layer`, cheapest first.
function modSources(layer, mod, tapKey) {
  const out = [];
  const tapHand = KEYS[tapKey].hand;
  if (layer === 'BASE') {
    // Home-row mods work only against a key on the other hand (chordal hold); thumbs are exempt.
    for (const hand of ['L', 'R']) {
      if (hand === tapHand && !KEYS[tapKey].thumb) continue;
      const k = HRM[hand][mod];
      if (k != null) out.push({ key: k, role: 'mod', mod, cost: 1 + FINGER_COST[KEYS[k].finger] });
    }
  }
  if (layer === 'NAV') {
    const k = NAV_MODS[mod];
    if (k != null) out.push({ key: k, role: 'mod', mod, cost: 0.8 + FINGER_COST[KEYS[k].finger] });
  }
  for (const p of PLAIN_MODS) {
    if (p.mod !== mod) continue;
    if (BINDINGS[layer]?.[p.key] && layer !== 'BASE') continue; // overridden on this layer
    out.push({ key: p.key, role: 'mod', mod, cost: 1.4 + reachCost(p.key) + (KEYS[p.key].hand === tapHand && !KEYS[p.key].thumb ? 0.6 : 0) });
  }
  return out.sort((a, b) => a.cost - b.cost);
}

function* combinations(lists) {
  if (!lists.length) { yield []; return; }
  const [head, ...rest] = lists;
  for (const h of head) for (const r of combinations(rest)) yield [h, ...r];
}

const cache = new Map();

/**
 * All ways to produce `signature`, cheapest first (at most `limit`).
 * Characters: 'a', '{', 'A'. Chords: 'C-c', 'C-S-ArrowLeft', 'M-1'. Named keys: 'Home', 'F2'.
 */
export function resolve(signature, { limit = 4, layer: onlyLayer = null } = {}) {
  const pickLayer = (list) => (onlyLayer ? list.filter((p) => p.layer === onlyLayer) : list).slice(0, limit);
  const hit = cache.get(signature);
  if (hit) return pickLayer(hit);
  if (signature[0] === '~' && signature.length > 1) { // a mouse key: '~btn-left', '~wheel-down', '~move-up'
    const [kind, dir] = signature.slice(1).split('-');
    const found = [];
    for (const lay of LAYERS) {
      (BINDINGS[lay] ?? []).forEach((em, k) => {
        if (!em || em.type !== 'mouse' || em.kind !== kind || (dir && em.dir !== dir)) return;
        if (LAYER_HOLD[lay] === k) return;
        const hold = { key: LAYER_HOLD[lay], role: 'layer', layer: lay };
        if (fingersClash([hold.key, k])) return;
        found.push({ layer: lay, tap: k, holds: [hold], cost: +(0.9 + reachCost(k)).toFixed(3), via: 'mouse' });
      });
    }
    found.sort((a, b) => a.cost - b.cost || a.tap - b.tap);
    cache.set(signature, found);
    return pickLayer(found);
  }
  const { key, mods } = parseSig(signature);
  const want = new Set(mods);
  const targets = [{ key, extraShift: false }];
  if (isCharSig(signature)) {
    // An upper-case letter is Shift + the letter; a shifted symbol can also be Shift + its base key.
    if (/^[A-Z]$/.test(key)) targets.push({ key: key.toLowerCase(), extraShift: true, only: true });
    if (UNSHIFT[key]) targets.push({ key: UNSHIFT[key], extraShift: true });
  } else if (mods.length && /^[A-Z]$/.test(key)) {
    targets[0].key = key.toLowerCase();
  } else if (mods.length && [...key].length === 1 && UNSHIFT[key]) {
    // Ctrl/Alt with a shifted symbol ('C-~' is Ctrl+Shift+`): the base key plus Shift.
    targets.push({ key: UNSHIFT[key], extraShift: true });
  }
  const upperOnly = targets.some((t) => t.only);
  const paths = [];
  for (const t of targets) {
    if (upperOnly && !t.only) continue;
    for (const layer of LAYERS) {
      for (let k = 0; k < KEYS.length; k++) {
        const em = tapEmission(layer, k);
        if (!em || em.key !== t.key) continue;
        if (!em.own) continue; // a transparent key is the BASE path; do not list it again per layer
        if (want.size && KEYPAD[layer]?.includes(k)) continue; // keypad keys are not shortcut keys
        if (em.mods.some((m) => !want.has(m) && !(t.extraShift && m === 'Shift'))) continue;
        const need = new Set([...want].filter((m) => !em.mods.includes(m)));
        if (t.extraShift) need.add('Shift');
        const layerHold = layer === 'BASE' ? [] : [{ key: LAYER_HOLD[layer], role: 'layer', layer, cost: 0.9 }];
        if (layerHold.length && layerHold[0].key === k) continue;
        const sources = [...need].map((m) => modSources(layer, m, k));
        if (sources.some((s) => !s.length)) continue;
        for (const combo of combinations(sources)) {
          const holds = [...layerHold, ...combo];
          const all = [...holds.map((h) => h.key), k];
          if (new Set(all).size !== all.length || fingersClash(all)) continue;
          // A key that sends the whole shortcut by itself is the designed route (copy on NAV, the
          // lock key in the corner): it beats assembling the same chord from modifiers.
          const whole = em.mods.length > 0 && need.size === 0;
          const cost = holds.reduce((s, h) => s + h.cost, 0) + reachCost(k)
            + (t.extraShift && !upperOnly ? 0.5 : 0) - (whole ? 1.0 : em.mods.length ? 0.35 : 0);
          paths.push({
            layer, tap: k, holds: holds.map(({ cost: _c, ...h }) => h), cost: +cost.toFixed(3),
            via: em.mods.length ? 'firmware' : t.extraShift ? 'shift' : 'direct',
          });
        }
      }
    }
  }
  paths.sort((a, b) => a.cost - b.cost || a.tap - b.tap);
  // Drop paths that only differ by a costlier modifier source for the same layer + tap key.
  const seen = new Set();
  const unique = paths.filter((p) => {
    const id = p.layer + ':' + p.tap + ':' + p.holds.map((h) => h.key).sort().join(',');
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  cache.set(signature, unique);
  return pickLayer(unique);
}

/**
 * The preferred path, or null when the layout cannot produce the signature.
 * `layer` pins the route (e.g. digits on NUM rather than the number row); if that layer cannot
 * make it, the overall best path is returned.
 */
export function bestPath(signature, layer = null) {
  return (layer && resolve(signature, { limit: 1, layer })[0]) || resolve(signature, { limit: 1 })[0] || null;
}

/** "hold Enter + U" style description of a path. */
export function describePath(path) {
  if (!path) return 'not on this layout';
  const holds = path.holds.map((h) => keyName(h.key));
  const tap = keyName(path.tap);
  return holds.length ? `hold ${holds.join(' + ')}, tap ${tap}` : `tap ${tap}`;
}

/** Every key a path touches, in press order. */
export function pathKeys(path) {
  return path ? [...path.holds.map((h) => h.key), path.tap] : [];
}

/**
 * What would this physical key have sent on another layer, or without the hold?
 * Used to classify a wrong key: e.g. expected '{' (SYM+U) and got 'u' -> the layer was not held.
 */
export function emissionsOfKey(index) {
  const out = {};
  for (const layer of LAYERS) {
    const em = BINDINGS[layer]?.[index];
    const tap = em && (em.type === 'taphold' ? em.tap : em);
    if (tap && tap.type === 'key') out[layer] = tap.sig;
  }
  return out;
}

/** Keys on the same hand, one step away in the grid (for "neighbouring key" errors). */
export function neighbours(index) {
  const k = KEYS[index];
  if (k.thumb) return KEYS.filter((o) => o.thumb && o.hand === k.hand && o.index !== index).map((o) => o.index);
  return KEYS.filter((o) => !o.thumb && o.hand === k.hand && o.index !== index
    && Math.abs(o.row - k.row) <= 1 && Math.abs(o.col - k.col) <= 1).map((o) => o.index);
}

/** Combo that sends this signature, if any (e.g. 'Escape' -> J+K). */
export function comboFor(signature) {
  return COMBOS.find((c) => c.sends === `<${signature}>`) ?? null;
}

export { sig };
