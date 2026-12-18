//! The settings window lives for the whole session: closing it only hides it to the tray.

use crate::settings::Theme;
use tauri::{AppHandle, Manager};

pub const MAIN: &str = "main";

pub fn show_main(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(MAIN) {
        // Fresh battery and profiles every time the window opens from the tray.
        crate::actions::notify_changed(app);
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

/// Native title bar and WebView colour scheme follow the chosen theme.
pub fn apply_theme(app: &AppHandle, theme: Theme) {
    let native = match theme {
        Theme::System => None,
        Theme::Dark => Some(tauri::Theme::Dark),
        Theme::Light => Some(tauri::Theme::Light),
    };
    if let Some(win) = app.get_webview_window(MAIN) {
        let _ = win.set_theme(native);
    }
}
