// Progress lives in the browser's localStorage, with JSON export and import as the backup:
// storage for a page opened from a file is tied to the file's path, so a moved file starts empty.

import { newState, newItem } from './model.js';

const KEY = 'moonlander-trainer/v1';

const plain = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const num = (x, fallback = 0) => (Number.isFinite(x) ? x : fallback);

/** One item record with every field present and of the right kind, whatever was stored. */
function repairItem(it) {
  const fresh = newItem(0);
  const src = plain(it);
  const n = num(src.n);
  return {
    ...fresh, ...src,
    n, pn: num(src.pn, n), acc: Math.min(1, Math.max(0, num(src.acc, 0.5))),
    win: Array.isArray(src.win) ? src.win.filter((x) => x === 0 || x === 1).slice(-40) : [],
    cold: Array.isArray(src.cold) ? src.cold.filter((c) => Array.isArray(c) && typeof c[0] === 'string').slice(-12) : [],
    conf: plain(src.conf), errs: plain(src.errs),
    rx: Number.isFinite(src.rx) ? src.rx : null, flow: Number.isFinite(src.flow) ? src.flow : null,
    rxN: num(src.rxN), flowN: num(src.flowN), hints: num(src.hints), last: num(src.last), box: num(src.box), due: num(src.due),
  };
}

export function migrate(raw) {
  const base = newState();
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return base;
  const items = {};
  for (const [id, it] of Object.entries(plain(raw.items))) items[id] = repairItem(it);
  return {
    ...base, ...raw,
    base: { ...base.base, ...plain(raw.base) },
    items, bigrams: plain(raw.bigrams), days: plain(raw.days),
    trials: Array.isArray(raw.trials) ? raw.trials.filter((t) => Array.isArray(t) && typeof t[1] === 'string') : [],
    settings: settingsOf(raw.settings),
  };
}

/** Saved settings, without ones the trainer no longer keeps. */
function settingsOf(raw) {
  const settings = { ...plain(raw) };
  delete settings.layerMap; // layer numbers once guessed from thumb holds; now BOARD_LAYERS in src/layout.js
  return settings;
}

export function createStore(storage = globalThis.localStorage) {
  let timer = null;
  let lastError = null;
  const api = {
    load() {
      try {
        return migrate(JSON.parse(storage.getItem(KEY) ?? 'null'));
      } catch (err) {
        lastError = err;
        return newState();
      }
    },
    saveNow(state) {
      try {
        state.savedAt = Date.now();
        storage.setItem(KEY, JSON.stringify(state));
        lastError = null;
        return true;
      } catch (err) {
        lastError = err;
        return false;
      }
    },
    /** Save soon (coalesces bursts of writes during a drill). */
    save(state) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; api.saveNow(state); }, 400);
    },
    flush(state) {
      if (timer) { clearTimeout(timer); timer = null; }
      return api.saveNow(state);
    },
    get error() { return lastError; },
    exportText(state) {
      return JSON.stringify({ ...state, exportedAt: new Date().toISOString(), app: 'moonlander-trainer' }, null, 1);
    },
    /** Parse an exported file. Throws with a readable message if it is not one. */
    importText(text) {
      let raw;
      try { raw = JSON.parse(text); } catch { throw new Error('That file is not JSON.'); }
      if (!raw || raw.v !== 1 || !raw.items || typeof raw.items !== 'object' || Array.isArray(raw.items)) throw new Error('That file is not a trainer export.');
      return migrate(raw);
    },
    clear() { storage.removeItem(KEY); },
  };
  return api;
}
