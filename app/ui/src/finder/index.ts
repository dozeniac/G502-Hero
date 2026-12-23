// The DPI finder: asks what the mouse is used for, runs the tests and turns the results into
// profiles. Loaded when it is first opened; each test is loaded when it is first run.
import "../../styles/finder.scss";
import { api } from "../api";
import { $, closest } from "../dom";
import { escapeHtml } from "../hotkey";
import { icon } from "../icons";
import { freeHotkey, savedProfile, ui, uniqueName } from "../state";
import type { Aim, Snapshot, TurnUpdate } from "../types";
import {
  bestTwo, dpiForGame, GAME_SPEEDS, isOff, nearest, rounds, shuffled, SIGHTS_SHARES, stagesAround, summarize,
  WORK_SPEEDS, type Summary, type Tested, type Trial,
} from "./analysis";
import { Arena, Stopped, type Test } from "./arena";
import { GAMES, type Game } from "./games";

const WARMUP_TARGETS = 3;
const PRACTICE_TARGETS = 6;
const MAX_NAME = 32;

export interface Host {
  toast(text: string, kind?: "ok" | "error"): void;
  showProfile(snap: Snapshot, name: string): void;
}

/** What the mouse will be used for; becomes one profile. */
interface Use {
  id: string;
  kind: "work" | "general" | "game" | "other";
  title: string;
  about: string;
  on: boolean;
  game?: Game;
  /** In-game sensitivity as typed. */
  sensitivity: string;
  /** Counts for one full turn, if measured. */
  turn: number | null;
}

interface Result {
  use: Use;
  name: string;
  stages: number[];
  /** 1-based stage of the best speed. */
  best: number;
  aim: number | null;
  /** The mouse has no DPI near the best speed for aiming. */
  aimOff: boolean;
  /** The mouse has no DPI near the best speed: how many times faster the game should turn. */
  gameFactor: number | null;
}

const blank = { on: false, sensitivity: "", turn: null };

function defaultUses(): Use[] {
  return [
    { ...blank, id: "work", kind: "work", title: "Work", about: "Desktop, browser and everything with a normal pointer.", on: true },
    { ...blank, id: "general", kind: "general", title: "First-person games", about: "Not for one game in particular." },
    ...GAMES.map((game): Use => ({ ...blank, id: game.name, kind: "game", title: game.name, about: "", game })),
    { ...blank, id: "other", kind: "other", title: "Another game", about: "" },
  ];
}

let host: Host;
let root: HTMLElement | null = null;
let step: "uses" | "games" | "results" = "uses";
let uses = defaultUses();
let sights = false;
let otherName = "";
let results: Result[] = [];
let acceleration = false;
/** Id of the use a full turn is being measured for. */
let measuring: string | null = null;
let turnStatus = "";

export function connect(h: Host): void {
  host = h;
}

/** Draws the current step. Does nothing if it is already on screen, so typing is not lost. */
export function render(content: HTMLElement): void {
  if (root?.isConnected) return;
  root = document.createElement("div");
  root.className = "view finder";
  content.replaceChildren(root);
  root.addEventListener("click", onClick);
  root.addEventListener("input", onInput);
  draw();
  void api.finderPointerAcceleration().then((on) => {
    acceleration = on;
    if (step === "uses") draw();
  });
}

/** Another page was opened. */
export function leave(): void {
  if (measuring) void measure(null);
}

// ---------- steps ----------

function draw(): void {
  if (!root) return;
  root.innerHTML = step === "uses" ? usesHtml() : step === "games" ? gamesHtml() : resultsHtml();
}

function go(next: typeof step): void {
  step = next;
  draw();
  root?.parentElement?.scrollTo(0, 0);
}

const chosen = () => uses.filter((u) => u.on);
const isShooter = (u: Use) => u.kind !== "work";
const needsSetup = () => chosen().filter((u) => u.kind === "game" || u.kind === "other");
const titleOf = (u: Use) => (u.kind === "other" ? otherName.trim() || u.title : u.title);

const switchHtml = (id: string, on: boolean, label: string) =>
  `<button class="toggle" role="switch" aria-checked="${on}" aria-label="${escapeHtml(label)}" data-toggle="${escapeHtml(id)}"></button>`;

function minutes(): number {
  const games = chosen().some(isShooter);
  return (chosen().some((u) => u.kind === "work") ? 4 : 0) + (games ? 4 : 0) + (games && sights ? 2 : 0);
}

function usesHtml(): string {
  const [work, general, ...games] = uses;
  const row = (u: Use) => `
    <div class="row">
      <div class="row-text"><div class="row-title">${u.title}</div><div class="row-desc">${u.about}</div></div>
      ${switchHtml(u.id, u.on, u.title)}
    </div>`;
  const chips = games
    .map((u) => `<button class="finder-chip" data-toggle="${escapeHtml(u.id)}" aria-pressed="${u.on}">${u.title}</button>`)
    .join("");
  return `
    <div>
      <h1 class="view-title">Find my DPI</h1>
      <p class="finder-intro">Click and shoot targets at different speeds without knowing which is which. You get a profile for
        each thing you use the mouse for, with your best speed and one slower and one faster.</p>
    </div>
    <section class="card">
      <div class="card-head"><div><h2>What do you use the mouse for?</h2></div></div>
      ${row(work)}${row(general)}
      <div class="row">
        <div class="row-text"><div class="row-title">Certain games</div>
          <div class="row-desc">Matched to the sensitivity you play with. One shooting test covers all games.</div>
          <div class="finder-chips">${chips}</div></div>
      </div>
      <div class="row">
        <div class="row-text"><div class="row-title">Also test aiming down sights</div>
          <div class="row-desc">Adds a speed for while you hold the right mouse button. Leave it off if the game slows the mouse
            itself when you aim, as many do.</div></div>
        ${switchHtml("sights", sights, "Also test aiming down sights")}
      </div>
      ${
        acceleration
          ? `<div class="field-note">${icon("info", "icon-sm")}<span>“Enhance pointer precision” is on in Windows. It makes the pointer
              speed depend on how fast you move, which makes the work test less exact. You can turn it off in Windows' mouse settings.</span></div>`
          : ""
      }
    </section>
    <div class="finder-foot">
      <span>${chosen().length ? `About ${minutes()} minutes. You can pause between rounds.` : "Choose at least one."}</span>
      <button class="btn btn-primary" data-go="next" ${chosen().length ? "" : "disabled"}>${needsSetup().length ? "Next" : "Start testing"}</button>
    </div>`;
}

function gamesHtml(): string {
  const cards = needsSetup().map((u) => {
    const id = escapeHtml(u.id);
    const active = measuring === u.id;
    const name =
      u.kind === "other"
        ? `<div class="row"><div class="row-text"><div class="row-title">Name of the game</div></div>
             <input class="input" data-field="name" maxlength="${MAX_NAME}" value="${escapeHtml(otherName)}" aria-label="Name of the game"></div>`
        : "";
    const typed =
      u.kind === "game"
        ? `<div class="row"><div class="row-text"><div class="row-title">Your sensitivity in the game</div>
             <div class="row-desc">The number from the game's mouse settings.</div></div>
             <input class="input finder-number" data-field="${id}" inputmode="decimal" value="${escapeHtml(u.sensitivity)}" aria-label="Sensitivity in ${id}"></div>`
        : "";
    const status = active ? turnStatus : u.turn ? "Measured. You can measure again if you turned too far or not far enough." : "";
    return `
      <section class="card">
        <div class="card-head"><div><h2>${escapeHtml(titleOf(u))}</h2></div></div>
        ${name}${typed}
        <div class="row"><div class="row-text"><div class="row-title">${typed ? "Or measure it" : "Measure how fast you turn"}</div>
          <div class="row-desc">In the game, look at something, press <kbd>F8</kbd>, turn around once until you look at it again, and
            press <kbd>F8</kbd>. Don't aim down sights while you turn.</div>
          ${status ? `<div class="finder-status">${u.turn && !active ? icon("check", "icon-sm") : ""}${status}</div>` : ""}</div>
          <button class="btn btn-outline" data-measure="${id}">${active ? "Cancel" : u.turn ? "Measure again" : "Measure"}</button></div>
      </section>`;
  });
  return `
    <h1 class="view-title">Your games</h1>
    ${cards.join("")}
    <div class="finder-foot"><span></span>
      <button class="btn btn-ghost" data-go="uses">Back</button>
      <button class="btn btn-primary" data-go="test" ${ready() ? "" : "disabled"}>Start testing</button></div>`;
}

function resultsHtml(): string {
  const cards = results.map((r, i) => {
    const labels = r.stages.map((dpi, n) => {
      const label = n + 1 === r.best ? "Best" : n + 1 < r.best ? "Slower" : "Faster";
      return `<div class="fact ${n + 1 === r.best ? "finder-best" : ""}"><div class="fact-label">${label}</div><div class="fact-value">${dpi} DPI</div></div>`;
    });
    if (r.aim) labels.push(`<div class="fact"><div class="fact-label">Holding right click</div><div class="fact-value">${r.aim} DPI</div></div>`);
    const notes: string[] = [];
    if (r.use.kind === "general")
      notes.push("Games differ in how fast they turn. If this feels wrong in one, change that game's own sensitivity once, or run the test for that game.");
    if (r.gameFactor)
      notes.push(
        `Your mouse has no DPI close to your best speed in this game. Set the game's sensitivity ${
          r.gameFactor > 1 ? `${format(r.gameFactor)} times higher` : `to ${format(r.gameFactor)} of what it is`
        } and run the test again.`,
      );
    if (r.aimOff) notes.push(`Your mouse has no DPI close to your best speed for aiming. ${r.aim} DPI is the nearest it has.`);
    return `
      <section class="card">
        <div class="finder-name"><input class="input" data-result="${i}" maxlength="${MAX_NAME}" value="${escapeHtml(r.name)}" aria-label="Profile name">
          <span class="row-desc" data-replaces="${i}">${replacesText(r.name)}</span></div>
        <div class="finder-facts">${labels.join("")}</div>
        ${notes.map((n) => `<p class="hint">${n}</p>`).join("")}
      </section>`;
  });
  const first = results[0]?.name ?? "";
  return `
    <div><h1 class="view-title">Your profiles</h1>
      <p class="finder-intro">The best speed is a good starting point, not an exact answer: scores change a little from day to day.
        Give it a few days, and use the slower or faster one if it feels off.</p></div>
    ${cards.join("")}
    <div class="finder-foot">
      <button class="btn btn-ghost" data-go="again">Start over</button><span></span>
      <button class="btn btn-outline" data-go="save">Save</button>
      <button class="btn btn-primary" data-go="apply">Save and use ${escapeHtml(first)}</button></div>`;
}

const replacesText = (name: string) => (savedProfile(name.trim()) ? "Replaces the stages of your profile with this name." : "");
const format = (n: number) => String(Number(n.toPrecision(2)));

// ---------- input ----------

function onClick(e: Event): void {
  const toggle = closest(e.target, "[data-toggle]")?.dataset.toggle;
  const target = closest(e.target, "[data-go]")?.dataset.go;
  const turn = closest(e.target, "[data-measure]")?.dataset.measure;
  if (toggle === "sights") {
    sights = !sights;
    draw();
  } else if (toggle) {
    const use = uses.find((u) => u.id === toggle);
    if (use) use.on = !use.on;
    draw();
  } else if (turn) void measure(measuring === turn ? null : turn);
  else if (target === "next") {
    if (needsSetup().length) go("games");
    else void test();
  } else if (target === "uses") {
    leave();
    go("uses");
  } else if (target === "test") {
    leave();
    void test();
  } else if (target === "again") {
    results = [];
    go("uses");
  } else if (target === "save") void save(false);
  else if (target === "apply") void save(true);
}

function onInput(e: Event): void {
  const field = e.target;
  if (!(field instanceof HTMLInputElement) || !root) return;
  if (field.dataset.result) {
    const i = Number(field.dataset.result);
    results[i].name = field.value;
    $(root, `[data-replaces="${i}"]`).textContent = replacesText(field.value);
    if (i === 0) $(root, '[data-go="apply"]').textContent = `Save and use ${field.value.trim()}`;
    return;
  }
  if (field.dataset.field === "name") otherName = field.value;
  else {
    const use = uses.find((u) => u.id === field.dataset.field);
    if (use) {
      use.sensitivity = field.value;
      use.turn = null;
    }
  }
  $<HTMLButtonElement>(root, '[data-go="test"]').disabled = !ready();
}

/** Degrees the view turns per count in the game, or null while that is not known. */
function degreesIn(use: Use): number | null {
  if (use.turn) return 360 / use.turn;
  const typed = Number(use.sensitivity.trim().replace(",", "."));
  return use.game && typed > 0 && Number.isFinite(typed) ? typed * use.game.yaw : null;
}

const ready = () => needsSetup().every((u) => degreesIn(u) !== null);

let listeningForTurns = false;

/** Waits for the user to turn around in the game, or stops waiting. */
async function measure(id: string | null): Promise<void> {
  measuring = id;
  turnStatus = "Waiting for F8 in the game…";
  if (step === "games") draw();
  try {
    if (!listeningForTurns) {
      listeningForTurns = true;
      await api.onTurn(onTurn);
      await api.onFinderStopped(() => {
        measuring = null;
        if (step === "games") draw();
      });
    }
    await api.finderListenForTurn(id !== null);
  } catch (e) {
    measuring = null;
    if (step === "games") draw();
    host.toast(String(e), "error");
  }
}

function onTurn(update: TurnUpdate): void {
  const use = uses.find((u) => u.id === measuring);
  if (!use) return;
  if (update.state === "done") {
    use.turn = update.counts;
    use.sensitivity = "";
    void measure(null);
    return;
  }
  turnStatus = update.state === "started" ? "Turn around once, then press F8 again." : "That was not a full turn. Press F8 to try again.";
  draw();
}

// ---------- testing ----------

async function test(): Promise<void> {
  if (!ui.snap.receiver.connected) return host.toast("Plug in the mouse first.", "error");
  const work = chosen().find((u) => u.kind === "work");
  const shooters = chosen().filter(isShooter);
  const found: Result[] = [];
  const valid = ui.snap.valid_dpis;
  const arena = new Arena();
  try {
    await arena.open();
    if (work) {
      const { createPointTest } = await import("./pointTest");
      const speed = await findSpeed(arena, createPointTest(), WORK_SPEEDS, "Work", "Click the dots, and drag each square into its dashed frame. Be quick, but hit them.");
      found.push(result(work, speed, null, null));
    }
    if (shooters.length) {
      const { createShootTest } = await import("./shootTest");
      const speed = await findSpeed(arena, createShootTest(false), GAME_SPEEDS, "Shooting", "Turn to each target and click to shoot it. An arrow shows where to turn. Be quick, but hit them.");
      // Kept even if the user stops during the next test.
      const add = (aim: number | null) => shooters.map((u) => result(u, speed, degreesIn(u), aim));
      const before = [...found];
      found.push(...add(null));
      if (sights) {
        const shares = SIGHTS_SHARES.map((share) => share * speed);
        const aim = await findSpeed(arena, createShootTest(true), shares, "Aiming down sights", "The same again, zoomed in. You don't need to hold the right button here.");
        found.splice(0, found.length, ...before, ...add(aim));
      }
    }
  } catch (e) {
    if (!(e instanceof Stopped)) host.toast(String(e), "error");
    else if (e.message) host.toast(e.message, "error");
  } finally {
    await arena.close();
  }
  if (!found.length) return draw();
  results = found;
  go("results");

  function result(use: Use, speed: number, degrees: number | null, aim: number | null): Result {
    const dpi = (value: number) => (degrees ? dpiForGame(value, degrees) : value);
    const { dpis, best, off } = stagesAround(dpi(speed), valid);
    const aimDpi = aim ? nearest(valid, dpi(aim)) : null;
    const title = use.kind === "general" ? "Shooter" : titleOf(use);
    return {
      use,
      name: uniqueName(title),
      stages: dpis,
      best,
      aim: aimDpi,
      aimOff: aimDpi !== null && isOff(aimDpi, dpi(aim ?? 0)),
      gameFactor: off ? dpi(speed) / dpis[best - 1] : null,
    };
  }
}

/** Runs one test at every speed and lets the user settle on one. */
async function findSpeed(arena: Arena, task: Test, speeds: readonly number[], name: string, text: string): Promise<number> {
  const all = Array.from({ length: task.targets }, (_, i) => i);
  const some = (n: number) => shuffled(all).slice(0, n);
  const dpiFor = (speed: number) => nearest(ui.snap.valid_dpis, speed);
  const round = (speed: number, title: string, about: string): Promise<Trial[]> =>
    arena.run(task, { speed, dpi: dpiFor(speed), title, text: about, order: shuffled(all), warmup: some(WARMUP_TARGETS) });

  // The shooting test can make any speed out of the nearest DPI; the pointer cannot.
  const possible = (speed: number) => (task.locked ? speed : dpiFor(speed));
  const middle = speeds[Math.floor(speeds.length / 2)];
  await arena.run(task, { speed: middle, dpi: dpiFor(middle), title: name, text: `${text} First a short practice round. Press Esc to pause.`, order: [], warmup: some(PRACTICE_TARGETS) });

  const tested: Tested[] = speeds.map((speed) => ({ speed: possible(speed), trials: [] }));
  const order = rounds(tested.map((t) => t.speed));
  for (const [i, speed] of order.entries()) {
    const trials = await round(speed, `Round ${i + 1} of ${order.length}`, "The speed is different each time. Take a break here if you need one.");
    tested.find((t) => t.speed === speed)?.trials.push(...trials);
  }
  return choose(arena, bestTwo(tested.map(summarize)), (speed, title) => round(speed, title, "Try it for a moment. This round is not scored."));
}

type Choice = "slow" | "fast" | "average" | "try-slow" | "try-fast";

async function choose(arena: Arena, [slow, fast]: [Summary, Summary], practise: (speed: number, title: string) => Promise<unknown>): Promise<number> {
  const row = (title: string, id: "slow" | "fast", s: Summary) => `
    <tr><th>${title}</th><td>${Math.round(s.accuracy * 100)}%</td><td>${(s.ms / 1000).toFixed(2)} s</td>
      <td><button class="btn btn-ghost" data-id="try-${id}">Try it</button><button class="btn btn-outline" data-id="${id}">Use it</button></td></tr>`;
  const html = `
    <p>Try both and choose the one that feels better, or take the average of the two.</p>
    <table><tr><th></th><th>Hit first time</th><th>Time per target</th><th></th></tr>
      ${row("Slower", "slow", slow)}${row("Faster", "fast", fast)}</table>`;
  for (;;) {
    const answer = await arena.menu<Choice>("Your two best speeds", html, [["average", "Use the average"]]);
    if (answer === "try-slow") await practise(slow.speed, "The slower speed");
    else if (answer === "try-fast") await practise(fast.speed, "The faster speed");
    else return answer === "slow" ? slow.speed : answer === "fast" ? fast.speed : (slow.speed + fast.speed) / 2;
  }
}

// ---------- saving ----------

async function save(use: boolean): Promise<void> {
  const names = results.map((r) => r.name.trim());
  if (names.some((n) => !n)) return host.toast("Give each profile a name.", "error");
  if (new Set(names.map((n) => n.toLowerCase())).size < names.length) return host.toast("Give each profile its own name.", "error");
  try {
    for (const [i, r] of results.entries()) {
      const old = savedProfile(names[i]);
      const aim: Aim | null = r.aim ? { dpi: r.aim, button: old?.aim?.button ?? "right" } : (old?.aim ?? null);
      const hotkey = old ? old.hotkey : freeHotkey() || null;
      ui.snap = await api.saveProfile(old?.name ?? null, names[i], r.stages, hotkey, aim);
    }
    if (use) ui.snap = await api.applyProfile(names[0], results[0].best);
    results = [];
    step = "uses";
    uses = defaultUses();
    host.toast(use ? `${names[0]} is on the mouse.` : names.length > 1 ? "Profiles saved." : `Saved ${names[0]}.`);
    host.showProfile(ui.snap, names[0]);
  } catch (e) {
    host.toast(String(e), "error");
  }
}
