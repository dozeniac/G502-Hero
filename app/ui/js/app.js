// Settings window entry point: routing, events and talking to Rust.
import { api } from "./api.js";
import { icon } from "./icons.js";
import { same, escapeHtml } from "./hotkey.js";
import * as recorder from "./recorder.js";
import * as sidebar from "./views/sidebar.js";
import * as editor from "./views/editor.js";
import * as general from "./views/general.js";
import { ui, GENERAL, draftFrom, draftAim, isDirty, savedProfile, newDraft, usedHotkeys } from "./state.js";

const side = document.getElementById("sidebar");
const content = document.getElementById("content");
const toastEl = document.getElementById("toast");
const DELETE_CONFIRM_MS = 3000;
let toastTimer = 0;
let deleteArmedUntil = 0;

// ---------- rendering ----------

function applyTheme() {
  const pref = ui.snap.settings.theme;
  const dark = pref === "dark" || (pref === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

function renderEmpty() {
  content.innerHTML = `
    <div class="view"><div class="empty">
      <div class="empty-art">${icon("mouse")}</div>
      <h2>No profiles yet</h2>
      <p>A profile is a set of DPI stages for the mouse, with a hotkey to switch to it.</p>
      <button class="btn btn-primary" data-action="new">${icon("plus", "icon-sm")}New profile</button>
    </div></div>`;
}

function renderContent() {
  if (ui.view === "profile" && ui.draft) editor.render(content);
  else if (ui.view === GENERAL) general.render(content);
  else renderEmpty();
}

function renderAll() {
  applyTheme();
  sidebar.render(side);
  renderContent();
}

function toast(text, kind = "ok") {
  toastEl.className = `toast ${kind}`;
  toastEl.innerHTML = `${icon(kind === "error" ? "alert" : "check", "icon-sm")}<span>${escapeHtml(text)}</span>`;
  requestAnimationFrame(() => toastEl.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), kind === "error" ? 4500 : 2200);
}

// ---------- navigation ----------

function selectProfile(name) {
  const p = savedProfile(name);
  if (!p) return selectFallback();
  ui.view = "profile";
  ui.draft = draftFrom(p);
  renderAll();
}

function selectFallback() {
  const preferred = savedProfile(ui.snap.active) || ui.snap.profiles[0];
  if (preferred) return selectProfile(preferred.name);
  ui.view = "empty";
  ui.draft = null;
  renderAll();
}

/** Leaving an edited profile needs a decision first. */
function guardLeave() {
  if (ui.view === "profile" && isDirty()) {
    toast("Save or discard your changes first.", "error");
    const bar = content.querySelector(".savebar");
    bar?.animate([{ transform: "translateX(0)" }, { transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "translateX(0)" }], { duration: 260 });
    return false;
  }
  return true;
}

// ---------- snapshot from Rust ----------

function onSnapshot(snap) {
  ui.snap = snap;
  if (ui.recording) {
    // Keep the hotkey field steady while recording; just refresh the sidebar.
    applyTheme();
    sidebar.render(side);
    return;
  }
  if (ui.view === "profile" && ui.draft) {
    const name = ui.draft.originalName;
    if (name && !savedProfile(name) && !isDirty()) return selectFallback();
    if (name && !isDirty()) ui.draft = draftFrom(savedProfile(name));
  } else if (ui.view === "empty" && snap.profiles.length) {
    return selectProfile(snap.profiles[0].name);
  }
  renderAll();
}

async function run(promise, okText) {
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

async function save() {
  const d = ui.draft;
  if (!d.name.trim()) {
    content.querySelector("#name-msg").innerHTML = recorder.errorHtml("Give the profile a name.");
    content.querySelector("#name").focus();
    return false;
  }
  const stages = d.stages.slice(0, d.count);
  const name = d.name.trim();
  try {
    const stagesChanged = !d.originalName || d.count !== d.base.stages.length || stages.some((v, i) => v !== d.base.stages[i]);
    const snap = await api.saveProfile(d.originalName, name, stages, d.hotkey || null, draftAim(d));
    ui.draft = draftFrom(snap.profiles.find((p) => p.name === name));
    onSnapshot(snap);
    // Saving the active profile also writes it to the mouse (done by the backend).
    toast(snap.active === name && stagesChanged ? `Saved ${name} and sent it to the mouse.` : `Saved ${name}.`);
    return true;
  } catch (e) {
    toast(String(e), "error");
    return false;
  }
}

async function apply() {
  if (isDirty() && !(await save())) return;
  const name = ui.draft.originalName;
  const btn = content.querySelector('[data-action="apply"]');
  if (btn) btn.disabled = true;
  await run(api.applyProfile(name), `${name} is on the mouse.`);
}

async function remove() {
  const d = ui.draft;
  if (!d.originalName) {
    ui.draft = null;
    return selectFallback();
  }
  // First click arms, second click within a few seconds deletes.
  const btn = content.querySelector('[data-action="delete"]');
  if (Date.now() > deleteArmedUntil) {
    deleteArmedUntil = Date.now() + DELETE_CONFIRM_MS;
    btn.classList.add("btn-danger-armed");
    btn.innerHTML = `${icon("trash", "icon-sm")}<span>Delete?</span>`;
    btn.style.width = "auto";
    btn.style.padding = "0 12px";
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

function startNew(from) {
  if (!guardLeave()) return;
  ui.view = "profile";
  ui.draft = newDraft(from);
  renderAll();
  const nameField = content.querySelector("#name");
  nameField.focus();
  nameField.select();
}

function recordProfileHotkey(el) {
  recorder.start(el, async (hotkey) => {
    if (hotkey === undefined) return editor.render(content);
    const clash = hotkey && usedHotkeys(ui.draft.originalName).find(([k]) => same(k, hotkey));
    if (clash) return `${hotkey} is already used by ${clash[1]}.`;
    ui.draft.hotkey = hotkey;
    editor.render(content);
    sidebar.render(side);
  });
}

function recordNextHotkey(el) {
  recorder.start(el, async (hotkey) => {
    if (hotkey === undefined) return general.render(content);
    try {
      ui.snap = await api.setNextHotkey(hotkey || null);
    } catch (e) {
      return String(e);
    }
    queueMicrotask(() => renderAll());
  });
}

// ---------- events ----------

side.addEventListener("click", (e) => {
  const item = e.target.closest("[data-profile]");
  const nav = e.target.closest("[data-view]");
  const action = e.target.closest("[data-action]")?.dataset.action;
  if (item) {
    if (ui.draft?.originalName === item.dataset.profile && ui.view === "profile") return;
    if (guardLeave()) selectProfile(item.dataset.profile);
  } else if (nav) {
    if (ui.view === GENERAL || !guardLeave()) return;
    ui.view = GENERAL;
    renderAll();
  } else if (action === "new") startNew();
  else if (action === "refresh") run(api.refreshReceiver());
});

content.addEventListener("click", (e) => {
  const action = e.target.closest("[data-action]")?.dataset.action;
  const count = e.target.closest("[data-count]");
  const theme = e.target.closest("[data-theme-choice]");
  const clear = e.target.closest("[data-clear]");
  const capture = e.target.closest(".hotkey-capture");
  const toggleEl = e.target.closest(".toggle");
  const aimButton = e.target.closest("[data-aim-button]");

  if (toggleEl?.id === "aim-toggle") {
    ui.draft.aimOn = !ui.draft.aimOn;
    editor.render(content);
  } else if (aimButton) {
    ui.draft.aimButton = aimButton.dataset.aimButton;
    content.querySelectorAll("[data-aim-button]").forEach((b) => b.setAttribute("aria-pressed", String(b === aimButton)));
    editor.refreshDirty(content);
  } else if (count) {
    editor.setCount(content, Number(count.dataset.count));
    editor.refreshDirty(content);
  } else if (capture && !ui.recording) {
    capture.id === "next-hotkey" ? recordNextHotkey(capture) : recordProfileHotkey(capture);
  } else if (clear) {
    if (clear.dataset.clear === "next-hotkey") run(api.setNextHotkey(null));
    else {
      ui.draft.hotkey = "";
      editor.render(content);
    }
  } else if (theme) run(api.setTheme(theme.dataset.themeChoice));
  else if (toggleEl?.id === "autostart") run(api.setAutostart(toggleEl.getAttribute("aria-checked") !== "true"));
  else if (toggleEl?.id === "show-popup") run(api.setShowPopup(toggleEl.getAttribute("aria-checked") !== "true"));
  else if (action === "apply") apply();
  else if (action === "save") save();
  else if (action === "discard") {
    const saved = savedProfile(ui.draft.originalName);
    if (!saved) return selectFallback();
    ui.draft = draftFrom(saved);
    renderAll();
  } else if (action === "delete") remove();
  else if (action === "duplicate") startNew(ui.draft);
  else if (action === "new") startNew();
  else if (action === "refresh") run(api.refreshReceiver(), "Receiver checked.");
  else if (action === "open-file") run(api.openProfilesFile());
  else if (action === "preview") run(api.previewPopup(ui.snap.active || ui.snap.profiles[0].name));
});

content.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "name") {
    ui.draft.name = t.value;
    content.querySelector("#name-msg").innerHTML = "";
    if (!ui.draft.originalName) sidebar.render(side);
  } else if (t.id === "aim-slider") {
    editor.setAim(content, ui.snap.valid_dpis[Number(t.value)]);
    content.querySelector("#aim-msg").innerHTML = "";
  } else if (t.classList.contains("slider")) {
    const i = Number(t.dataset.i);
    editor.setStage(content, i, ui.snap.valid_dpis[Number(t.value)]);
    content.querySelector("#dpi-msg").innerHTML = "";
  } else return;
  editor.refreshDirty(content);
});

content.addEventListener("change", (e) => {
  if (e.target.id === "aim-input") {
    editor.commitAimTyped(content, e.target.value);
    editor.refreshDirty(content);
  } else if (e.target.classList.contains("dpi-input")) {
    editor.commitTyped(content, Number(e.target.dataset.i), e.target.value);
    editor.refreshDirty(content);
  }
});

content.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.target.classList.contains("dpi-input") || ["name", "aim-input"].includes(e.target.id))) e.target.blur();
});

window.addEventListener("keydown", (e) => {
  if (e.ctrlKey && e.key.toLowerCase() === "s" && ui.view === "profile" && isDirty()) {
    e.preventDefault();
    save();
  }
});

// Disable the browser context menu and reload keys: this is an app, not a page.
window.addEventListener("contextmenu", (e) => {
  if (!e.target.closest("input")) e.preventDefault();
});

matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => ui.snap && applyTheme());

// ---------- start ----------

// Listen first, then ask: nothing pushed in between is lost.
await api.onState((snap) => (ui.snap ? onSnapshot(snap) : (ui.snap = snap)));
ui.snap = await api.getState();
selectFallback();
// Opening the window from the tray: make sure battery and profiles are current.
window.addEventListener("focus", async () => onSnapshot(await api.getState()));
