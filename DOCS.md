# G502 HERO mouse software

## Overview

A Windows tray app and a command-line tool for DPI profiles and hotkeys. It is a fork of `sysoutch/deltaco_mouse_software`, written for the Deltaco DM220. The goal of the fork is to replace Logitech G HUB for the wired Logitech G502 HERO. The tray app and the CLI still talk only to the DM220; the G502 code is a library module with a test tool.

Stack: Rust (edition 2024), hidapi, Tauri 2 for the tray app, TypeScript and SCSS built with Vite for its UI. `DM220_CONFIG_DIR` moves the profiles and settings out of `%APPDATA%\dm220`.

## How to run

```powershell
cargo test -p dm220                  # core library tests
cargo run --example g502             # read the G502's settings, change nothing
cargo run --example g502 test        # change the DPI for a moment and put it back
cargo run --example g502 buttons     # guided: press buttons, see what the mouse reports
cd app\ui; npm ci; cd ..             # once, before building the tray app
cargo tauri dev                      # run the tray app
cargo tauri build                    # build the installer
```

From Linux, the core library and examples cross-compile with `rustup target add x86_64-pc-windows-gnu`, the `gcc-mingw-w64-x86-64` package and `cargo build --example g502 --target x86_64-pc-windows-gnu`.

## Systems

### G502 HERO (`src/g502.rs`, `src/hidpp.rs`)

The mouse is USB `046D:C08B` and speaks Logitech's HID++ 2.0. `hidpp.rs` builds and parses messages without touching hardware; `g502.rs` opens the mouse and makes the calls. Feature numbers are looked up on the mouse at start because their indexes differ between firmware versions.

- DPI is feature `0x2201`, profile memory and mode are feature `0x8100`.
- In onboard mode the mouse follows the profile in its own memory. In host mode the PC is in charge.
- In onboard mode the mouse reports stage changes made with its DPI buttons. The button spy, feature `0x8110`, reports every press as a bit mask.
- DPI changes work in both modes. The mouse accepts 100-25600 DPI in steps of 50 and has 11 buttons and 5 stored profiles.
- The module never writes the mouse's memory. DPI and mode changes are lost when the mouse is unplugged.

The message layouts come from the libratbag project (`src/hidpp20.c`) and cvuchener/hidpp.

### DM220 (`src/device.rs`, `src/protocol.rs`)

The protocol, the app's features and the release steps are described in README.md.

## Conventions

- Keep the DM220 working and in its own modules. Improvements to shared parts may be sent back to the original project, so keep those commits free of G502 code.

## Gotchas

- HID++ messages are big-endian, but the DPI values in the G502's profile memory are little-endian.
- Windows shows the G502's vendor interface as separate collections per report size. The code uses only the 20-byte one (usage `FF00:0002`).
