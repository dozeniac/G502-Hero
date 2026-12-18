// Profile editor: name, DPI stages, hotkey. Edits go into ui.draft and update the page in place,
// so typing never loses focus; only structural changes re-render.
import { icon } from "../icons.js";
import { escapeHtml } from "../hotkey.js";
import { nearestValid, indexOf, fillPercent } from "../dpi.js";
import * as recorder from "../recorder.js";
import { ui, isDirty, savedProfile, AIM_BUTTONS } from "../state.js";

const LED_NAMES = ["Red", "Green", "Blue", "Magenta", "Yellow"];

function stageRow(i) {
  const d = ui.draft;
  const valid = ui.snap.valid_dpis;
  const off = i >= d.count;
  const dpi = d.stages[i];
  // The stage the mouse is on right now (DPI button or last switch), for the profile on the mouse.
  const current = !off && d.originalName && ui.snap.active === d.originalName && ui.snap.current_stage === i + 1;
  const sub = off ? "Off" : current ? "In use now" : `${LED_NAMES[i]} LED`;
  return `
    <div class="stage ${off ? "off" : ""} ${current ? "current" : ""}" data-stage="${i}" style="--led:var(--led-${i + 1})">
      <span class="led" title="${LED_NAMES[i]} LED on the mouse"></span>
      <span class="stage-label">Stage ${i + 1}<small>${sub}</small></span>
      <input class="slider" type="range" min="0" max="${valid.length - 1}" step="1" value="${indexOf(valid, dpi)}"
        style="--fill:${fillPercent(valid, dpi)}%" data-i="${i}" ${off ? "disabled" : ""} aria-label="Stage ${i + 1} DPI">
      <label class="dpi-field">
        <input class="input dpi-input" type="number" inputmode="numeric" value="${dpi}" data-i="${i}" ${off ? "disabled" : ""}
          aria-label="Stage ${i + 1} DPI value"><span class="unit">DPI</span>
      </label>
    </div>`;
}

function aimCard() {
  const d = ui.draft;
  const valid = ui.snap.valid_dpis;
  const buttons = AIM_BUTTONS.map(
    ([v, l]) => `<button data-aim-button="${v}" aria-pressed="${d.aimButton === v}">${l}</button>`,
  ).join("");
  const body = d.aimOn
    ? `
      <div class="stage aim-row">
        <span class="aim-mark">${icon("crosshair", "icon-sm")}</span>
        <span class="stage-label">Aim<small>While held</small></span>
        <input class="slider" id="aim-slider" type="range" min="0" max="${valid.length - 1}" step="1" value="${indexOf(valid, d.aimDpi)}"
          style="--fill:${fillPercent(valid, d.aimDpi)}%" aria-label="Aim DPI">
        <label class="dpi-field">
          <input class="input" id="aim-input" type="number" inputmode="numeric" value="${d.aimDpi}" aria-label="Aim DPI value"><span class="unit">DPI</span>
        </label>
      </div>
      <div id="aim-msg"></div>
      <div class="row aim-button-row">
        <div class="row-text"><div class="row-title">Button to hold</div>
          <div class="row-desc">The click still reaches the game as usual.</div></div>
        <div class="segmented" role="group" aria-label="Button to hold">${buttons}</div>
      </div>`
    : "";
  return `
    <section class="card">
      <div class="card-head">
        <div><h2>Hold to aim</h2><p class="hint">A different DPI while you hold a mouse button, for steady aim in shooters.
          Letting go returns to the stage you were on. Works while this profile is on the mouse.</p></div>
        <button class="toggle" id="aim-toggle" role="switch" aria-checked="${d.aimOn}" aria-label="Hold to aim"></button>
      </div>
      ${body}
    </section>`;
}

/** Moves the aim slider and field to `dpi`. */
export function setAim(root, dpi) {
  const valid = ui.snap.valid_dpis;
  ui.draft.aimDpi = dpi;
  const slider = root.querySelector("#aim-slider");
  slider.value = indexOf(valid, dpi);
  slider.style.setProperty("--fill", `${fillPercent(valid, dpi)}%`);
  const field = root.querySelector("#aim-input");
  if (document.activeElement !== field) field.value = dpi;
}

export function commitAimTyped(root, raw) {
  const valid = ui.snap.valid_dpis;
  const typed = Math.round(Number(raw));
  const msg = root.querySelector("#aim-msg");
  if (!Number.isFinite(typed) || raw === "") {
    root.querySelector("#aim-input").value = ui.draft.aimDpi;
    return;
  }
  const snapped = nearestValid(valid, typed);
  setAim(root, snapped);
  root.querySelector("#aim-input").value = snapped;
  msg.innerHTML =
    snapped !== typed
      ? `<div class="field-note">${icon("info", "icon-sm")}${typed} DPI is not available on this sensor. Using ${snapped}.</div>`
      : "";
}

function headActions() {
  const saved = !!ui.draft.originalName;
  const connected = ui.snap.receiver.connected;
  const label = isDirty() ? "Save &amp; apply" : "Apply to mouse";
  // Narrow windows show the short label (CSS picks one).
  const short = isDirty() ? "Save" : "Apply";
  return `
    ${saved ? `<button class="btn btn-ghost icon-btn" data-action="duplicate" title="Duplicate profile">${icon("copy")}</button>` : ""}
    <button class="btn btn-ghost icon-btn danger" data-action="delete" title="${saved ? "Delete profile" : "Discard new profile"}">${icon("trash")}</button>
    <button class="btn btn-primary" data-action="apply" ${connected ? "" : "disabled"}
      title="${connected ? "Write these stages to the mouse" : "Plug in the receiver to apply"}">
      ${icon("zap", "icon-sm")}<span class="btn-label">${label}</span><span class="btn-label-short">${short}</span></button>`;
}

function activePill() {
  const d = ui.draft;
  return d.originalName && ui.snap.active === d.originalName && !isDirty()
    ? `<span class="pill pill-success" title="These stages are on the mouse"><span class="dot"></span><span class="pill-text">Active</span></span>`
    : "";
}

function savebar() {
  if (!isDirty()) return "";
  const text = ui.draft.originalName ? "Unsaved changes" : "New profile, not saved yet";
  return `
    <div class="savebar">
      <span class="savebar-text">${text}</span>
      <button class="btn btn-ghost" data-action="discard">${icon("undo", "icon-sm")}Discard</button>
      <button class="btn btn-outline" data-action="save">Save<kbd>Ctrl S</kbd></button>
    </div>`;
}

export function render(root) {
  const d = ui.draft;
  const saved = d.originalName ? savedProfile(d.originalName) : null;
  const color = saved ? saved.color : "var(--text-3)";
  const hotkeyError = saved && saved.hotkey === d.hotkey ? saved.hotkey_error : null;
  const counts = Array.from({ length: ui.snap.max_stages }, (_, i) => i + 1)
    .map((n) => `<button data-count="${n}" aria-pressed="${n === d.count}" title="${n} stage${n > 1 ? "s" : ""}">${n}</button>`)
    .join("");
  root.innerHTML = `
    <div class="view">
      ${ui.snap.receiver.connected ? "" : `
        <div class="banner">${icon("plug")}<span class="banner-text"><b>Receiver not found.</b> Profiles still save; plug in the DM220 dongle to apply them.</span>
          <button class="btn btn-outline" data-action="refresh">${icon("refresh", "icon-sm")}Retry</button></div>`}
      <div class="editor-head">
        <span class="swatch" style="--item-color:${color}"></span>
        <input class="name-input" id="name" maxlength="32" value="${escapeHtml(d.name)}" spellcheck="false" aria-label="Profile name">
        <span id="active-pill">${activePill()}</span>
        <div class="head-actions" id="head-actions">${headActions()}</div>
      </div>
      <div id="name-msg"></div>
      <section class="card">
        <div class="card-head">
          <div><h2>DPI stages</h2><p class="hint">The DPI button under the wheel steps through these in order.</p></div>
          <div class="count-control">Stages<div class="segmented" role="group" aria-label="Stages in use">${counts}</div></div>
        </div>
        <div class="stages">${Array.from({ length: ui.snap.max_stages }, (_, i) => stageRow(i)).join("")}</div>
        <div id="dpi-msg"></div>
      </section>
      <section class="card">
        <div class="card-head"><div><h2>Hotkey</h2><p class="hint">Switches to this profile from anywhere, even in a game.</p></div></div>
        ${recorder.fieldHtml("profile-hotkey", d.hotkey, hotkeyError)}
      </section>
      ${aimCard()}
      <div id="savebar-slot">${savebar()}</div>
    </div>`;
}

/** Refreshes the parts that depend on whether the draft differs from the saved profile. */
export function refreshDirty(root) {
  const slot = root.querySelector("#savebar-slot");
  if (!slot) return;
  const wasShown = !!slot.firstElementChild;
  if (wasShown !== isDirty()) slot.innerHTML = savebar();
  root.querySelector("#head-actions").innerHTML = headActions();
  root.querySelector("#active-pill").innerHTML = activePill();
}

export function setStage(root, i, dpi) {
  const valid = ui.snap.valid_dpis;
  ui.draft.stages[i] = dpi;
  const row = root.querySelector(`.stage[data-stage="${i}"]`);
  const slider = row.querySelector(".slider");
  slider.value = indexOf(valid, dpi);
  slider.style.setProperty("--fill", `${fillPercent(valid, dpi)}%`);
  const field = row.querySelector(".dpi-input");
  if (document.activeElement !== field) field.value = dpi;
}

/** Snaps a typed value to one the sensor supports and says so if it had to change it. */
export function commitTyped(root, i, raw) {
  const valid = ui.snap.valid_dpis;
  const typed = Math.round(Number(raw));
  const msg = root.querySelector("#dpi-msg");
  if (!Number.isFinite(typed) || raw === "") {
    setStage(root, i, ui.draft.stages[i]);
    root.querySelector(`.dpi-input[data-i="${i}"]`).value = ui.draft.stages[i];
    return;
  }
  const snapped = nearestValid(valid, typed);
  setStage(root, i, snapped);
  root.querySelector(`.dpi-input[data-i="${i}"]`).value = snapped;
  msg.innerHTML =
    snapped !== typed
      ? `<div class="field-note">${icon("info", "icon-sm")}${typed} DPI is not available on this sensor (it has 200–2400 and 3000–4800, in steps of 100). Using ${snapped}.</div>`
      : "";
}

export function setCount(root, n) {
  ui.draft.count = n;
  root.querySelectorAll(".segmented [data-count]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.count) === n)));
  root.querySelectorAll(".stage").forEach((row) => {
    const i = Number(row.dataset.stage);
    const off = i >= n;
    row.classList.toggle("off", off);
    row.querySelector(".stage-label small").textContent = off ? "Off" : `${LED_NAMES[i]} LED`;
    row.querySelectorAll("input").forEach((el) => (el.disabled = off));
  });
}
