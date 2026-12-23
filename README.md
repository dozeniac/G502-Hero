# dm220

DPI profiles for the wired **Logitech G502 HERO** (USB `046D:C08B`) and the **Deltaco Gaming DM220** wireless mouse
(receiver USB `248A:5B2F`), as a replacement for G HUB and Deltaco's own app:
a tray app with global hotkeys, and a command-line tool. Both share one profiles file. Windows only.

![Profile editor (dark)](docs/screenshots/editor-dark.png)

| Light theme | General settings |
| --- | --- |
| ![Profile editor (light)](docs/screenshots/editor-light.png) | ![General settings](docs/screenshots/general-dark.png) |

The popup when a profile is switched (bottom of the screen, also over games):

![Profile switch popup](docs/screenshots/popup-switch.png)

## Download

Get `DM220_*_x64-setup.exe` (tray app) or `dm220.exe` (command line) from the
[latest release](https://github.com/sysoutch/deltaco_mouse_software/releases/latest).
Close G HUB or Deltaco's own app first: they control the same mouse.

The details below were written for the DM220. DOCS.md explains how the G502 HERO differs.

## Tray app (`app/`, Tauri 2)

- Tray icon in the active profile's colour (red dot when the receiver is missing). Click: profile menu with
  hotkeys, battery, "Next profile", "Start with Windows". Double-click: the editor window.
- Global hotkeys per profile (`Ctrl+Alt+1`, `Ctrl+Alt+2`, ... by default) and one "next profile" hotkey
  (`Ctrl+Alt+0`). They work in games too. New DPI values take effect at once, no DPI-button press needed, and the mouse stays on the stage it is on.
- A small card at the bottom of the screen shows the new stages on a profile switch, and the new DPI with
  its stage when you press the mouse's DPI button. The editor marks the stage the mouse is on.
- **Hold to aim** (per profile): while you hold the right mouse button (or a side button) the mouse runs at
  a separate aim DPI, and goes back to the stage it was on when you let go. The click still reaches the game.
  CLI: `dm220 aim <profile> <dpi|off> [right|back|forward]`; the tray app does the switching.
- Editor: name, 1-5 stages with sliders or typed DPI (snaps to valid values), hotkey recorder with conflict
  checks, duplicate, delete, `Ctrl+S`. General: next hotkey, popup on/off + preview, start with Windows,
  System/Dark/Light theme, receiver status.
- Closing the window keeps it in the tray; Quit is in the tray menu. Starting it again shows the window.
- Edits made with the CLI show up in the app within a second.

The UI (`app/ui`) is TypeScript and SCSS, bundled by Vite; building needs Node 20 or newer. `cargo tauri`
runs the UI build itself (`npm run build`: typecheck, then Vite into `app/ui/dist`).

```powershell
cd app\ui; npm ci; cd ..  # once: UI packages
cargo tauri build          # installer: target\release\bundle\nsis\DM220_*_x64-setup.exe
cargo tauri dev            # run from source with UI hot reload (Vite on port 1420)
```

UI layout: `src/main.ts` (settings window) and `src/popup.ts` (switch popup), views in `src/views`, shared
types for the Rust snapshot in `src/types.ts`. Styles: `styles/app.scss` and `styles/popup.scss` pull in the
partials; colours, sizes and themes are SCSS maps in `styles/_tokens.scss`, emitted as CSS variables.

App settings live next to the profiles in `%APPDATA%\dm220\app.toml`. Set `DM220_CONFIG_DIR` to keep both
somewhere else (a portable setup, or a separate set of profiles; the screenshots use one).

### Releases

Push a tag `v<version>` (matching `version` in `app/tauri.conf.json`) and the `Release` workflow builds the
installer and `dm220.exe` on GitHub and publishes them as a release:

```powershell
git tag v0.2.2
git push origin v0.2.2
```

## Command line

```powershell
cargo install --path .
```

## Use

```powershell
dm220 status                          # firmware, battery, active profile
dm220 list                            # saved profiles (* = active)
dm220 save aim 400 800 1200 --apply   # save a profile (1-5 stages) and write it
dm220 apply factory                   # write a saved profile
dm220 next                            # cycle to the next profile (bind it to a hotkey)
dm220 set 800 1600 3200               # write stages without saving
dm220 delete aim
dm220 dpis                            # every DPI the sensor supports
```

Stages are in DPI-button order. With fewer than 5 values, the remaining stages are switched off.
Profiles live in `%APPDATA%\dm220\profiles.toml` and can be edited by hand (`hotkey = "Ctrl+Alt+3"` per
profile, `next_hotkey` at the top; an empty string means no hotkey). `color` is the app's colour slot.

Valid DPI: **200-2400 and 3000-4800**, steps of 100. The sensor has no 2500-2900.

## Protocol

Found by logging the official app's `HidD_SetFeature`/`HidD_GetFeature` calls with `tools/hidspy`.

All commands are 33-byte feature reports on the vendor collection (usage page `0xFF00`, report ID `0x0C`):

| Byte | Meaning |
|---|---|
| 0 | `0x0C` report ID |
| 1 | `0x01` |
| 2 | command |
| 3 | `0x00` (status in replies) |
| 4 | sequence number |
| 5.. | payload |

- **Status** `0x20`, no payload. Read the reply with GetFeature: bytes 8-12 = ASCII firmware id (`M8382`), byte 16 = stage/count, byte 18 = battery %.
  Byte 3 = `02` and byte 21 = `00` while the mouse is idle. Bytes past ~22 are sometimes stale buffer contents.
- **Mouse to host**: input report `05 06 01 01 <stage>` on Col03 when the DPI button changes the stage.
- **DPI stages** `0x05`, payload `01 12 <level> <mask> <s1 lo> <s1 hi> ... <s5 lo> <s5 hi>` (`0x12` = 18-byte block).
  `level` = current stage << 4 | stage count (`0x35` = stage 3 of 5); the status reply has the same byte at index 16.
  `mask` bit n enables stage n (`0x1F` = all 5). Each stage code: `dpi/100 - 1` up to 2400, `dpi/100 - 6` from 3000. The high byte is always 0 in the app.
  **The mouse loads a stage's DPI only when its current stage changes.** Writing a new table while staying on the
  same stage changes nothing until the DPI button is pressed. `dm220` writes twice: once on stage 2, then the real
  table on stage 1, so the new value is in effect at once.

The mouse does not report its stored stages, so `dm220` remembers the last applied profile itself.

## tools/hidspy

A 32-bit `hid.dll` proxy that logs feature reports to `hidspy.log`, plus `CreateFileW` paths of the receiver's
collections and `ReadFile`/`WriteFile` on them (patched into the exe's import table). To capture another feature:

```powershell
cd tools/hidspy
cargo build --release --target i686-pc-windows-msvc
```

Copy the Deltaco app folder somewhere writable, put the built `hid.dll` next to its exe, run the copy (close the installed one first: it allows only one instance), change a setting, read `hidspy.log`.
