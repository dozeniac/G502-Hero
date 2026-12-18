// Thin wrapper over the Tauri commands in app/src/commands.rs. Every call returns a snapshot.
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

export const api = {
  getState: () => invoke("get_state"),
  saveProfile: (oldName, name, stages, hotkey, aim) => invoke("save_profile", { oldName, name, stages, hotkey, aim }),
  deleteProfile: (name) => invoke("delete_profile", { name }),
  applyProfile: (name) => invoke("apply_profile", { name }),
  setNextHotkey: (hotkey) => invoke("set_next_hotkey", { hotkey }),
  pauseHotkeys: (paused) => invoke("pause_hotkeys", { paused }),
  setAutostart: (enabled) => invoke("set_autostart", { enabled }),
  setTheme: (theme) => invoke("set_theme", { theme }),
  setShowPopup: (show) => invoke("set_show_popup", { show }),
  refreshReceiver: () => invoke("refresh_receiver"),
  openProfilesFile: () => invoke("open_profiles_file"),
  previewPopup: (name) => invoke("preview_popup", { name }),
  onState: (handler) => listen("state", (e) => handler(e.payload)),
};
