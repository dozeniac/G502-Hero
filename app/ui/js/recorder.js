// Hotkey field: click it, press a combination. While recording, the app's own global hotkeys
// are paused in Rust so pressing an existing one records it instead of switching profiles.
import { api } from "./api.js";
import { fromEvent, keysHtml, escapeHtml } from "./hotkey.js";
import { icon } from "./icons.js";
import { ui } from "./state.js";

export function fieldHtml(id, hotkey, error) {
  const body = hotkey ? keysHtml(hotkey) : `<span class="placeholder">Not set. Click to record</span>`;
  return `
    <div class="hotkey">
      <button class="hotkey-capture" id="${id}" type="button" title="Click, then press the keys">
        ${icon("keyboard", "icon-sm")}${body}
      </button>
      ${hotkey ? `<button class="btn btn-ghost icon-btn" data-clear="${id}" title="Remove hotkey">${icon("x")}</button>` : ""}
    </div>
    <div class="hotkey-msg" data-for="${id}">${error ? errorHtml(error) : ""}</div>`;
}

export function errorHtml(text) {
  return `<div class="field-error">${icon("alert", "icon-sm")}${escapeHtml(text)}</div>`;
}

/**
 * Starts recording into the button `el`. `onDone(hotkey)` gets the new hotkey; it may return an
 * error message to keep recording open.
 */
export function start(el, onDone) {
  stop();
  ui.recording = { el, onDone };
  el.classList.add("recording");
  el.innerHTML = `<span class="recording-dot"></span><span class="placeholder">Press keys… Esc cancels, Backspace clears</span>`;
  api.pauseHotkeys(true);
}

export function stop() {
  if (!ui.recording) return;
  const { el } = ui.recording;
  ui.recording = null;
  el.classList.remove("recording");
  api.pauseHotkeys(false);
}

function message(el, html) {
  const box = document.querySelector(`.hotkey-msg[data-for="${el.id}"]`);
  if (box) box.innerHTML = html;
}

async function finish(hotkey) {
  const { el, onDone } = ui.recording;
  const problem = await onDone(hotkey);
  if (problem) {
    message(el, errorHtml(problem));
    return;
  }
  stop();
}

window.addEventListener(
  "keydown",
  (e) => {
    if (!ui.recording) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") {
      const { onDone } = ui.recording;
      stop();
      onDone(undefined);
      return;
    }
    if ((e.key === "Backspace" || e.key === "Delete") && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      finish("");
      return;
    }
    const result = fromEvent(e);
    if (!result) return;
    if (result.error) message(ui.recording.el, errorHtml(result.error));
    else finish(result.hotkey);
  },
  true,
);

// Clicking anywhere else cancels recording.
window.addEventListener(
  "mousedown",
  (e) => {
    if (ui.recording && !ui.recording.el.contains(e.target)) {
      const { onDone } = ui.recording;
      stop();
      onDone(undefined);
    }
  },
  true,
);
