// Settings window entry point: routing, events and talking to Rust.
import "../styles/app.scss";
import { api } from "./api";
import { $, $maybe, byId, closest } from "./dom";
import { sliderStops } from "./dpi";
import { icon } from "./icons";
import { same, escapeHtml } from "./hotkey";
import * as recorder from "./recorder";
import * as sidebar from "./views/sidebar";
import * as editor from "./views/editor";
import * as general from "./views/general";
import { ui, draft, FINDER, GENERAL, draftFrom, draftAim, isDirty, savedProfile, newDraft, usedHotkeys, type Draft } from "./state";
import type { AimButton, Snapshot, Theme } from "./types";

const side = byId("sidebar");
const content = byId("content");
const toastEl = byId("toast");
/** The delete button asks once more; a second click within this time deletes. */
const DELETE_CONFIRM_MS = 3000;
const TOAST_MS = { ok: 2200, error: 4500 } as const;
let toastTimer = 0;
let deleteArmedUntil = 0;
/** The DPI finder, loaded the first time it is opened. */
let finder: typeof import("./finder") | null = null;

type ToastKind = keyof typeof TOAST_MS;

// ---------- rendering ----------

function applyTheme(): void {
  const pref = ui.snap.settings.theme;
  const dark = pref === "dark" || (pref === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

function renderEmpty(): void {
  content.innerHTML = `
    <div class="view"><div class="empty">
      <div class="empty-art">${icon("mouse")}</div>
      <h2>No profiles yet</h2>
      <p>A profile is a set of DPI stages for the mouse, with a hotkey to switch to it.</p>
      <button class="btn btn-primary" data-action="new">${icon("plus", "icon-sm")}New profile</button>
      <button class="btn btn-ghost" data-action="find">${icon("crosshair", "icon-sm")}Find my DPI with a test</button>
    </div></div>`;
}

function renderContent(): void {
  if (ui.view !== FINDER) finder?.leave();
  if (ui.view === "profile" && ui.draft) editor.render(content);
  else if (ui.view === GENERAL) general.render(content);
  else if (ui.view === FINDER) finder?.render(content);
  else renderEmpty();
}

function renderAll(): void {
  applyTheme();
  sidebar.render(side);
  renderContent();
}

function toast(text: string, kind: ToastKind = "ok"): void {
  toastEl.className = `toast ${kind}`;
  toastEl.innerHTML = `${icon(kind === "error" ? "alert" : "check", "icon-sm")}<span>${escapeHtml(text)}</span>`;
  requestAnimationFrame(() => toastEl.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), TOAST_MS[kind]);
}

// ---------- navigation ----------

function selectProfile(name: string): void {
  const p = savedProfile(name);
  if (!p) return selectFallback();
  ui.view = "profile";
  ui.draft = draftFrom(p);
  renderAll();
}

function selectFallback(): void {
  const preferred = savedProfile(ui.snap.active) ?? ui.snap.profiles[0];
  if (preferred) return selectProfile(preferred.name);
  ui.view = "empty";
  ui.draft = null;
  renderAll();
}

async function openFinder(): Promise<void> {
  finder ??= await import("./finder");
  finder.connect({
    toast,
    showProfile: (snap, name) => {
      ui.snap = snap;
      selectProfile(name);
    },
  });
  ui.view = FINDER;
  ui.draft = null;
  renderAll();
}

/** Leaving an edited profile needs a decision first. */
function guardLeave(): boolean {
  if (ui.view === "profile" && isDirty()) {
    toast("Save or discard your changes first.", "error");
    $maybe(content, ".savebar")?.animate(
      [{ transform: "translateX(0)" }, { transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "translateX(0)" }],
      { duration: 260 },
    );
    return false;
  }
  return true;
}

// ---------- snapshot from Rust ----------

function onSnapshot(snap: Snapshot): void {
  ui.snap = snap;
  if (ui.recording) {
    // Keep the hotkey field steady while recording; just refresh the sidebar.
    applyTheme();
    sidebar.render(side);
    return;
  }
  if (ui.view === "profile" && ui.draft) {
    const name = ui.draft.originalName;
    const saved = savedProfile(name);
    if (name && !saved && !isDirty()) return selectFallback();
    if (saved && !isDirty()) ui.draft = draftFrom(saved);
  } else if (ui.view === "empty" && snap.profiles.length) {
    return selectProfile(snap.profiles[0].name);
  }
  renderAll();
}

/** Runs a command that returns a snapshot; shows `okText` or the error as a toast. */
async function run(promise: Promise<Snapshot | void>, okText?: string): Promise<boolean> {
  try {
    const snap = await promise;
    if (snap) onSnapshot(snap);
    if (okText) toast(okText);
    return true;
  } catch (e) {
    toast(String(e), "error");
    return false;
  }
}

// ---------- profile actions ----------

async function save(): Promise<boolean> {
  const d = draft();
  const name = d.name.trim();
  if (!name) {
    $(content, "#name-msg").innerHTML = recorder.errorHtml("Give the profile a name.");
    $(content, "#name").focus();
    return false;
  }
  const stages = d.stages.slice(0, d.count);
  const base = d.base;
  const stagesChanged = !base || d.count !== base.stages.length || stages.some((v, i) => v !== base.stages[i]);
  try {
    const snap = await api.saveProfile(d.originalName, name, stages, d.hotkey || null, draftAim(d));
    const saved = snap.profiles.find((p) => p.name === name);
    if (saved) ui.draft = draftFrom(saved);
    onSnapshot(snap);
    // Saving the active profile also writes it to the mouse (done by the backend).
    toast(snap.active === name && stagesChanged ? `Saved ${name} and sent it to the mouse.` : `Saved ${name}.`);
    return true;
  } catch (e) {
    toast(String(e), "error");
    return false;
  }
}

async function apply(): Promise<void> {
  if (isDirty() && !(await save())) return;
  const name = draft().originalName;
  if (!name) return;
  const btn = $maybe<HTMLButtonElement>(content, '[data-action="apply"]');
  if (btn) btn.disabled = true;
  await run(api.applyProfile(name), `${name} is on the mouse.`);
}

async function remove(): Promise<void> {
  const d = draft();
  if (!d.originalName) {
    ui.draft = null;
    return selectFallback();
  }
  // First click arms, second click within a few seconds deletes.
  const btn = $(content, '[data-action="delete"]');
  if (Date.now() > deleteArmedUntil) {
    deleteArmedUntil = Date.now() + DELETE_CONFIRM_MS;
    btn.classList.add("btn-danger-armed");
    btn.innerHTML = `${icon("trash", "icon-sm")}<span>Delete?</span>`;
    setTimeout(() => {
      if (btn.isConnected && Date.now() >= deleteArmedUntil) editor.refreshDirty(content);
    }, DELETE_CONFIRM_MS);
    return;
  }
  deleteArmedUntil = 0;
  const name = d.originalName;
  ui.draft = null;
  if (await run(api.deleteProfile(name), `Deleted ${name}.`)) selectFallback();
}

function startNew(from?: Draft): void {
  if (!guardLeave()) return;
  ui.view = "profile";
  ui.draft = newDraft(from);
  renderAll();
  const nameField = $<HTMLInputElement>(content, "#name");
  nameField.focus();
  nameField.select();
}

function recordProfileHotkey(el: HTMLElement): void {
  recorder.start(el, (hotkey) => {
    if (hotkey === undefined) return editor.render(content);
    const clash = hotkey ? usedHotkeys(draft().originalName).find(([k]) => same(k, hotkey)) : undefined;
    if (clash) return `${hotkey} is already used by ${clash[1]}.`;
    draft().hotkey = hotkey;
    editor.render(content);
    sidebar.render(side);
  });
}

function recordNextHotkey(el: HTMLElement): void {
  recorder.start(el, async (hotkey) => {
    if (hotkey === undefined) return general.render(content);
    try {
      ui.snap = await api.setNextHotkey(hotkey || null);
    } catch (e) {
      return String(e);
    }
    queueMicrotask(renderAll);
  });
}

// ---------- events ----------

side.addEventListener("click", (e) => {
  const item = closest(e.target, "[data-profile]");
  const nav = closest(e.target, "[data-view]");
  const action = closest(e.target, "[data-action]")?.dataset.action;
  if (item) {
    const name = item.dataset.profile ?? "";
    if (ui.draft?.originalName === name && ui.view === "profile") return;
    if (guardLeave()) selectProfile(name);
  } else if (nav) {
    const view = nav.dataset.view;
    if (ui.view === view || !guardLeave()) return;
    if (view === FINDER) void openFinder();
    else {
      ui.view = GENERAL;
      renderAll();
    }
  } else if (action === "new") startNew();
  else if (action === "refresh") void run(api.refreshReceiver());
});

/** Flips a switch that the backend owns: send the opposite of what it shows now. */
const flipped = (el: HTMLElement) => el.getAttribute("aria-checked") !== "true";

content.addEventListener("click", (e) => {
  const action = closest(e.target, "[data-action]")?.dataset.action;
  const count = closest(e.target, "[data-count]");
  const theme = closest(e.target, "[data-theme-choice]");
  const clear = closest(e.target, "[data-clear]");
  const capture = closest(e.target, ".hotkey-capture");
  const toggleEl = closest(e.target, ".toggle");
  const aimButton = closest(e.target, "[data-aim-button]");

  if (toggleEl?.id === "aim-toggle") {
    draft().aimOn = !draft().aimOn;
    editor.render(content);
  } else if (aimButton) {
    draft().aimButton = aimButton.dataset.aimButton as AimButton;
    for (const b of content.querySelectorAll("[data-aim-button]")) b.setAttribute("aria-pressed", String(b === aimButton));
    editor.refreshDirty(content);
  } else if (count) {
    editor.setCount(content, Number(count.dataset.count));
    editor.refreshDirty(content);
  } else if (capture && !ui.recording) {
    if (capture.id === "next-hotkey") recordNextHotkey(capture);
    else recordProfileHotkey(capture);
  } else if (clear) {
    if (clear.dataset.clear === "next-hotkey") void run(api.setNextHotkey(null));
    else {
      draft().hotkey = "";
      editor.render(content);
    }
  } else if (theme) void run(api.setTheme(theme.dataset.themeChoice as Theme));
  else if (toggleEl?.id === "autostart") void run(api.setAutostart(flipped(toggleEl)));
  else if (toggleEl?.id === "show-popup") void run(api.setShowPopup(flipped(toggleEl)));
  else if (toggleEl?.id === "profile-button") void run(api.setProfileButton(flipped(toggleEl)));
  else if (action === "apply") void apply();
  else if (action === "save") void save();
  else if (action === "discard") {
    const saved = savedProfile(draft().originalName);
    if (!saved) return selectFallback();
    ui.draft = draftFrom(saved);
    renderAll();
  } else if (action === "delete") void remove();
  else if (action === "duplicate") startNew(draft());
  else if (action === "new") startNew();
  else if (action === "find") void openFinder();
  else if (action === "refresh") void run(api.refreshReceiver(), "Mouse checked.");
  else if (action === "open-file") void run(api.openProfilesFile());
  else if (action === "preview") {
    const name = ui.snap.active ?? ui.snap.profiles[0]?.name;
    if (name) void run(api.previewPopup(name));
  }
});

content.addEventListener("input", (e) => {
  const t = e.target;
  if (!(t instanceof HTMLInputElement)) return;
  if (t.id === "name") {
    draft().name = t.value;
    $(content, "#name-msg").innerHTML = "";
    if (!draft().originalName) sidebar.render(side);
  } else if (t.id === "aim-slider") {
    editor.setAim(content, sliderStops(ui.snap.valid_dpis)[Number(t.value)]);
    $(content, "#aim-msg").innerHTML = "";
  } else if (t.classList.contains("slider")) {
    editor.setStage(content, Number(t.dataset.i), sliderStops(ui.snap.valid_dpis)[Number(t.value)]);
    $(content, "#dpi-msg").innerHTML = "";
  } else return;
  editor.refreshDirty(content);
});

content.addEventListener("change", (e) => {
  const t = e.target;
  if (!(t instanceof HTMLInputElement)) return;
  if (t.id === "aim-input") editor.commitAimTyped(content, t.value);
  else if (t.classList.contains("dpi-input")) editor.commitTyped(content, Number(t.dataset.i), t.value);
  else return;
  editor.refreshDirty(content);
});

content.addEventListener("keydown", (e) => {
  const t = e.target;
  if (e.key !== "Enter" || !(t instanceof HTMLInputElement)) return;
  if (t.classList.contains("dpi-input") || t.id === "name" || t.id === "aim-input") t.blur();
});

window.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === "s" && ui.view === "profile" && isDirty()) {
    e.preventDefault();
    void save();
  }
});

// Disable the browser context menu: this is an app, not a page.
window.addEventListener("contextmenu", (e) => {
  if (!closest(e.target, "input")) e.preventDefault();
});

matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => ui.snap && applyTheme());

// ---------- start ----------

// Listen first, then ask: nothing pushed in between is lost.
let started = false;
await api.onState((snap) => (started ? onSnapshot(snap) : (ui.snap = snap)));
ui.snap = await api.getState();
started = true;
selectFallback();
// Opening the window from the tray: make sure battery and profiles are current.
window.addEventListener("focus", async () => onSnapshot(await api.getState()));
