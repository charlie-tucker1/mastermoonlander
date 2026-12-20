# 03 — The Oryx raw-HID protocol, for a WebHID trainer

Read on 2026-12-20. Facts and sources as found that day; nothing here was re-checked afterwards.

Sources cloned with `--depth 1` and read, not run:

| Repo | Commit | What was read |
|---|---|---|
| github.com/zsa/qmk_firmware (branch `firmware25`, default) | `677f1bb8272a2ae591e95acde14afbc52b7c42fb` | `keyboards/zsa/moonlander/**`, `quantum/action.c`, `quantum/quantum.c`, `tmk_core/protocol/usb_descriptor.{c,h}`, `tmk_core/protocol/chibios/usb_main.c` |
| github.com/zsa/qmk_modules (the `modules/zsa` submodule, pinned to this exact commit) | `2e8d2aa0f443d33e7c7c7e7260216a69866e7f42` | `oryx/oryx.c`, `oryx/oryx.h`, `oryx/config.h`, `oryx/rgb_matrix_kb.inc` (GPL-2.0-or-later) |
| github.com/zsa/kontroll | `e8020dc0808d433a4779a2cd7836370421652f64` (v2.0.0, MIT) | `README.md`, `src/api.rs` |
| github.com/zsa/zapp (Kontroll's HID library) | `e0fbf2e1ed3952090c4d71c815708b420583a205` (MIT plus Commons Clause) | `zapp-hid-proto/src/lib.rs`, `zapp-core/src/hid.rs`, `zapp-core/src/device/ids.rs`, `udev/50-zsa.rules` |

**Note:** the files `quantum/oryx.c` and `quantum/oryx.h` no longer exist in the firmware repo. The protocol now ships as a QMK community module in `zsa/qmk_modules/oryx/`.

## Bottom line

A WebHID page can do what the trainer needs, and it is simpler than older ZSA posts suggest. Here is how it works:

1. Open the Moonlander's raw interface: vendor ID 0x3297, usage page 0xFF60, usage 0x61. Reports are 32 bytes with no report ID.
2. Send one byte, `0x01` (PAIRING_INIT). Current firmware pairs on the spot. The three-random-keys handshake from ZSA's 2022 blog post is gone; the handler falls straight through to "success".
3. From then on the keyboard pushes three things: the highest active layer (`05 layer FE`), and every physical key-down and key-up as `06/07 col row FE`.

The key events come from a hook that runs before tap-hold resolution and before combo processing. So the page sees each home-row-mod key and each combo key at the instant it goes down, by matrix position, whatever the OS then does with it.

There are three limits:
- It works only in Chromium browsers (Chrome and Edge 89+). Firefox has no WebHID.
- It needs firmware compiled by Oryx with Live Training left on.
- Keymapp or Kontroll can take over the session.

Per-key lighting of a target key is possible: one 32-byte report per LED. Everything below about browser focus is unverified.

## 1. USB identity and the raw interface

- **Moonlander rev A:** vendor 0x3297, product 0x1969. **Rev B:** product 0x1972. Both are named "Moonlander Mark I". VERIFIED in `keyboards/zsa/moonlander/reva/keyboard.json` and `revb/keyboard.json` @677f1bb. zapp's `ids.rs` @e0fbf2e agrees (`0x1969 | 0x1972 => Moonlander`; `is_moonlander_revb(pid) == 0x1972`).
- **Bootloader:** 0x3297:0x2003 (Ignition). Also VERIFIED: `revb/rules.mk` `DFU_ARGS` and `ids.rs`. A trainer should ignore it.
- **Raw interface:** usage page 0xFF60, usage 0x61. VERIFIED in `qmk_modules/oryx/config.h` (`RAW_USAGE_PAGE 0xFF60`, `RAW_USAGE_ID 0x61`).
- **Reports:** one Input report and one Output report, each 32 × 8-bit (`RAW_EPSIZE 32`). The collection has **no Report ID item**, so WebHID uses reportId 0. VERIFIED in `tmk_core/protocol/usb_descriptor.c` lines 650–671 and `usb_descriptor.h:292` @677f1bb. zapp confirms the framing: hidapi prepends a 0x00 report-ID byte on write (`hid.rs`: `REPORT_ID = 0x00`, `PACKET_SIZE = 33`). With WebHID, call `sendReport(0, 32 bytes)`.
- **Key positions on the wire:** keyboard and mouse collections are protected usages in Chrome, but 0xFF60 is not. The Chrome docs (developer.chrome.com/docs/capabilities/hid) say a page cannot send or receive reports in collections with protected usages, "e.g. generic keyboard, mouse". The Moonlander's ordinary keystrokes therefore stay invisible to WebHID. The raw interface is the only route to physical positions. VERIFIED (URL opened).

## 2. Commands (host → keyboard)

Byte 0 is the opcode, then the parameters, zero-padded to 32. These are the enum values of `Oryx_Command_Code` in `oryx.h`. The behaviour column comes from `oryx_handle_command()` in `oryx.c` @2e8d2aa. `ORYX_PROTOCOL_VERSION` is `0x06`.

| Op | Name | Params | Behaviour (VERIFIED in source) |
|---|---|---|---|
| 0x00 | GET_FW_VERSION | — | Replies `00` + ASCII `SERIAL_NUMBER` + `FE`. zapp splits the string at `/` into layout id and revision id. Works unpaired. |
| 0x01 | PAIRING_INIT | ignored (zapp sends six zero bytes) | Sets `paired = true`. Replies `04 FE` (PAIRING_SUCCESS), then immediately `05 <layer> FE`. |
| 0x02 | PAIRING_VALIDATE | ignored | No-op: "Keeping this for backwards compatibility with older versions of Wally / Keymapp". |
| 0x03 | DISCONNECT | — | Bluetooth only. Over USB it replies `FF FF` (unknown command), so **USB has no explicit unpair**. |
| 0x04 | SET_LAYER | [0]=on/off, [1]=layer | Only when paired. 0 → `layer_off(n)`; non-zero → `layer_move(n)`, which turns all other layers off. |
| 0x05 | RGB_CONTROL | [0]=0 release / 1 take | Take: switches to the `oryx_webhid_effect` RGB mode (not saved to EEPROM). Release: clears the buffer and reloads the saved effect from EEPROM. Replies `08 <state>`. |
| 0x06 | SET_RGB_LED | [0]=LED index, [1..3]=R,G,B | Writes `webhid_leds[idx]` and takes control if not already held. **No bounds check on idx**: never send ≥ 72. |
| 0x07 | SET_STATUS_LED | [0]=0–5, [1]=on/off | The six indicator LEDs. Takes status-LED control. |
| 0x08 | UPDATE_BRIGHTNESS | [0]=1 up / 0 down | RGB value step, not saved. |
| 0x09 | SET_RGB_LED_ALL | R,G,B | Every LED. |
| 0x0A | STATUS_LED_CONTROL | [0]=0/1 | Replies `0B <state>`. Releasing turns all six indicator LEDs off. |
| 0x0B / 0x0C | SET/GET_AUTOMOUSE | — | Navigator only. Otherwise replies error 0xFF. |
| 0x0D–0x15 | telemetry, diagnostics, radio, BLE slots, blob, freeze | — | Wireless Voyager. On a Moonlander the weak defaults answer with "unknown" or reset payloads. |
| 0xFE | GET_PROTOCOL_VERSION | — | Replies `FE 06 FE`. |
| other | — | — | Replies `FF FF`. |

**Paired-only commands:** only SET_LAYER checks `paired`. The RGB and status-LED commands do not check it. VERIFIED in `oryx.c`.

## 3. Events (keyboard → host)

| Byte 0 | Name | Layout (VERIFIED in `oryx.c`) |
|---|---|---|
| 0x00 | FW version | ASCII serial, then `FE` |
| 0x01, 0x02 | PAIRING_INPUT, PAIRING_KEY_INPUT | Defined in the enum, **never sent** by this firmware (nothing calls them) |
| 0x03 | PAIRING_FAILED | `03 FE`. The function exists but nothing in the module or the Moonlander directory calls it. |
| 0x04 | PAIRING_SUCCESS | `04 FE` |
| 0x05 | LAYER | `05 <layer> FE`. The layer is `get_highest_layer(layer_state \| default_layer_state)`, 0-based, in Oryx layer order. It is sent only when the highest layer actually changes (a `current_layer` cache absorbs OSL's triple update). |
| 0x06 | KEYDOWN | `06 <col> <row> FE` (**column first**, then row: `event[1]=key.col`, `event[2]=key.row`). zapp decodes it the same way (`column: params[0], row: params[1]`). |
| 0x07 | KEYUP | `07 <col> <row> FE` |
| 0x08 | RGB_CONTROL | `08 <0/1>` (no stop byte) |
| 0x09, 0x0A | TOGGLE_ / TRIGGER_SMART_LAYER | `09 FE`, `0A FE`. Emitted by Oryx-generated keymap code (callers not in the public module). |
| 0x0B | STATUS_LED_CONTROL | `0B <0/1>` |
| 0xFE | PROTOCOL_VERSION | `FE 06 FE`. zapp special-cases a leading 0xFE as this event. |
| 0xFF | ERROR | `FF <code>`. Codes are 0x00–0x03 (pairing, defined but never emitted), 0x04 RGB matrix not enabled, 0x05 status LED out of range, 0xFF unknown command. |

`ORYX_STOP_BIT` is `-2` stored in a `uint8_t`, which gives 0xFE. Parse the fixed offsets above instead of scanning for 0xFE: a layer number, column or row can never be 0xFE on a Moonlander, but binary payloads can contain it.

## 4. When key events start, and what they mean

- **The sequence:** zapp's handshake (`zapp-hid-proto::process_packet`, `kontroll/src/api.rs::handshake`) is:
  1. Send `00`.
  2. On the version reply, send `01` + six zero bytes, then `FE`.
  3. Expect `04`, `05 layer`, then `FE 06`.

  The firmware itself needs only `01`; GET_FW_VERSION is not a precondition. VERIFIED from both sides.
- **Before pairing:** no key or layer events are sent; `pre_process_record_oryx` and `layer_state_set_oryx` both check `rawhid_state.paired`. Typing behaves normally. VERIFIED.
- **How pairing ends over USB:** a failed `send_report`. On the Moonlander (ChibiOS) that is `usb_endpoint_in_send(..., TIME_MS2I(100), ...)` (`usb_main.c:459`). An IN report that the host does not collect within 100 ms therefore unpairs the board. **Inference, UNVERIFIED:** when the page closes the device, the OS stops polling that endpoint, the next key event times out, and pairing ends. Each such failure may also stall the firmware by up to 100 ms once. Pairing is RAM state, so unplugging clears it.
- **When events fire (VERIFIED, `quantum/action.c:133`, `quantum/quantum.c:280–284`):** the module hook runs inside `pre_process_record_quantum()`, which `action_exec()` calls **before** `action_tapping_process()`, and the hook runs before `process_combo()`. So:
  - Every physical down and up is reported at the time it happens, before the 250 ms tapping term decides tap or hold, and before J+K become Esc.
  - The event says nothing about the outcome. To score home-row mods, the trainer must infer hold vs tap from timing and overlap (or from what the OS saw), or watch for the NAV/SYM layer event.
  - Layer-tap holds (Space→NAV and the others) do produce a `05` event once the hold resolves.
  - Modifier holds (F = Shift) produce no layer event.
- **Kontroll README, VERIFIED (quoted):** "The keyboard keeps one live session, on the connection (USB or Bluetooth) of the last app that opened it. Layer changes are only accepted from that session, and live key and layer events only go to it."

  The firmware tracks the session per *transport* (USB vs BLE), not per client (`session_transport` in `oryx.c`). On a wired Moonlander, Keymapp and the page share the one USB session. Whether the OS delivers each input report to every open handle is UNVERIFIED. Quit Keymapp while training.

## 5. Build option

- The protocol is compiled in when the `zsa/oryx` module is listed. `keyboards/zsa/moonlander/keymaps/oryx/keymap.json` lists exactly that, and `oryx/qmk_module.json` turns on `"raw": true`. VERIFIED.
- `oryx/config.h` defines `ORYX_ENABLE` and `ORYX_CONFIGURATOR`. VERIFIED.
- `oryx.h` declares `oryx_state_live_training_enabled`, but nothing in the module or the Moonlander directory defines or reads it. VERIFIED by grep.
- **Oryx setting:** ZSA's Feb 2021 post (https://blog.zsa.io/2102-changes-roudnup/, opened) describes an Oryx config toggle, **"Disable Live Training"**. It removes the extra USB endpoint for hubs and KVMs, which implies Live Training is **on by default**. That it still exists under that name in today's Oryx is UNVERIFIED.
- **Locally compiled firmware:** ZSA's Live Training post (https://blog.zsa.io/1912-live-training/, opened) says Oryx's own trainer cannot show a locally compiled layout. This trainer carries its own keymap, so a local build that includes the module would also work. That is an inference.

## 6. Matrix and the mapping to physical keys

- **Matrix:** 12 rows × 7 columns (`MATRIX_ROWS 12`, `MATRIX_COLS 7` in both `reva/config.h` and `revb/config.h`). Rows 0–5 are the left half and rows 6–11 the right half. Rev A and rev B have identical `LAYOUT` and RGB layouts (compared programmatically). VERIFIED.
- **Columns:** on the left, column 0 is the outer edge. On the right, column 0 is the **inner** column (x = 10) and column 6 the outer edge (x = 16).

**QMK's `LAYOUT` order is row-interleaved:** 7 left keys, then 7 right keys, row by row. It is not "left half, then right half". Whether Oryx's export uses this order or a halves-first order (all left keys, then all right keys) is UNVERIFIED, so map by matrix, not by index.

| Physical row | Left half (row, col), outer → inner | Right half (row, col), inner → outer |
|---|---|---|
| Number row | (0,0)…(0,6) | (6,0)…(6,6) |
| Top (Q) | (1,0)…(1,6) | (7,0)…(7,6) |
| Home (A) | (2,0)…(2,6) | (8,0)…(8,6) |
| Bottom (Z), 6 keys | (3,0)…(3,5) | (9,1)…(9,6) (no col 0) |
| Lowest row, 5 keys | (4,0)…(4,4) | (10,2)…(10,6) |
| Red thumb key | (5,3) | (11,3) |
| Thumb cluster, 3 keys | (5,0) x=5, (5,1) x=6, (5,2) x=7 | (11,4) x=9, (11,5) x=10, (11,6) x=11 |

So the 72 = 2 × (7+7+7+6+5 + 1 red + 3 cluster). VERIFIED from `keyboard.json` (`matrix` is `[row, col]`, and the x/y coordinates are given).

- **The target layout (inferred mapping, UNVERIFIED against the live board):** F = (2,4), J = (8,3). The rule is that QWERTY letters sit at left columns 1–5 and right columns 1–5. Which thumb matrix position carries Space or Enter depends on the Oryx layout. Calibrate by having the trainer ask for each thumb key once.

**LED index for each `LAYOUT` index 0…71** (from `rgb_matrix.layout`; LEDs run column-major, left 0–35, right 36–71):

```
0,5,10,15,20,25,29, 65,61,56,51,46,41,36,
1,6,11,16,21,26,30, 66,62,57,52,47,42,37,
2,7,12,17,22,27,31, 67,63,58,53,48,43,38,
3,8,13,18,23,28,    64,59,54,49,44,39,
4,9,14,19,24, 35, 71, 60,55,50,45,40,
32,33,34, 70,69,68
```

(Rows: number, top, home, bottom, lowest + both red keys, thumb clusters. The last line is left (5,0),(5,1),(5,2) then right (11,4),(11,5),(11,6).)

## 7. Per-key lighting

- **Light one key:** send `06 idx r g b`; the first such report switches the board into the WebHID effect. Release with `05 00`. VERIFIED.
- **Brightness:** the effect scales by the board's current RGB value (`rgb_matrix_kb.inc`: `f = val/255`). At brightness 0 nothing shows. VERIFIED.
- **Cost:** one 32-byte report per changed LED, so lighting the next target and un-lighting the last is two reports. There is no batch command except all-LEDs. Latency per report is UNVERIFIED; full-speed interrupt endpoints are typically about 1 ms. Status LEDs: `07 n on`.

## 8. Operating systems

- **Linux:** ZSA's current rules file is https://github.com/zsa/zapp/tree/main/udev (`udev/50-zsa.rules` @e0fbf2e), linked from Kontroll's README. VERIFIED, quoted:
  ```
  SUBSYSTEM=="usb", ATTR{idVendor}=="3297", MODE:="0666"
  SUBSYSTEM=="hidraw", ATTRS{idVendor}=="3297", MODE:="0666"
  ```
  Then run `sudo udevadm control --reload-rules && sudo udevadm trigger` (Kontroll README). Chrome's docs give the same need: hidraw is read-only by default, and a `KERNEL=="hidraw*", ATTRS{idVendor}==…` rule fixes it. Whether a Flatpak-packaged Chrome on Fedora can reach hidraw is UNVERIFIED.
- **Windows:** ZSA says Live Training "requires no drivers and no administrative privileges" and works on Windows, macOS and Linux "with a bit of additional configuration". VERIFIED from the 1912 post.

## 9. WebHID rules (hid.spec.whatwg.org and developer.chrome.com/docs/capabilities/hid, both opened)

- **Secure context only:** `navigator.hid`, `HIDDevice` and the events are all `[SecureContext]`. VERIFIED.
  - `http://localhost` counts as secure under the Secure Contexts spec. UNVERIFIED here.
  - Whether `file://` pages get WebHID in Chrome and Edge is **UNVERIFIED**. Plan to serve the page from `localhost` (for example `python3 -m http.server`) or HTTPS.
- **Permission:** `requestDevice()` needs transient user activation (a click) and Window context. It takes filters on `vendorId`, `productId`, `usagePage` and `usage`. `getDevices()` returns devices granted earlier, so a reload can reconnect without the chooser. `forget()` exists from Chrome 100. VERIFIED.
  - Grants are per origin. That they persist across browser restarts is stated by the Chrome article's design, but how long they last was not read: UNVERIFIED.
- **Support:** the Chrome article's support table shows Chrome 89 and Edge 89, with Firefox and Safari unsupported. VERIFIED. **Firefox is therefore out for this feature.** The trainer must degrade to plain `keydown` listening.
- **Unfocused page or background tab:** the spec text read contains no focus or visibility condition on input reports (zero matches for "focus"). Chrome's behaviour for background tabs was not found. **UNVERIFIED.** Test it on the hardware; this decides whether the page can watch shortcuts used in other windows.

## 10. Minimal client — UNTESTED, written from the source above

Written by this digest's author from the protocol described above; not copied from any project and never run.

```js
// UNTESTED sketch. Serve over http://localhost or https. Chromium only.
const VID = 0x3297, PAGE = 0xFF60, USAGE = 0x61;
const send = (dev, ...bytes) => {
  const r = new Uint8Array(32); r.set(bytes); return dev.sendReport(0, r);
};
async function connect() {                 // call from a click handler
  let [dev] = (await navigator.hid.getDevices())
    .filter(d => d.vendorId === VID && d.collections.some(c => c.usagePage === PAGE));
  if (!dev) [dev] = await navigator.hid.requestDevice({
    filters: [{ vendorId: VID, usagePage: PAGE, usage: USAGE }] });
  if (!dev) return;
  if (!dev.opened) await dev.open();
  dev.addEventListener('inputreport', e => {
    const b = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
    const t = e.timeStamp;
    switch (b[0]) {
      case 0x00: console.log('fw', new TextDecoder().decode(b.slice(1, b.indexOf(0xFE)))); break;
      case 0x04: console.log('paired'); break;
      case 0x05: console.log('layer', b[1], t); break;
      case 0x06: case 0x07:
        console.log(b[0] === 0x06 ? 'down' : 'up', 'row', b[2], 'col', b[1], t); break;
      case 0xFE: console.log('protocol', b[1]); break;
      case 0xFF: console.warn('error', b[1]); break;
    }
  });
  navigator.hid.addEventListener('disconnect', e => {
    if (e.device === dev) console.warn('unplugged');
  });
  await send(dev, 0x00);                   // firmware version (optional)
  await send(dev, 0x01);                   // PAIRING_INIT -> 04, then 05 <layer>
  await send(dev, 0xFE);                   // protocol version, expect 6
}
async function lightKey(dev, led, r, g, b) { await send(dev, 0x06, led, r, g, b); }
async function releaseLeds(dev) { await send(dev, 0x05, 0x00); }
```

## Not verified or not reachable

- **Focus:** whether input reports reach a background tab, a minimised window, or a page that is not focused.
- **file://:** whether WebHID works on `file://` in Chrome and Edge.
- **Grants:** how long they last.
- **Oryx toggle:** whether "Disable Live Training" still exists in Oryx under that name, and its default.
- **Firmware age:** whether a given board's firmware is new enough for instant pairing. ZSA's 2022 post describes a three-key sequence for "Firmware 21 and up". Older builds may still send `01`/`02` pairing prompts. Recompiling in Oryx is the fix (inference).
- **Serial format:** the exact `SERIAL_NUMBER` string Oryx injects. It is not in public source; zapp expects `layout/revision`.
- **Multiple clients:** whether two USB clients (Keymapp and the page) both receive reports.
- **Unpairing on close:** the 100 ms timeout described in §4 is inferred from the code.
- **Oryx key order:** Oryx's own key-index order versus QMK `LAYOUT`.
- **Thumb positions:** which thumb matrix position holds which key on the target layout.
- **Flatpak Chrome:** hidraw access from a Flatpak browser on Fedora.
- **LED latency:** per-report latency for LED updates.
- **Blocked page:** github.com/zsa/wally/wiki returned 403. ZSA's current udev instructions were taken from the zapp repository instead.
