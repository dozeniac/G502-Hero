//! Global hotkeys: one per profile plus "next profile", re-registered whenever profiles change.

use crate::{actions, finder};
use crate::state::{AppState, HotkeyAction, NEXT_HOTKEY_OWNER};
use std::str::FromStr;
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

/// Checks that a hotkey string is one the OS layer understands, e.g. "Ctrl+Alt+1".
pub fn parse(hotkey: &str) -> Result<Shortcut, String> {
    Shortcut::from_str(hotkey).map_err(|_| format!("'{hotkey}' is not a hotkey this app understands."))
}

pub fn register_all(app: &AppHandle) {
    let state = app.state::<AppState>();
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut map = state.hotkeys.lock().unwrap();
    let mut errors = state.hotkey_errors.lock().unwrap();
    map.clear();
    errors.clear();
    if finder::listening_for_turn()
        && let Ok(key) = parse(finder::TURN_KEY)
        && gs.register(key).is_ok()
    {
        map.insert(key.id(), HotkeyAction::MeasureTurn);
    }
    if state.hotkeys_paused.load(Ordering::SeqCst) {
        return;
    }
    let store = state.store.lock().unwrap().clone();
    let wanted = store
        .profiles
        .iter()
        .filter_map(|(name, p)| p.hotkey.clone().map(|k| (name.clone(), k, HotkeyAction::Apply(name.clone()))))
        .chain(store.next_hotkey.clone().map(|k| (NEXT_HOTKEY_OWNER.to_string(), k, HotkeyAction::Next)));
    for (owner, key, action) in wanted {
        if key.is_empty() {
            continue;
        }
        let result = parse(&key).and_then(|sc| {
            gs.register(sc).map_err(|_| format!("{key} is taken by another app."))?;
            Ok(sc)
        });
        match result {
            Ok(sc) => {
                map.insert(sc.id(), action);
            }
            Err(e) => {
                errors.insert(owner, e);
            }
        }
    }
}

/// While the settings window records a hotkey, pressing an existing one must not fire it.
pub fn set_paused(app: &AppHandle, paused: bool) {
    app.state::<AppState>().hotkeys_paused.store(paused, Ordering::SeqCst);
    register_all(app);
}

pub fn on_shortcut(app: &AppHandle, shortcut: &Shortcut, event: ShortcutEvent) {
    if event.state() != ShortcutState::Pressed {
        return;
    }
    let action = app.state::<AppState>().hotkeys.lock().unwrap().get(&shortcut.id()).cloned();
    match action {
        Some(HotkeyAction::Apply(name)) => actions::spawn(move |app| actions::apply_profile(app, &name)),
        Some(HotkeyAction::Next) => actions::spawn(actions::apply_next),
        Some(HotkeyAction::MeasureTurn) => finder::on_turn_key(app),
        None => {}
    }
}
