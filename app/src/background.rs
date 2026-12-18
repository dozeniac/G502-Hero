//! One background thread: notices edits to profiles.toml (CLI, text editor) and keeps the
//! battery reading fresh.

use crate::actions;
use crate::state::AppState;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const TICK: Duration = Duration::from_millis(1000);
/// The battery drains slowly; polling the radio often would only cost the mouse battery.
const RECEIVER_POLL: Duration = Duration::from_secs(30);
/// Poll faster while the receiver is missing so plugging it in shows up quickly.
const RECEIVER_POLL_MISSING: Duration = Duration::from_secs(3);

pub fn start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut last_poll: Option<Instant> = None;
        loop {
            let state = app.state::<AppState>();
            let seen = *state.store_mtime.lock().unwrap();
            let now = actions::profiles_mtime();
            if now.is_some() && now != seen && actions::reload_store(&app).is_err() {
                // Keep the old profiles while the file is mid-edit or broken; retry next tick.
                *state.store_mtime.lock().unwrap() = now;
            }

            let connected = state.receiver.lock().unwrap().connected;
            let interval = if connected { RECEIVER_POLL } else { RECEIVER_POLL_MISSING };
            if last_poll.is_none_or(|t| t.elapsed() >= interval) {
                let first = last_poll.is_none();
                last_poll = Some(Instant::now());
                if actions::refresh_receiver(&app) || first {
                    actions::notify_changed(&app);
                }
            }
            std::thread::sleep(TICK);
        }
    });
}
