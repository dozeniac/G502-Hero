// Hotkey field: click it, press a combination. While recording, the app's own global hotkeys
// are paused in Rust so pressing an existing one records it instead of switching profiles.
import { api } from "./api";
import { $maybe } from "./dom";
import { fromEvent, keysHtml, escapeHtml } from "./hotkey";
import { icon } from "./icons";
import { ui, type Recording } from "./state";

export function fieldHtml(id: string, hotkey: string | null, error: string | null): string {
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

export function errorHtml(text: string): string {
  return `<div class="field-error">${icon("alert", "icon-sm")}${escapeHtml(text)}</div>`;
}

/** Starts recording into the button `el`. */
export function start(el: HTMLElement, onDone: Recording["onDone"]): void {
  stop();
  ui.recording = { el, onDone };
  el.classList.add("recording");
  el.innerHTML = `<span class="recording-dot"></span><span class="placeholder">Press keys… Esc cancels, Backspace clears</span>`;
  void api.pauseHotkeys(true);
}

export function stop(): void {
  if (!ui.recording) return;
  const { el } = ui.recording;
  ui.recording = null;
  el.classList.remove("recording");
  void api.pauseHotkeys(false);
}

function message(el: HTMLElement, html: string): void {
  const box = $maybe(document, `.hotkey-msg[data-for="${el.id}"]`);
  if (box) box.innerHTML = html;
}

async function finish(hotkey: string): Promise<void> {
  if (!ui.recording) return;
  const { el, onDone } = ui.recording;
  const problem = await onDone(hotkey);
  if (problem) {
    message(el, errorHtml(problem));
    return;
  }
  stop();
}

function cancel(): void {
  if (!ui.recording) return;
  const { onDone } = ui.recording;
  stop();
  void onDone(undefined);
}

window.addEventListener(
  "keydown",
  (e) => {
    if (!ui.recording) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") return cancel();
    if ((e.key === "Backspace" || e.key === "Delete") && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      void finish("");
      return;
    }
    const result = fromEvent(e);
    if (!result) return;
    if ("error" in result) message(ui.recording.el, errorHtml(result.error));
    else void finish(result.hotkey);
  },
  true,
);

// Clicking anywhere else cancels recording.
window.addEventListener(
  "mousedown",
  (e) => {
    if (ui.recording && !(e.target instanceof Node && ui.recording.el.contains(e.target))) cancel();
  },
  true,
);

