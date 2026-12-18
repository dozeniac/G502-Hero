// Thin wrapper over the Tauri commands in app/src/commands.rs. Every call returns a snapshot.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { Aim, Snapshot, Theme } from "./types";

/** Event the backend pushes a fresh snapshot on (actions::STATE_EVENT). */
const STATE_EVENT = "state";

export const api = {
  getState: () => invoke<Snapshot>("get_state"),
  saveProfile: (oldName: string | null, name: string, stages: number[], hotkey: string | null, aim: Aim | null) =>
    invoke<Snapshot>("save_profile", { oldName, name, stages, hotkey, aim }),
  deleteProfile: (name: string) => invoke<Snapshot>("delete_profile", { name }),
  applyProfile: (name: string) => invoke<Snapshot>("apply_profile", { name }),
  setNextHotkey: (hotkey: string | null) => invoke<Snapshot>("set_next_hotkey", { hotkey }),
  pauseHotkeys: (paused: boolean) => invoke<void>("pause_hotkeys", { paused }),
  setAutostart: (enabled: boolean) => invoke<Snapshot>("set_autostart", { enabled }),
  setTheme: (theme: Theme) => invoke<Snapshot>("set_theme", { theme }),
  setShowPopup: (show: boolean) => invoke<Snapshot>("set_show_popup", { show }),
  refreshReceiver: () => invoke<Snapshot>("refresh_receiver"),
  openProfilesFile: () => invoke<void>("open_profiles_file"),
  previewPopup: (name: string) => invoke<void>("preview_popup", { name }),
  onState: (handler: (snap: Snapshot) => void): Promise<UnlistenFn> =>
    listen<Snapshot>(STATE_EVENT, (e) => handler(e.payload)),
};
