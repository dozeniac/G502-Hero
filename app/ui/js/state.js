// UI state shared by the views. `snap` is the latest snapshot from Rust; `draft` is the profile
// being edited (saved profiles are never mutated in place).

export const GENERAL = "general";
export const DEFAULT_STAGES = [400, 800, 1600, 2400, 4800];
/** Aim DPI suggested when the option is first turned on: a common steady-aim value. */
export const DEFAULT_AIM_DPI = 400;
export const AIM_BUTTONS = [
  ["right", "Right click"],
  ["back", "Back side button"],
  ["forward", "Front side button"],
];
const AUTO_HOTKEY_SLOTS = 9;

export const ui = {
  snap: null,
  /** "profile" | "general" | "empty" */
  view: "empty",
  draft: null,
  recording: null,
};

export function savedProfile(name) {
  return ui.snap.profiles.find((p) => p.name === name) || null;
}

export function draftFrom(profile) {
  const stages = [...profile.stages];
  while (stages.length < ui.snap.max_stages) stages.push(stages[stages.length - 1]);
  return {
    originalName: profile.name,
    name: profile.name,
    stages,
    count: profile.stages.length,
    hotkey: profile.hotkey || "",
    ...aimFields(profile.aim),
    // What the draft started from: "dirty" means the user changed something, not that the
    // file changed underneath (the CLI or another edit).
    base: { name: profile.name, stages: [...profile.stages], hotkey: profile.hotkey || "", aim: aimKey(profile.aim) },
  };
}

export function isDirty(d = ui.draft) {
  if (!d) return false;
  if (!d.originalName) return true;
  const saved = d.base;
  return (
    d.name.trim() !== saved.name ||
    d.count !== saved.stages.length ||
    d.stages.slice(0, d.count).some((v, i) => v !== saved.stages[i]) ||
    (d.hotkey || "") !== (saved.hotkey || "") ||
    aimKey(draftAim(d)) !== saved.aim
  );
}

function aimFields(aim) {
  return { aimOn: !!aim, aimDpi: aim ? aim.dpi : DEFAULT_AIM_DPI, aimButton: aim ? aim.button : "right" };
}

/** The aim setting as the backend wants it, or null when off. */
export function draftAim(d = ui.draft) {
  return d.aimOn ? { dpi: d.aimDpi, button: d.aimButton } : null;
}

function aimKey(aim) {
  return aim ? `${aim.dpi}:${aim.button}` : "";
}

export function usedHotkeys(exceptName) {
  const keys = ui.snap.profiles.filter((p) => p.name !== exceptName && p.hotkey).map((p) => [p.hotkey, p.name]);
  if (ui.snap.next_hotkey) keys.push([ui.snap.next_hotkey, "Next profile"]);
  return keys;
}

export function freeHotkey() {
  const used = usedHotkeys(null).map(([k]) => k.toUpperCase());
  for (let n = 1; n <= AUTO_HOTKEY_SLOTS; n++) {
    const key = `Ctrl+Alt+${n}`;
    if (!used.includes(key.toUpperCase())) return key;
  }
  return "";
}

export function uniqueName(base) {
  const names = new Set(ui.snap.profiles.map((p) => p.name.toLowerCase()));
  if (!names.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!names.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

export function newDraft(from) {
  return {
    originalName: null,
    name: uniqueName(from ? `${from.name} copy` : "New profile"),
    stages: from ? [...from.stages] : [...DEFAULT_STAGES],
    count: from ? from.count : DEFAULT_STAGES.length,
    hotkey: freeHotkey(),
    ...(from ? { aimOn: from.aimOn, aimDpi: from.aimDpi, aimButton: from.aimButton } : aimFields(null)),
  };
}
