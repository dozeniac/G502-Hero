//! Follows the mouse's DPI button: the receiver reports each stage change on its event channel.
//! Each change updates the current stage and shows the stage popup.

use crate::actions;
use crate::popup::{self, Popup};
use crate::state::{AppState, profile_color};
use dm220::device::StageEvents;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

/// How long one read waits before checking the channel is still there.
const READ_TIMEOUT: Duration = Duration::from_millis(1000);
/// How long to wait before reopening the channel after the receiver went away.
const REOPEN_DELAY: Duration = Duration::from_secs(3);
/// Stage reports right after the app itself switched stages belong to that switch; its own popup
/// already showed them.
pub const OWN_SWITCH_QUIET: Duration = Duration::from_millis(800);

pub fn start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        loop {
            // No receiver yet, or it was unplugged: try again after a pause.
            if let Ok(events) = StageEvents::open() {
                while let Ok(next) = events.next_stage(READ_TIMEOUT) {
                    if let Some(stage) = next {
                        on_stage(&app, stage);
                    }
                }
            }
            std::thread::sleep(REOPEN_DELAY);
        }
    });
}

fn on_stage(app: &AppHandle, stage: u8) {
    // While aiming the mouse sits on a borrowed stage; the stage to return to must not change.
    if crate::aim::AIMING.load(std::sync::atomic::Ordering::SeqCst) || crate::finder::testing() {
        return;
    }
    let state = app.state::<AppState>();
    *state.current_stage.lock().unwrap() = Some(stage);
    let own = state.last_own_switch.lock().unwrap().is_some_and(|t| t.elapsed() < OWN_SWITCH_QUIET);
    actions::notify_changed(app);
    if own {
        return;
    }
    let store = state.store.lock().unwrap().clone();
    let active = store.active.as_deref().and_then(|name| store.profiles.get(name).map(|p| (name, p)));
    let popup = match active {
        Some((name, profile)) => Popup::stage(name, profile, stage, profile_color(&store, name)),
        None => Popup::stage_unknown(stage),
    };
    popup::show(app, popup);
}

/// Called after the app wrote a table that left the mouse on `stage`.
pub fn note_own_switch(app: &AppHandle, stage: usize) {
    let state = app.state::<AppState>();
    *state.last_own_switch.lock().unwrap() = Some(Instant::now());
    *state.current_stage.lock().unwrap() = Some(stage as u8);
}
