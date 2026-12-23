//! Things the tray, the hotkeys and the settings window all trigger: writing a profile to the
//! mouse, reading the receiver, saving profiles and telling every view that something changed.

use crate::popup::{self, Popup};
use crate::state::{AppState, ReceiverInfo, Snapshot, profile_color};
use crate::{hotkeys, tray};
use anyhow::{Result, anyhow};
use dm220::device::Receiver;
use dm220::profiles::Store;
use std::sync::OnceLock;
use std::sync::mpsc::{Sender, channel};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_autostart::ManagerExt;

/// Event the settings window listens to for a fresh snapshot.
pub const STATE_EVENT: &str = "state";

pub fn snapshot(app: &AppHandle) -> Snapshot {
    let autostart = app.autolaunch().is_enabled().unwrap_or(false);
    Snapshot::build(&app.state::<AppState>(), autostart)
}

/// Pushes the new state to the tray and the settings window.
pub fn notify_changed(app: &AppHandle) {
    crate::aim::sync(app);
    tray::refresh(app);
    let _ = app.emit_to("main", STATE_EVENT, snapshot(app));
}

/// Saves profiles and remembers the file time, so the watcher does not reload our own write.
pub fn save_store(app: &AppHandle, store: &Store) -> Result<()> {
    store.save()?;
    let state = app.state::<AppState>();
    *state.store_mtime.lock().unwrap() = profiles_mtime();
    Ok(())
}

pub fn profiles_mtime() -> Option<std::time::SystemTime> {
    Store::path().ok().and_then(|p| std::fs::metadata(p).ok()).and_then(|m| m.modified().ok())
}

/// Writes a saved profile to the mouse, marks it active and shows the popup.
pub fn apply_profile(app: &AppHandle, name: &str) -> Result<()> {
    let state = app.state::<AppState>();
    let profile = state.store.lock().unwrap().get(name)?.clone();
    let result = {
        let _device = state.device_lock.lock().unwrap();
        let known = *state.current_stage.lock().unwrap();
        Receiver::open().and_then(|mut r| {
            // Stay on the stage the mouse is on: the one we tracked, else what the receiver saw.
            let stage = known.map(usize::from).or_else(|| r.status().ok().and_then(|s| s.stage).map(usize::from));
            r.set_dpi_stages(&profile.stages, stage.unwrap_or(1))
        })
    };
    match result {
        Ok(stage) => {
            crate::stage_events::note_own_switch(app, stage);
            let color = {
                let mut store = state.store.lock().unwrap();
                store.active = Some(name.to_string());
                save_store(app, &store)?;
                profile_color(&store, name)
            };
            set_receiver(app, |r| r.connected = true);
            notify_changed(app);
            popup::show(app, Popup::applied(name, &profile, color, Some(stage)));
            Ok(())
        }
        Err(e) => {
            let reason = format!("{e:#}");
            set_receiver(app, |r| *r = ReceiverInfo { error: Some(reason), ..ReceiverInfo::default() });
            notify_changed(app);
            popup::show(app, Popup::error("Could not switch profile", "Is the DM220 receiver plugged in?"));
            Err(e)
        }
    }
}

pub fn apply_next(app: &AppHandle) -> Result<()> {
    let next = app.state::<AppState>().store.lock().unwrap().next_name();
    let name = next.ok_or_else(|| anyhow!("No profiles yet."))?;
    apply_profile(app, &name)
}

fn set_receiver(app: &AppHandle, change: impl FnOnce(&mut ReceiverInfo)) {
    change(&mut app.state::<AppState>().receiver.lock().unwrap());
}

/// Reads battery and firmware. Returns true if anything the user sees changed.
pub fn refresh_receiver(app: &AppHandle) -> bool {
    let state = app.state::<AppState>();
    let info = {
        let _device = state.device_lock.lock().unwrap();
        match Receiver::open().and_then(|mut r| r.status()) {
            Ok(s) => ReceiverInfo { connected: true, battery: Some(s.battery_percent), firmware: Some(s.firmware), error: None },
            Err(e) => ReceiverInfo { error: Some(format!("{e:#}")), ..ReceiverInfo::default() },
        }
    };
    let mut current = state.receiver.lock().unwrap();
    let changed = *current != info;
    *current = info;
    changed
}

/// Puts the active profile back on the mouse, on the stage it was on, and returns that stage.
/// Without an active profile there is nothing to go back to, because the mouse does not report
/// the stages it had.
pub fn restore_active_profile(app: &AppHandle) -> Result<Option<usize>> {
    let state = app.state::<AppState>();
    let store = state.store.lock().unwrap().clone();
    let Some(profile) = store.active.as_deref().and_then(|name| store.profiles.get(name)) else {
        return Ok(None);
    };
    let _device = state.device_lock.lock().unwrap();
    let known = *state.current_stage.lock().unwrap();
    Receiver::open()?.set_dpi_stages(&profile.stages, known.map_or(1, usize::from)).map(Some)
}

/// After the DPI finder tried values on the mouse.
pub fn undo_temporary_dpi(app: &AppHandle) -> Result<()> {
    if let Some(stage) = restore_active_profile(app)? {
        crate::stage_events::note_own_switch(app, stage);
        notify_changed(app);
    }
    Ok(())
}

/// Re-reads profiles.toml after an outside edit (CLI, text editor).
pub fn reload_store(app: &AppHandle) -> Result<()> {
    let mut store = Store::load()?;
    // Profiles added by the CLI get their colour here.
    if store.fill_missing_colors(crate::palette::SLOTS) {
        save_store(app, &store)?;
    }
    let state = app.state::<AppState>();
    *state.store.lock().unwrap() = store;
    *state.store_mtime.lock().unwrap() = profiles_mtime();
    hotkeys::register_all(app);
    notify_changed(app);
    Ok(())
}

type Job = Box<dyn FnOnce(&AppHandle) -> Result<()> + Send>;
static JOBS: OnceLock<Sender<Job>> = OnceLock::new();

/// Starts the one worker that runs device jobs. One worker keeps hotkey presses in order:
/// pressing 1 then 2 quickly always ends on 2.
pub fn start_worker(app: &AppHandle) {
    let (tx, rx) = channel::<Job>();
    let app = app.clone();
    std::thread::spawn(move || {
        for job in rx {
            if let Err(e) = job(&app) {
                eprintln!("dm220: {e:#}");
            }
        }
    });
    let _ = JOBS.set(tx);
}

/// Queues an action off the UI thread; HID writes take a few milliseconds and must not stall it.
pub fn spawn(job: impl FnOnce(&AppHandle) -> Result<()> + Send + 'static) {
    if let Some(tx) = JOBS.get() {
        let _ = tx.send(Box::new(job));
    }
}
