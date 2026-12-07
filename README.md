# WK68 web configurator

A browser-based configurator for the **Weikav WK68** (65% layout, 66 keys, rotary knob, per-key RGB + bottom light). It talks to the keyboard directly over **WebHID** — no installer, no background service, no vendor software.

**Live site: [Open the WK68 web configurator](https://1ashes.github.io/Weikav-Wk68-webdriver/)**

Built with Vite, React and TypeScript. Static build, MIT licensed, installable on GitHub Pages.

> Unofficial community project. Not affiliated with Weikav. Use at your own risk.

## Features

| Area | What you can do | Status |
| --- | --- | --- |
| **Lighting** | 16 built-in modes, per-mode colours, brightness, speed, bottom-light controls, and a 66-key per-key RGB painter | Protocol confirmed on WK68 |
| **Keymap** | Read and rewrite the base and Fn layers (keys, modifiers, media, mouse, macro triggers) | Experimental — see [Keymap status](#keymap-status) |
| **Macros** | Build key/mouse sequences with per-event delays and write the macro buffer | Protocol support — see [Macro status](#macro-status) |
| **WPM Tester** | Run randomized 1-, 3- or 5-minute sentence-by-sentence typing tests | Works without a connected keyboard |
| **Backup & tools** | Lighting write self-test, raw block explorer, config inspector, full backup/restore, HID log | Read-first tooling |

The interface uses a compact system-font layout. The keyboard preview reflects the 65% key arrangement, navigation-key spacing, arrow cluster and rotary knob. Effects animate in the preview and are written as soon as they are picked; slider and bottom-light changes use **Apply lighting**.

The app verifies the hardware first: it asks the keyboard for its model signature and only enables writes when the device answers **`01 CA`** (WK68). Unknown models stay read-only behind a closed connection.

## Requirements

- Windows, macOS or Linux desktop with **Chrome, Edge, Brave or Opera** (WebHID is Chromium-only; Firefox and Safari are not supported).
- The keyboard connected by USB-C cable, or a 2.4 GHz receiver that exposes the WK68 vendor feature interface and passes the model-signature check. Bluetooth is not supported.
- Close the vendor software (`OemDrv.exe`) so it does not hold the HID interface.
- The page must be served over **HTTPS or localhost**.

On Linux, the browser must have permission to access the keyboard's HID device; follow your distribution's device-permission guidance if the keyboard is not listed. On macOS, use a Chromium browser rather than Safari.

The status strip shows the connection state and WK68 layout. The supported WK68 protocol does not report a battery percentage, so battery level is shown as unavailable.
After a physical connection, the configurator recommends creating a backup of the config, keymaps, per-key colours and macros. Backups are optional; settings remain available if you choose to do it later from **Backup & tools**. Demo mode does not write to hardware.

## WPM tester

The WPM Tester is available from the sidebar with or without a connected keyboard. It uses fifteen original passages, shuffled for each test, with 1-, 3- and 5-minute durations. The current sentence and dimmed previews of the remaining sentences are shown; completing the current sentence reveals the next with a short fade-up transition. Press **Esc** to end early and view the results. Results include words per minute, accuracy and mistake count. There is no leaderboard or server-side score storage.

The appearance selector offers six muted walnut, blue and red-inspired themes, with both dark and light options. A separate font toggle switches between the default system font and the included Monocraft Minecraft-style font; both preferences are saved in the browser.

The sidebar's **Take me back to the old times** menu plays a local audio file with Play, Pause and Stop controls. The selected file stays in the browser and is not uploaded or bundled with the configurator.

## Quick start

```bash
npm install
npm run dev
```

Open the printed `http://localhost:5173` address. On first use, click **Connect keyboard** and pick the keyboard or receiver HID device. After browser permission is granted, a single previously authorized compatible device reconnects automatically when available; use **Connect keyboard** to choose manually if several devices are authorized. Chromium usually lists several interfaces; the app opens each one and keeps the interface that exposes the 520-byte vendor feature report (usage page `FF00`, usage `1`). For receiver connections, the app additionally verifies the WK68 model signature before enabling controls.

The app caches the last-known configuration and related keyboard data in this browser after reads and changes. The cache is local to this browser and is not a substitute for a downloadable backup. A physical keyboard or compatible receiver must still be connected to read current state or write changes.

No keyboard at hand? **Try demo mode** runs the whole UI against an in-memory mock that speaks the same protocol.

Device discovery uses the vendor-defined HID usage page rather than a fixed VID/PID. Receiver-side configuration has not been verified on hardware; the receiver must expose the 520-byte vendor feature interface and answer the WK68 model query before configuration is enabled.

## Production build

```bash
npm run build
npm run preview   # optional local check
```

`dist/` is a fully static site. `vite.config.ts` uses `base: './'`, so it works from a domain root *or* a GitHub Pages project path without changes.

### Deploying to GitHub Pages

1. Push the repository to GitHub with `main` as the default branch.
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. The included workflow (`.github/workflows/deploy.yml`) builds and deploys on every push to `main`.

## Safety model

The firmware is not documented by the vendor, so the app is deliberately conservative:

- **Model gate** — the `01 CA` model query must succeed before any write. A failed check closes the connection.
- **Signature checks** — the config block must end in `5A A5` at bytes 134–135, and the app refuses to write a config without it. Keymap reads locate the trailing `00 00 5A A5` marker; keymap writes append it again. Effect-colour writes preserve the table and require its `5A A5` marker before and after writing.
- **Read before write** — lighting changes read the config block and patch only known offsets, carrying unknown bytes through untouched. Keymap edits start from a freshly read layer, so entries you did not touch are written back unchanged.
- **Bounded writes** — a macro or keymap write is refused when the encoded data would exceed the block the app read; macro writes pad the unused tail with zeroes instead of leaving stale entries behind.
- **Backup first** — the Backup & tools screen can dump config, both keymaps, per-key colours, macros and the effect colour table to JSON before you change anything.
- **No dangerous commands** — no reset, DFU, bootloader, firmware or unknown opcodes are ever sent. The advanced raw-write panel requires typing `WRITE` and is documented as expert use.
- **Restore path** — any captured block can be written back from Backup & tools, and the vendor software remains a fallback.

## Troubleshooting lighting

If clicking an effect changes the preview but the keyboard stays dark:

1. Open **Backup & tools → Lighting write self-test** and run it. It writes one effect, reads the config back, and restores your original effect.
2. Read the step list:
   - **Write test effect failed** — the USB feature report was rejected. Close the vendor software, replug the keyboard directly (no hub), and make sure it is in wired mode.
   - **Read back shows the old effect** — the firmware ignored the config write. Keep the vendor software closed and retry; share the copied report in an issue if it persists.
   - **Write accepted but LEDs stay dark** — the protocol worked and the lighting is switched off on the keyboard. Press <kbd>Fn</kbd>+<kbd>Backspace</kbd> to toggle lighting, or <kbd>Fn</kbd>+<kbd>↑</kbd> to raise brightness.
3. After updating the app, hard-reload the page (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>R</kbd>) so an old dev-server module is not reused.

Effect writes are read back and retried once if the first write does not stick. The HID log at the bottom of Backup & tools records every packet and can be copied into an issue.

## Keymap status

The keymap entry format is taken from the F75-family `CDevG5KB` protocol and is very likely shared by the WK68, but the **matrix-to-key mapping is assumed to equal the LED mapping** (`led = column * 6 + slot`, slot 1–5) until verified on hardware.

Reading is safe and already useful. Before trusting a write:

1. Open **Backup & tools** and read `0x03` sub `0` (base) and sub `1` (Fn) at 512 bytes.
2. Export the dump / create a backup.
3. Compare a few entries with what the vendor app shows or with a known key press.

If the matrix layout differs, only `src/protocol/layout.ts` needs the corrected matrix indices.

## Macro status

Macros use the confirmed SinoWealth/CDevG5KB buffer layout:

- table of `u16 address, u16 size` entries at the start of the block;
- each body is a name-length byte, a UTF-16LE name, then 4-byte events;
- events are `(type << 4) | (release ? 0x80 : 0) | delayBits19-16`, `delay >> 8`, `delay`, `keycode`;
- types: `1` keyboard, `2` mouse button, `5` wheel.

When writing, the app sends the whole block (1024 bytes by default) with the unused tail zeroed and refuses a write that would overflow it. Deleting a macro clears bindings to that macro and shifts later macro indices in both keymap layers. Read the buffer in Backup & tools and keep a backup before writing. See [`docs/PROTOCOL.md`](docs/PROTOCOL.md) for the full byte-level notes.

## Project layout

```
src/
  protocol/
    hid.ts        WebHID transport, 520-byte feature-report framing, logging
    webhid.d.ts   ambient WebHID typings (TS lib.dom does not ship them yet)
    wk68.ts       model query, config parse/patch, lighting writes, effects
    keymap.ts     keymap entry encode/decode, layer read/write
    macros.ts     macro buffer parse/encode
    keycodes.ts   HID / consumer key tables, DOM code mapping
    layout.ts     WK68 physical layout, LED map, default bindings
    mock.ts       in-memory keyboard for demo mode
  lib/
    useWk68.ts    session hook (connection, state, writes, toasts, log)
    color.ts      small RGB helpers
  components/     Connect, Lighting, Keymap, Macros, WpmTester, Lab, Keyboard, KeyPicker
```

## Credits

Protocol understanding was derived from these community projects, without copying their code:

- [`pavanjvm/wk68-control`](https://github.com/pavanjvm/wk68-control) — tested WK68 lighting commands and LED mapping.
- [`paulcoding810/open-aula`](https://github.com/paulcoding810/open-aula) — `CDevG5KB` framing, keymap/macro/config notes for the Aula F75 family.

If you have a WK68 and can share a dump from **Backup & tools** (config + both keymaps + macros), please open an issue — that is how the experimental screens become confirmed.

## License

[MIT](LICENSE). The protocol research above belongs to its respective authors.
