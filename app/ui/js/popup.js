// Popup window: renders whatever popup.rs sends and replays the fade animation.
import { escapeHtml } from "./hotkey.js";

const { listen } = window.__TAURI__.event;
const card = document.getElementById("card");
const GAUGE = '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>';
const MOUSE = '<rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 6v4"/>';
const ALERT = '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>';
const ERROR_COLOR = "#f0524f";

function render(p) {
  const color = p.kind === "error" ? ERROR_COLOR : p.color;
  const chips = p.stages
    .map((d, i) => {
      const on = p.current === i + 1 ? " on" : "";
      return `<span class="chip${on}" style="--led:var(--led-${i + 1})"><i></i>${d}</span>`;
    })
    .join("");
  const body =
    p.kind === "error"
      ? `<div class="detail">${escapeHtml(p.detail)}</div>`
      : chips
        ? `<div class="stages">${chips}</div>`
        : "";
  let side = "";
  if (p.kind === "applied" && p.detail) {
    side = `<span class="keys">${p.detail.split("+").map((k) => `<kbd>${escapeHtml(k)}</kbd>`).join("")}</span>`;
  } else if (p.kind === "stage" && p.stages.length) {
    // DPI button: which stage, and of which profile.
    const of = ` of ${p.stages.length}`;
    const profile = p.detail ? `<span class="side-sub">${escapeHtml(p.detail)}</span>` : "";
    side = `<span class="side"><span class="side-main" style="--led:var(--led-${p.current})"><i></i>Stage ${p.current}${of}</span>${profile}</span>`;
  }
  card.style.setProperty("--color", color);
  card.innerHTML = `
    <span class="bar"></span>
    <span class="mark"><svg viewBox="0 0 24 24">${p.kind === "error" ? ALERT : p.kind === "stage" ? GAUGE : MOUSE}</svg></span>
    <div class="text"><div class="title">${escapeHtml(p.title)}</div>${body}</div>${side}`;
  card.classList.remove("show");
  void card.offsetWidth; // restart the animation for back-to-back switches
  card.classList.add("show");
}

listen("popup", (e) => render(e.payload));
