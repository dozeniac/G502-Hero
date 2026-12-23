# G502 HERO

A small Windows tray app for the wired **Logitech G502 HERO** (USB `046D:C08B`): DPI profiles, global hotkeys and
hold to aim, without Logitech G HUB. A command-line tool is included.

![Profile editor](docs/screenshots/editor-dark.png)

| Light theme | General settings |
| --- | --- |
| ![Profile editor in the light theme](docs/screenshots/editor-light.png) | ![General settings](docs/screenshots/general-dark.png) |

A small popup at the bottom of the screen shows when you switch profile or press a DPI button:

| Profile switch | DPI button |
| --- | --- |
| ![Popup after a profile switch](docs/screenshots/popup-switch.png) | ![Popup after a DPI button press](docs/screenshots/popup-stage.png) |

## Features

- **DPI profiles** with 1 to 5 stages each, from 100 to 25600 DPI in steps of 50. The two DPI buttons beside the
  left click step up and down through the stages.
- **Find my DPI**: a test that finds your speed. You click and shoot targets at different speeds without knowing which is
  which, and get a profile for work, for first-person games in general or for a certain game.
- **Global hotkeys**: one per profile (`Ctrl+Alt+1`, `Ctrl+Alt+2`, ... by default) and one for the next profile
  (`Ctrl+Alt+0`). The new DPI takes effect at once.
- **Next profile on the mouse**: G9, the rear button behind the scroll wheel, also switches to the next profile. You can
  turn this off under General.
- **Hold to aim**: a separate DPI while you hold the right mouse button or a side button. Let go and the mouse
  returns to the stage it was on. The click still reaches the game.
- **Tray menu** for switching profiles, with an icon in the active profile's colour.
- Dark and light themes, and an option to start with Windows.

Button remapping, macros and RGB lighting are not supported.

## Install

Download `G502 HERO_*_x64-setup.exe` from the [releases page](https://github.com/dozeniac/G502-Hero/releases). If no
release is listed yet, [build it from source](#build-from-source).

The installer is not signed, so Windows may warn about an unknown publisher. It installs for your Windows account
only and needs no admin rights.

Close G HUB before you start the app, because both control the same mouse.

## Use

1. Click the tray icon and choose **Edit profiles…**, or double-click the icon.
2. Pick a profile or make a new one with **+**, then set its stages and hotkey.
3. Click **Apply to mouse**.

Closing the window keeps the app running in the tray. To stop it, choose **Quit** in the tray menu.

### Find my DPI

![Find my DPI](docs/screenshots/finder-dark.png)

Click **Find my DPI** at the bottom left and choose what you use the mouse for. The work test and the shooting test take
about four minutes each. The app picks your two best speeds; try both and choose one, or take the average. Each profile
gets that speed, a slower one and a faster one.

For a certain game the app needs to know how fast you turn in it. Type your in-game sensitivity (Counter-Strike 2,
Valorant, Apex Legends and Overwatch 2), or let the app measure one full turn, which works for any game where you can
turn all the way around. After that, only the DPI changes and the game's settings stay as they are.

### What happens to the mouse's own settings

The app never writes to the mouse's memory. While a profile is active, the app controls the DPI, the DPI buttons
and G9, and button assignments stored on the mouse, such as G HUB macros, are ignored. Quitting the app gives the mouse its
own settings back. If the app crashes, unplug the mouse and plug it in again, or restart the app.

## Command line

The tool is called `dm220`, after the project this one is based on. It shares its profiles with the tray app, and
edits made with it show up there within a second.

```powershell
dm220 status                          # connected mouse and active profile
dm220 list                            # saved profiles (* = active)
dm220 save fps 400 800 1600 --apply   # save a profile (1-5 stages) and apply it
dm220 apply fps                       # apply a saved profile
dm220 next                            # apply the next profile
dm220 aim fps 400 right               # hold to aim: right, back or forward ("off" removes it)
dm220 set 800                         # set the DPI without saving a profile
dm220 delete fps
dm220 dpis                            # DPI values each mouse supports
```

On the G502 HERO the tool only sets the DPI. The DPI buttons, G9 and hold to aim need the tray app running.

Profiles are in `%APPDATA%\dm220\profiles.toml` and can be edited by hand. The app's settings are next to them in
`app.toml`. Set `DM220_CONFIG_DIR` to keep both somewhere else.

## Build from source

You need Windows, [Rust](https://rustup.rs), Node.js 20 or newer and the Tauri CLI
(`cargo install tauri-cli --version "^2" --locked`).

```powershell
cd app\ui; npm ci; cd ..    # once: UI packages
cargo tauri build           # installer, in target\release\bundle\nsis
cargo tauri dev             # or run it from source
```

For the command-line tool, run `cargo install --path .` in the project root.

[DOCS.md](DOCS.md) explains how the code works and how releases are made.

## Credits

This is a fork of [deltaco_mouse_software](https://github.com/sysoutch/deltaco_mouse_software), written for the
Deltaco Gaming DM220. That mouse still works, see [docs/dm220.md](docs/dm220.md). The G502 HERO's messages are based
on [libratbag](https://github.com/libratbag/libratbag) and [cvuchener/hidpp](https://github.com/cvuchener/hidpp).

Not affiliated with Logitech or Deltaco.
