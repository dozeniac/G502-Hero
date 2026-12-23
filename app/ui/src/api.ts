// Thin wrapper over the Tauri commands in app/src/commands.rs. Every call returns a snapshot.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { Aim, Snapshot, Theme, TurnUpdate } from "./types";

/** Event the backend pushes a fresh snapshot on (actions::STATE_EVENT). */
const STATE_EVENT = "state";
/** Event for each press of the key that measures a full turn (finder::TURN_EVENT). */
const TURN_EVENT = "turn";
/** finder::STOPPED_EVENT */
const STOPPED_EVENT = "finder-stopped";

export const api = {
  getState: () => invoke<Snapshot>("get_state"),
  saveProfile: (oldName: string | null, name: string, stages: number[], hotkey: string | null, aim: Aim | null) =>
    invoke<Snapshot>("save_profile", { oldName, name, stages, hotkey, aim }),
  deleteProfile: (name: string) => invoke<Snapshot>("delete_profile", { name }),
  /** `stage` (1-based) is the stage to start on; without it the mouse stays on the one it is on. */
  applyProfile: (name: string, stage?: number) => invoke<Snapshot>("apply_profile", { name, stage: stage ?? null }),
  setNextHotkey: (hotkey: string | null) => invoke<Snapshot>("set_next_hotkey", { hotkey }),
  pauseHotkeys: (paused: boolean) => invoke<void>("pause_hotkeys", { paused }),
  setAutostart: (enabled: boolean) => invoke<Snapshot>("set_autostart", { enabled }),
  setTheme: (theme: Theme) => invoke<Snapshot>("set_theme", { theme }),
  setShowPopup: (show: boolean) => invoke<Snapshot>("set_show_popup", { show }),
  setProfileButton: (enabled: boolean) => invoke<Snapshot>("set_profile_button", { enabled }),
  refreshReceiver: () => invoke<Snapshot>("refresh_receiver"),
  openProfilesFile: () => invoke<void>("open_profiles_file"),
  previewPopup: (name: string) => invoke<void>("preview_popup", { name }),
  finderBegin: () => invoke<void>("finder_begin"),
  finderTryDpi: (dpi: number) => invoke<void>("finder_try_dpi", { dpi }),
  finderEnd: () => invoke<void>("finder_end"),
  finderListenForTurn: (on: boolean) => invoke<void>("finder_listen_for_turn", { on }),
  finderCounts: () => invoke<[number, number] | null>("finder_counts"),
  finderPointerAcceleration: () => invoke<boolean>("finder_pointer_acceleration"),
  onTurn: (handler: (update: TurnUpdate) => void): Promise<UnlistenFn> =>
    listen<TurnUpdate>(TURN_EVENT, (e) => handler(e.payload)),
  /** The app ended a test or a measurement itself, because the window was closed. */
  onFinderStopped: (handler: () => void): Promise<UnlistenFn> => listen(STOPPED_EVENT, () => handler()),
  onState: (handler: (snap: Snapshot) => void): Promise<UnlistenFn> =>
    listen<Snapshot>(STATE_EVENT, (e) => handler(e.payload)),
};
