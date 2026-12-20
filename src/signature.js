// Turning browser events into the trainer's signatures ('{', 'C-c', 'C-S-ArrowLeft', 'Home').

import { sig } from './layout.js';

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'OS', 'Super', 'Hyper', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn']);

export function isModifierKey(key) {
  return MODIFIER_KEYS.has(key);
}

/** Canonical name for KeyboardEvent.key (browsers disagree on a few). */
export function canonKey(key) {
  if (key === ' ' || key === 'Spacebar') return 'Space';
  if (key === 'Esc') return 'Escape';
  if (key === 'Del') return 'Delete';
  if (key === 'OS' || key === 'Super') return 'Meta';
  if (key === 'Left' || key === 'Right' || key === 'Up' || key === 'Down') return 'Arrow' + key;
  if (key === 'Apps') return 'ContextMenu';
  return key;
}

/**
 * Signature of a keydown, or null for a bare modifier.
 * - A printing character with no Ctrl/Alt/Win is just the character ('{', 'A'): Shift is implied.
 * - With Ctrl/Alt/Win, letters are lower-cased and Shift is kept as a flag ('C-S-t').
 * - Named keys keep every modifier ('S-End', 'C-S-Tab').
 */
export function sigFromEvent(e) {
  const key = canonKey(e.key);
  if (isModifierKey(key) || key === 'Dead' || key === 'Unidentified' || key === 'Process') return null;
  const mods = [];
  if (e.ctrlKey) mods.push('Control');
  if (e.altKey) mods.push('Alt');
  if (e.metaKey) mods.push('Meta');
  const printing = [...key].length === 1;
  if (printing) {
    if (!mods.length) return key;
    const letter = /^[a-zA-Z]$/.test(key);
    if (letter && e.shiftKey) mods.push('Shift');
    return sig(letter ? key.toLowerCase() : key, mods);
  }
  if (e.shiftKey) mods.push('Shift');
  return sig(key, mods);
}

/** Bit mask of the modifiers down at an event (1 Ctrl, 2 Alt, 4 Shift, 8 Win). */
export function modMask(e) {
  return (e.ctrlKey ? 1 : 0) | (e.altKey ? 2 : 0) | (e.shiftKey ? 4 : 0) | (e.metaKey ? 8 : 0);
}

/** Pretty form for display: 'C-S-ArrowLeft' -> 'Ctrl + Shift + ←'. */
const PRETTY = {
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', Backspace: 'Bksp', Delete: 'Del',
  PageUp: 'PgUp', PageDown: 'PgDn', ContextMenu: 'Menu', PrintScreen: 'PrtSc', Space: 'Space',
  AudioVolumeMute: 'Mute', AudioVolumeDown: 'Vol −', AudioVolumeUp: 'Vol +',
  MediaTrackPrevious: 'Prev track', MediaTrackNext: 'Next track', MediaPlayPause: 'Play / pause',
};
const MOD_NAME = { C: 'Ctrl', A: 'Alt', S: 'Shift', M: 'Win' };

export function prettySig(s) {
  const parts = [];
  let rest = s;
  while (rest.length > 2 && rest[1] === '-' && MOD_NAME[rest[0]]) {
    parts.push(MOD_NAME[rest[0]]);
    rest = rest.slice(2);
  }
  const key = PRETTY[rest] ?? (rest.length === 1 && parts.length ? rest.toUpperCase() : rest);
  return [...parts, key].join(' + ');
}
