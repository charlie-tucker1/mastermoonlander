// The USB link: the keyboard itself reports every physical key press and the active layer.
//
// Protocol read from ZSA's firmware source (research/03-oryx-webhid-protocol.md): raw HID
// interface, usage page 0xFF60 / usage 0x61, 32-byte reports, no report ID. Send 0x01 to pair;
// the board then sends  05 <layer>  on layer changes and  06|07 <col> <row>  on key down|up.
// Key events are sent the instant a key moves, before the firmware decides tap or hold.
//
// NOT YET RUN AGAINST A REAL BOARD. Works only in Chrome and Edge, and only from a page served
// over http://localhost or https (the Key test on the Setup page shows what arrives).

import { LAYERS, LAYER_HOLD, NUM_LOCK_KEY } from './layout.js';

const VENDOR = 0x3297;
const USAGE_PAGE = 0xff60;
const USAGE = 0x61;
const ROW_START = [0, 7, 14, 21, 27];

/** Matrix position (as the firmware reports it) -> this trainer's key index, or -1. */
export function matrixToKey(row, col) {
  if (row >= 0 && row <= 4) {
    const n = [7, 7, 7, 6, 5][row];
    return col >= 0 && col < n ? ROW_START[row] + col : -1;
  }
  if (row === 5) return col === 3 ? 32 : col >= 0 && col <= 2 ? 33 + col : -1;
  if (row >= 6 && row <= 10) {
    const r = row - 6;
    const first = [0, 0, 0, 1, 2][r]; // the two lowest right-hand rows have no inner column(s)
    return col >= first && col <= 6 ? 36 + ROW_START[r] + (col - first) : -1;
  }
  if (row === 11) return col === 3 ? 68 : col >= 4 && col <= 6 ? 65 + col : -1;
  return -1;
}

/** Key index -> the firmware's LED index (for lighting a target key). */
export function keyToLed(index) {
  const left = (i) => {
    if (i === 32) return 35;
    if (i >= 33 && i <= 35) return i - 1;
    let row = 0;
    while (row < 4 && i >= ROW_START[row + 1]) row++;
    const col = i - ROW_START[row];
    return col <= 4 ? col * 5 + row : col === 5 ? 25 + row : 29 + row;
  };
  if (index < 36) return left(index);
  // The right half mirrors the left: find the mirror key's LED and add 36.
  const r = index - 36;
  if (r === 32) return 71;                 // red thumb
  if (r >= 33) return 36 + (35 - (r - 33) - 1); // 69,70,71 -> 70,69,68
  let row = 0;
  while (row < 4 && r >= ROW_START[row + 1]) row++;
  const n = [7, 7, 7, 6, 5][row];
  const colFromInner = r - ROW_START[row];
  const leftCol = n - 1 - colFromInner;
  return 36 + (leftCol <= 4 ? leftCol * 5 + row : leftCol === 5 ? 25 + row : 29 + row);
}

export function createHidLink({ onEvent, onStatus, layerMap = {} } = {}) {
  const st = {
    linked: false, device: null, firmware: null, protocol: null,
    layer: 'BASE', layerNumber: 0, layerMap: { ...layerMap },
    pressed: new Set(), lastDown: null, downAt: new Map(), upAt: new Map(),
    reports: 0, unknown: 0, log: [],
    recentlyDown(key, within = 350) {
      const up = st.upAt.get(key);
      return up != null && performance.now() - up <= within;
    },
  };
  const status = (text, extra = {}) => onStatus?.({ text, linked: st.linked, ...extra });
  const note = (line) => { st.log.push(line); if (st.log.length > 60) st.log.shift(); };

  async function send(...bytes) {
    const report = new Uint8Array(32);
    report.set(bytes);
    await st.device.sendReport(0, report);
  }

  function layerName(n) {
    return st.layerMap[n] ?? LAYERS[n] ?? `layer ${n}`;
  }

  function onReport(e) {
    const b = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
    const t = e.timeStamp > 0 ? e.timeStamp : performance.now();
    st.reports++;
    switch (b[0]) {
      case 0x00: {
        const end = b.indexOf(0xfe);
        st.firmware = new TextDecoder().decode(b.slice(1, end > 0 ? end : b.length)).replace(/\0+$/, '');
        note(`firmware ${st.firmware}`);
        break;
      }
      case 0x04:
        st.linked = true;
        note('paired');
        status('Linked');
        break;
      case 0x05: {
        st.layerNumber = b[1];
        // Learn the layer numbering from the thumb that is down when the layer changes: only when
        // exactly one layer thumb is down, the NUM-lock key has not been touched since it went
        // down (the lock changes the layer by itself), and no other number already has that name.
        const holds = Object.entries(LAYER_HOLD).filter(([, key]) => st.pressed.has(key));
        if (b[1] > 0 && holds.length === 1) {
          const [name, key] = holds[0];
          const lockSince = (st.downAt.get(NUM_LOCK_KEY) ?? -1) >= (st.downAt.get(key) ?? 0);
          const taken = Object.entries(st.layerMap).some(([n, nm]) => nm === name && Number(n) !== b[1]);
          if (!lockSince && !taken && st.layerMap[b[1]] !== name) {
            st.layerMap[b[1]] = name;
            onEvent?.({ type: 'hid', kind: 'layermap', map: { ...st.layerMap }, t });
          }
        }
        st.layer = b[1] === 0 ? 'BASE' : layerName(b[1]);
        note(`layer ${b[1]} (${st.layer})`);
        onEvent?.({ type: 'hid', kind: 'layer', layer: st.layer, number: b[1], t });
        break;
      }
      case 0x06:
      case 0x07: {
        const key = matrixToKey(b[2], b[1]); // column first, then row
        const downNow = b[0] === 0x06;
        if (key < 0) { st.unknown++; note(`${downNow ? 'down' : 'up'} row ${b[2]} col ${b[1]} (no key at that position)`); break; }
        if (downNow) { st.pressed.add(key); st.lastDown = key; st.downAt.set(key, t); }
        else {
          st.pressed.delete(key);
          st.upAt.set(key, t);
          // The lock key toggles a layer, and the board does not always report that change:
          // pairing again makes it state the layer it is really on.
          if (key === NUM_LOCK_KEY && st.device) send(0x01).catch(() => {});
        }
        note(`${downNow ? 'down' : 'up  '} key ${key} (row ${b[2]}, col ${b[1]})`);
        onEvent?.({ type: 'hid', kind: downNow ? 'down' : 'up', key, row: b[2], col: b[1], layer: st.layer, t });
        break;
      }
      case 0xfe:
        st.protocol = b[1];
        note(`protocol ${b[1]}`);
        break;
      case 0xff:
        note(`keyboard reported error ${b[1]}`);
        break;
      default:
        break;
    }
  }

  async function open(device) {
    st.device = device;
    if (!device.opened) await device.open();
    device.addEventListener('inputreport', onReport);
    await send(0x00); // firmware version (optional)
    await send(0x01); // pair: the board answers 04, then 05 <layer>
    await send(0xfe); // protocol version
    status('Waiting for the keyboard to answer…');
  }

  const api = {
    state: st,
    supported: () => Boolean(globalThis.navigator?.hid),
    /** Reconnect without a prompt if this browser was granted the device before. */
    async resume() {
      if (!api.supported()) return false;
      const devices = await navigator.hid.getDevices();
      const dev = devices.find((d) => d.vendorId === VENDOR && d.collections.some((c) => c.usagePage === USAGE_PAGE));
      if (!dev) return false;
      await open(dev);
      return true;
    },
    /** Ask the browser for the keyboard. Must be called from a click. */
    async connect() {
      if (!api.supported()) {
        status('This browser has no WebHID. Use Chrome or Edge, with the page opened from http://localhost.');
        return false;
      }
      try {
        const [dev] = await navigator.hid.requestDevice({ filters: [{ vendorId: VENDOR, usagePage: USAGE_PAGE, usage: USAGE }] });
        if (!dev) { status('No keyboard chosen.'); return false; }
        await open(dev);
        return true;
      } catch (err) {
        status(`Could not open the keyboard: ${err?.message ?? err}`);
        return false;
      }
    },
    async disconnect() {
      const dev = st.device;
      st.linked = false;
      st.device = null;
      st.pressed.clear();
      if (dev) {
        dev.removeEventListener('inputreport', onReport);
        try { await api.lightsOff(dev); } catch { /* ignore */ }
        try { await dev.close(); } catch { /* ignore */ }
      }
      status('Not linked');
    },
    /** Light one key (rgb 0-255 each). Lights follow the board's own brightness setting. */
    async light(index, [r, g, b]) {
      if (!st.linked || index < 0 || index > 71) return;
      await send(0x06, keyToLed(index), r, g, b);
    },
    async lightsOff(dev = st.device) {
      if (!dev) return;
      const report = new Uint8Array(32);
      report.set([0x05, 0x00]);
      await dev.sendReport(0, report);
    },
  };
  if (api.supported()) {
    navigator.hid.addEventListener('disconnect', (e) => {
      if (e.device === st.device) { st.linked = false; st.device = null; st.pressed.clear(); status('Keyboard unplugged'); }
    });
  }
  return api;
}
