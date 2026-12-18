// Popup window: renders whatever popup.rs sends and replays the fade animation.
import { escapeHtml } from "./hotkey.js";

const { listen } = window.__TAURI__.event;
const card = document.getElementById("card");
const MOUSE = '<rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 6v4"/>';
const ALERT = '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>';
const ERROR_COLOR = "#f0524f";

function render(p) {
  const color = p.kind === "error" ? ERROR_COLOR : p.color;
  const body =
    p.kind === "error"
      ? `<div class="detail">${escapeHtml(p.detail)}</div>`
      : `<div class="stages">${p.stages.map((d, i) => `<span class="chip" style="--led:var(--led-${i + 1})"><i></i>${d}</span>`).join("")}</div>`;
  const keys = p.kind !== "error" && p.detail ? `<span class="keys">${p.detail.split("+").map((k) => `<kbd>${escapeHtml(k)}</kbd>`).join("")}</span>` : "";
  card.style.setProperty("--color", color);
  card.innerHTML = `
    <span class="bar"></span>
    <span class="mark"><svg viewBox="0 0 24 24">${p.kind === "error" ? ALERT : MOUSE}</svg></span>
    <div class="text"><div class="title">${escapeHtml(p.title)}</div>${body}</div>${keys}`;
  card.classList.remove("show");
  void card.offsetWidth; // restart the animation for back-to-back switches
  card.classList.add("show");
}

listen("popup", (e) => render(e.payload));
