// UI state shared by the views. `snap` is the latest snapshot from Rust; `draft` is the profile
// being edited (saved profiles are never mutated in place).
import type { Aim, AimButton, ProfileView, Snapshot } from "./types";

export const GENERAL = "general";
export const FINDER = "finder";
export const DEFAULT_STAGES = [400, 800, 1600, 2400, 4800];
/** Aim DPI suggested when the option is first turned on: a common steady-aim value. */
export const DEFAULT_AIM_DPI = 400;
export const AIM_BUTTONS: ReadonlyArray<readonly [AimButton, string]> = [
  ["right", "Right click"],
  ["back", "Back side button"],
  ["forward", "Front side button"],
];
/** Ctrl+Alt+1 ... Ctrl+Alt+9 are handed to new profiles. */
const AUTO_HOTKEY_SLOTS = 9;

export type View = "profile" | typeof GENERAL | typeof FINDER | "empty";

/** The profile as it was when the draft started, to tell user edits from outside changes. */
interface DraftBase {
  name: string;
  stages: number[];
  hotkey: string;
  /** aimKey() of the saved aim setting. */
  aim: string;
}

export interface Draft {
  /** Saved name, or null for a profile that is not saved yet. */
  originalName: string | null;
  name: string;
  /** Always max_stages long; only the first `count` are in use. */
  stages: number[];
  count: number;
  hotkey: string;
  aimOn: boolean;
  aimDpi: number;
  aimButton: AimButton;
  base?: DraftBase;
}

export interface Recording {
  el: HTMLElement;
  /** Gets the new hotkey ("" = cleared, undefined = cancelled); may return an error to keep recording. */
  onDone: (hotkey: string | undefined) => Promise<string | void> | string | void;
}

interface UiState {
  /** Set from getState() before anything renders. */
  snap: Snapshot;
  view: View;
  draft: Draft | null;
  recording: Recording | null;
}

export const ui: UiState = {
  snap: undefined as unknown as Snapshot,
  view: "empty",
  draft: null,
  recording: null,
};

/** The draft being edited. Only called from the editor, where one always exists. */
export function draft(): Draft {
  if (!ui.draft) throw new Error("No profile is being edited");
  return ui.draft;
}

export function savedProfile(name: string | null | undefined): ProfileView | null {
  return ui.snap.profiles.find((p) => p.name === name) ?? null;
}

export function draftFrom(profile: ProfileView): Draft {
  const stages = [...profile.stages];
  while (stages.length < ui.snap.max_stages) stages.push(stages[stages.length - 1]);
  return {
    originalName: profile.name,
    name: profile.name,
    stages,
    count: profile.stages.length,
    hotkey: profile.hotkey ?? "",
    ...aimFields(profile.aim),
    base: { name: profile.name, stages: [...profile.stages], hotkey: profile.hotkey ?? "", aim: aimKey(profile.aim) },
  };
}

export function isDirty(d: Draft | null = ui.draft): boolean {
  if (!d) return false;
  if (!d.originalName || !d.base) return true;
  const saved = d.base;
  return (
    d.name.trim() !== saved.name ||
    d.count !== saved.stages.length ||
    d.stages.slice(0, d.count).some((v, i) => v !== saved.stages[i]) ||
    d.hotkey !== saved.hotkey ||
    aimKey(draftAim(d)) !== saved.aim
  );
}

function aimFields(aim: Aim | null): Pick<Draft, "aimOn" | "aimDpi" | "aimButton"> {
  return { aimOn: !!aim, aimDpi: aim?.dpi ?? DEFAULT_AIM_DPI, aimButton: aim?.button ?? "right" };
}

/** The aim setting as the backend wants it, or null when off. */
export function draftAim(d: Draft = draft()): Aim | null {
  return d.aimOn ? { dpi: d.aimDpi, button: d.aimButton } : null;
}

function aimKey(aim: Aim | null): string {
  return aim ? `${aim.dpi}:${aim.button}` : "";
}

/** [hotkey, owner] pairs in use, leaving out the profile `exceptName`. */
export function usedHotkeys(exceptName: string | null): Array<[string, string]> {
  const keys = ui.snap.profiles
    .filter((p): p is ProfileView & { hotkey: string } => p.name !== exceptName && !!p.hotkey)
    .map((p): [string, string] => [p.hotkey, p.name]);
  if (ui.snap.next_hotkey) keys.push([ui.snap.next_hotkey, "Next profile"]);
  return keys;
}

export function freeHotkey(): string {
  const used = usedHotkeys(null).map(([k]) => k.toUpperCase());
  for (let n = 1; n <= AUTO_HOTKEY_SLOTS; n++) {
    const key = `Ctrl+Alt+${n}`;
    if (!used.includes(key.toUpperCase())) return key;
  }
  return "";
}

export function uniqueName(base: string): string {
  const names = new Set(ui.snap.profiles.map((p) => p.name.toLowerCase()));
  if (!names.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!names.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/** A new, unsaved draft: blank, or a copy of `from`. */
export function newDraft(from?: Draft): Draft {
  return {
    originalName: null,
    name: uniqueName(from ? `${from.name} copy` : "New profile"),
    stages: from ? [...from.stages] : [...DEFAULT_STAGES],
    count: from ? from.count : DEFAULT_STAGES.length,
    hotkey: freeHotkey(),
    ...(from ? { aimOn: from.aimOn, aimDpi: from.aimDpi, aimButton: from.aimButton } : aimFields(null)),
  };
}
