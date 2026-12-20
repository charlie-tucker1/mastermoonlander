// One stream of input events for the drills, whatever the source: the page's keyboard, mouse and
// wheel events, and (when linked) the keyboard's own reports of physical key presses.
//
// Event shapes handed to the listener:
//   { type: 'key', phase: 'down'|'up', sig, key, code, mods, repeat, t, native }
//   { type: 'wheel', dx, dy, t }
//   { type: 'pointer', kind: 'move'|'down'|'up'|'menu', button, x, y, dx, dy, t, native }
//   { type: 'focus', on: true|false, t }
//   { type: 'hid', kind: 'down'|'up'|'layer', key, layer, t }       (from hid.js, via inject)
// `t` is in the performance.now() time base.

import { sigFromEvent, modMask, canonKey } from './signature.js';

export function createInput(listener, { root = window, doc = document } = {}) {
  let capturing = false;   // while true the page swallows keys so the browser does not act on them
  let nativeKeys = false;  // a drill using a real text field lets ordinary editing keys through
  let onlyKeys = null;     // when set, swallow just these keys (the result screen's Space and Enter)
  let locked = false;
  const down = new Set();
  const stamp = (e) => (e && e.timeStamp > 0 ? e.timeStamp : performance.now());
  const emit = (ev) => { try { listener(ev); } catch (err) { console.error(err); } };

  // Keys the page must always swallow while a drill runs, even in native mode: they would leave
  // the page, scroll it, or open browser UI.
  const ALWAYS_BLOCK = (e) => e.key === 'Tab' || e.key === 'F1' || e.key === 'F3' || e.key === 'F5' || e.key === 'F6' || e.key === 'F7' || e.key === 'F10'
    || e.key === 'ContextMenu' || e.key === 'Alt' || e.key === 'Meta'
    || ((e.ctrlKey || e.metaKey) && ['s', 'p', 'f', 'g', 'd', 'l', 'r', 'o', 'u', 'j', 'h', 'k', 'b', 'e', 'n', 't', 'w'].includes(e.key.toLowerCase()))
    || (e.altKey && !e.ctrlKey);

  function onKey(phase) {
    return (e) => {
      if (!capturing) return;
      const key = canonKey(e.key);
      if (onlyKeys) { if (onlyKeys.includes(key)) e.preventDefault(); }
      else if (!nativeKeys || ALWAYS_BLOCK(e)) e.preventDefault();
      if (phase === 'down') down.add(e.code); else down.delete(e.code);
      emit({ type: 'key', phase, sig: phase === 'down' ? sigFromEvent(e) : null, key, code: e.code, mods: modMask(e), repeat: e.repeat, t: stamp(e), native: e });
    };
  }
  const handlers = [
    [root, 'keydown', onKey('down'), true],
    [root, 'keyup', onKey('up'), true],
    [root, 'wheel', (e) => { if (!capturing) return; emit({ type: 'wheel', dx: e.deltaX, dy: e.deltaY, mode: e.deltaMode, t: stamp(e), native: e }); }, { capture: true, passive: true }],
    [root, 'mousemove', (e) => { if (!capturing) return; emit({ type: 'pointer', kind: 'move', x: e.clientX, y: e.clientY, dx: e.movementX, dy: e.movementY, t: stamp(e), native: e }); }, true],
    [root, 'mousedown', (e) => { if (!capturing) return; emit({ type: 'pointer', kind: 'down', button: e.button, x: e.clientX, y: e.clientY, t: stamp(e), native: e }); }, true],
    [root, 'mouseup', (e) => { if (!capturing) return; emit({ type: 'pointer', kind: 'up', button: e.button, x: e.clientX, y: e.clientY, t: stamp(e), native: e }); }, true],
    [root, 'auxclick', (e) => { if (capturing && !onlyKeys) e.preventDefault(); }, true],
    [root, 'contextmenu', (e) => { if (!capturing || onlyKeys) return; e.preventDefault(); emit({ type: 'pointer', kind: 'menu', button: 2, x: e.clientX, y: e.clientY, t: stamp(e), native: e }); }, true],
    [root, 'blur', () => { down.clear(); emit({ type: 'focus', on: false, t: performance.now() }); }, false],
    [root, 'focus', () => emit({ type: 'focus', on: true, t: performance.now() }), false],
    [doc, 'fullscreenchange', () => { if (!doc.fullscreenElement) locked = false; emit({ type: 'screen', fullscreen: Boolean(doc.fullscreenElement), locked, t: performance.now() }); }, false],
  ];
  for (const [target, name, fn, opts] of handlers) target.addEventListener(name, fn, opts);

  return {
    /**
     * Start or stop swallowing keys. `native: true` lets a focused text field edit normally;
     * `only: [...]` swallows just the named keys and leaves the browser's own shortcuts alone.
     */
    capture(on, { native = false, only = null } = {}) { capturing = on; nativeKeys = native; onlyKeys = on ? only : null; if (!on) down.clear(); },
    get capturing() { return capturing; },
    /** Events from another source (the USB link) join the same stream. */
    inject(ev) { emit(ev); },
    caps() {
      return {
        fullscreen: Boolean(doc.fullscreenElement),
        keyboardLock: Boolean(doc.fullscreenElement) && locked,
        canLock: Boolean(globalThis.navigator?.keyboard?.lock),
        canFullscreen: Boolean(doc.documentElement.requestFullscreen),
        canHid: Boolean(globalThis.navigator?.hid),
      };
    },
    /**
     * Fullscreen, plus keyboard lock where the browser has it (Chrome, Edge). In fullscreen the
     * browser's own tab shortcuts reach the page; with the lock, so do Alt+Tab and the Win key.
     * Leave by holding Esc for two seconds.
     */
    async enterFullscreen() {
      try {
        if (!doc.fullscreenElement) await doc.documentElement.requestFullscreen();
        if (globalThis.navigator?.keyboard?.lock) {
          await navigator.keyboard.lock();
          locked = true;
        }
      } catch (err) {
        locked = false;
        return { ok: Boolean(doc.fullscreenElement), locked: false, error: String(err?.message ?? err) };
      }
      emit({ type: 'screen', fullscreen: true, locked, t: performance.now() });
      return { ok: true, locked };
    },
    async exitFullscreen() {
      try { globalThis.navigator?.keyboard?.unlock?.(); } catch { /* not supported */ }
      locked = false;
      if (doc.fullscreenElement) await doc.exitFullscreen();
    },
    destroy() {
      for (const [target, name, fn, opts] of handlers) target.removeEventListener(name, fn, opts);
    },
  };
}
