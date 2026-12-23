// Popup window: renders whatever popup.rs sends and replays the fade animation.
import "../styles/popup.scss";
import { listen } from "@tauri-apps/api/event";
import { byId } from "./dom";
import { escapeHtml } from "./hotkey";
import { iconPaths, type IconName } from "./icons";
import type { PopupKind, PopupPayload } from "./types";

/** Event popup.rs emits to this window. */
const POPUP_EVENT = "popup";
const ERROR_COLOR = "#f0524f";
const MARK: Record<PopupKind, IconName> = { applied: "mouse", stage: "gauge", error: "alert" };

const card = byId("card");

function chipsHtml(p: PopupPayload): string {
  return p.stages
    .map((d, i) => `<span class="chip${p.current === i + 1 ? " on" : ""}" style="--led:var(--led-${i + 1})"><i></i>${d}</span>`)
    .join("");
}

/** Right-hand side: the hotkey on a switch, "Stage n of m" and the profile on a DPI-button press. */
function sideHtml(p: PopupPayload): string {
  if (p.kind === "applied" && p.detail) {
    return `<span class="keys">${p.detail.split("+").map((k) => `<kbd>${escapeHtml(k)}</kbd>`).join("")}</span>`;
  }
  if (p.kind === "stage" && p.stages.length && p.current) {
    const profile = p.detail ? `<span class="side-sub">${escapeHtml(p.detail)}</span>` : "";
    return `<span class="side"><span class="side-main" style="--led:var(--led-${p.current})"><i></i>Stage ${p.current} of ${p.stages.length}</span>${profile}</span>`;
  }
  return "";
}

function render(p: PopupPayload): void {
  const chips = chipsHtml(p);
  const body =
    p.kind === "error" || (!chips && p.detail)
      ? `<div class="detail">${escapeHtml(p.detail)}</div>`
      : chips
        ? `<div class="stages">${chips}</div>`
        : "";
  card.style.setProperty("--color", p.kind === "error" ? ERROR_COLOR : p.color);
  card.innerHTML = `
    <span class="bar"></span>
    <span class="mark"><svg viewBox="0 0 24 24">${iconPaths(MARK[p.kind])}</svg></span>
    <div class="text"><div class="title">${escapeHtml(p.title)}</div>${body}</div>${sideHtml(p)}`;
  card.classList.remove("show");
  void card.offsetWidth; // restart the animation for back-to-back switches
  card.classList.add("show");
}

void listen<PopupPayload>(POPUP_EVENT, (e) => render(e.payload));
