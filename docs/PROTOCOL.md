# WK68 / CDevG5KB protocol notes

These notes describe what this app sends and why. They are a summary of community reverse-engineering, not vendor documentation. Everything here was derived from:

- [`pavanjvm/wk68-control`](https://github.com/pavanjvm/wk68-control) — a tested macOS WK68 lighting controller.
- [`paulcoding810/open-aula`](https://github.com/paulcoding810/open-aula) — protocol notes for the Aula F75, which uses the same SinoWealth `CDevG5KB` command set.

## USB interface

| Property | Value |
| --- | --- |
| USB IDs | Not used for discovery |
| Usage page | `FF00` (vendor-defined) |
| Transport | HID feature reports |
| Report ID | `6` |
| Report size | 520 bytes (ID + 519 data) |

The keyboard exposes several HID interfaces. Only the vendor collection above accepts the 520-byte feature report; the app probes each requested interface for a feature report of at least 519 bytes and ignores the rest.

The supported browser interface is WebHID, available in desktop Chromium browsers on Windows, macOS and Linux. Discovery filters on the vendor-defined `FF00` usage page rather than a fixed USB ID. A selected device is accepted only if it exposes a 520-byte feature-report interface and responds to the WK68 model query with `01 CA`; receiver-side configuration has not been verified on hardware. The documented protocol has no battery-level query or report; the app must not infer the keyboard battery percentage from the host computer.

### Framing

```
offset  value
0       06              report ID
1       command         (reads use cmd | 0x80)
2       sub-index       (layer, macro bank, …)
3       00
4       total chunks
5       chunk index     (0-based)
6       size low byte
7       size high byte
8..519  512-byte chunk
```

Chrome-specific details:

- `receiveFeatureReport(6)` returns a buffer that **includes** the report ID; strip it before parsing the payload.
- `sendFeatureReport(6, data)` expects **519 bytes** without the report ID. This app slices byte 0 off the 520-byte packet.

## Commands

| Base | Read | Meaning | Block size |
| --- | --- | --- | --- |
| `0x82` | — | Model query | fixed 520-byte response |
| `0x03` | `0x83` | Keymap | 512 (base) / 384 (smaller layouts) |
| `0x04` | `0x84` | Config | 136 |
| `0x05` | `0x85` | Macros | 1024 (family default) |
| `0x06` | `0x86` | Per-key colours (write) / colour block (read attempt) | 378 |
| `0x0A` | `0x8A` | Effect colour table | 512 |

## Model query

Write:

```
06 82 01 00 01 00 06 …
```

Expected response header: `06 82 01 00 01 00 06`. The model bytes live at **12–13** of the response:

| Bytes | Model |
| --- | --- |
| `01 CA` | Weikav WK68 |
| other | unknown — the app refuses to write |

The query is retried a few times because the first feature report after opening the interface is sometimes dropped.

## Config block (136 bytes)

Read with `06 84 00 00 01 00 80`, response command `0x84`. A valid block ends with **`5A A5` at bytes 134–135**. Write back with command `0x04`, same header shape, 136 bytes at packet offsets 0–135.

WK68 offsets (from `main.m`):

| Offset | Meaning |
| --- | --- |
| 17 | Custom per-key flag (`1` = per-key mode) |
| 18 | Active effect ID |
| 26 | Bottom-light mode (`0` off … `4` breathing) |
| 27 | Bottom-light colour index |
| 28 | Bottom-light brightness (`0–4`) |
| 29 | Bottom-light speed (`0–4`) |
| 30 | Bottom-light multicolour flag |
| 64 + 2·effect | Effect brightness |
| 65 + 2·effect | High nibble = speed, low nibble preserved |

Unknown bytes are preserved verbatim.

## Effects

| ID | Name |
| --- | --- |
| 0 | Off |
| 1 | Fixed On |
| 2 | Respire |
| 3 | Rainbow |
| 4 | Flash Away |
| 5 | Raindrops |
| 6 | Rainbow Wheel |
| 7 | Ripples Shining |
| 8 | Stars Twinkle |
| 10 | Retro Snake |
| 11 | Neon Stream |
| 12 | Reaction |
| 13 | Sine Wave |
| 15 | Rotating Windmill |
| 16 | Colorful Waterfall |
| 17 | Blossoming |
| 21 | Custom Per-Key |

Bottom light modes: `0` Off, `1` Rainbow, `2` Mixed breathing, `3` Static, `4` Breathing.
Bottom light colours: Red, Green, Blue, Yellow, Cyan, Magenta, White.

## Per-effect colours

The 512-byte effect colour table is read with command `0x8A` and written with `0x0A`.
Each effect has an RGB triplet at `21 × (slot + 1)` in the table; slot order follows
the firmware effect list, starting with Fixed On at slot 0. The app reads and verifies
the `5A A5` marker at bytes 506–507, changes only the selected effect's RGB triplet,
writes the full table, then reads it back to verify the change. Off and Custom Per-Key
do not use effect colour slots.

The UI loads the saved colors when connecting and keeps a separate selected color for
each supported effect.

## Per-key colours

Write command `0x06` with header `[1]=06 [4]=01 [6]=7A [7]=01`, then three planes:

```
R: [8   .. 103]   96 bytes
G: [134 .. 229]   96 bytes
B: [260 .. 355]   96 bytes
```

That is 96 LED slots. The mapping confirmed by `wk68-control` is:

```
led = column * 6 + slot      column 0..15, slot 1..5
```

Slot `0` of each column (`0, 6, 12, …`) is unused, leaving 96 slots for 66 keys and the underglow hardware.

Reading colours back is not documented; the app tries `readBlock(0x06, 0, …)` and returns `null` if the firmware does not answer. This is read-only and harmless.

## Colour table

Command `0x0A` / `0x8A`, 512 bytes, `5A A5` at `0x1FA`. Layout: 21 bytes per effect slot starting at `21 * (slot + 1)`. The app only reads this block for backups; it does not edit it.

## Keymap entries

Each matrix slot is 4 bytes:

| Bytes | Binding |
| --- | --- |
| `00 mods hid 00` | keyboard key (modifier bitmask in byte 1) |
| `02 00 hi lo` | consumer/media usage (16-bit big-endian) |
| `01 01 01 00` | mouse left |
| `01 02 01 00` | mouse right |
| `01 03 01 00` | mouse middle |
| `01 04 01 00` / `01 05 01 00` | mouse back / forward |
| `01 01 02 00` | mouse double click |
| `01 08 00 00` / `01 09 00 00` | wheel up / down |
| `03 mode count id` | macro trigger |
| `05 03 00 00` | disabled |
| `0D 00 00 00` | Fn |
| `07 00 00 1D` | knob |
| `00 00 00 00` | none |

Macro modes: `1` play once (or repeat `count` times), `2` while held, `4` until any key is pressed.

The last four bytes of the write block are `00 00 5A A5`. The app reads 512 bytes and locates the last `5A A5` aligned to a 4-byte boundary — on the WK68 that is offset 384, i.e. 96 matrix slots. A 1024-byte read is tried next for 128-slot members of the same firmware family, and 384 last.

Matrix indices are assumed to equal LED indices on the WK68 until verified.

## Macro buffer

The buffer starts with a table of `u16 address, u16 size` entries. Addresses are absolute offsets from the start of the block, and the table itself occupies `4 × macro count` bytes.

Each macro body:

```
[u8 nameLength] [UTF-16LE name, nameLength bytes] [4-byte events…]
```

Each event:

```
b0 = (type << 4) | (release ? 0x80 : 0) | ((delay >> 16) & 0x0F)
b1 = (delay >> 8) & 0xFF
b2 = delay & 0xFF
b3 = keycode / button code
```

Types: `1` keyboard key, `2` mouse button (code 1 left, 2 right, 4 middle), `5` wheel.

Delay is 20 bits (max 1,048,575 ms) and is stored *on the event*; there are no standalone delay records.

When writing, the app sends the whole block (1024 bytes by default) with the unused tail zeroed, so old macro bodies cannot survive past the new table entries. It refuses to write if the new table plus bodies exceed the block size.

## Read/write routine

```
send 06 84 00 00 01 00 80 …   # read config
recv 06 84 … 5A A5 at 134     # validate
patch known offsets only
send 06 04 … 136-byte config  # write back
send 06 84 …                  # read back to verify
```

The app delays 20–210 ms around writes; the firmware needs a moment before the next command, especially after config or macro writes. Lighting writes are read back and, if the effect byte still shows the old value, the same read-modify-write is sent once more. Some boards acknowledge but silently drop the first config write, so the retry makes "click an effect" reliable without inventing new commands.

**Backup & tools → Lighting write self-test** runs exactly this sequence with a chosen effect and then restores the original effect. Its step list distinguishes a USB transport error, a firmware that ignores config writes, and an accepted write whose LEDs are simply off.

## What not to do

- Do not send `0x0C`, `0x0D`, reset/DFU/bootloader commands, or firmware chunks.
- Do not write a block without a valid `5A A5` marker.
- Do not write if the model query did not return `01 CA`.
- A full backup before the first keymap or macro write is recommended so the original blocks can be restored if needed.
