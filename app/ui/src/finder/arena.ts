// The full-screen area both tests run in: rounds, timing, pausing and the text between rounds.
// A test only places targets, draws them and says when one was hit or missed.
import { api } from "../api";
import { $, closest } from "../dom";
import { escapeHtml } from "../hotkey";
import type { Trial } from "./analysis";

/** A target that takes longer than this counts as not hit, so nobody gets stuck. */
const TIMEOUT_MS = 6000;
/** Movement needed before the browser's numbers are compared with the sensor's. */
const CALIBRATE_COUNTS = 400;
/** How long the mouse must be still for that, so both have seen the same movement. */
const STILL_MS = 80;
/** A panel ignores clicks for this long, as a last shot may land on a button that just appeared. */
const PANEL_DELAY_MS = 400;

export interface Palette {
  background: string;
  line: string;
  text: string;
  target: string;
}

export interface Test {
  /** Hides the pointer and reads the mouse's own movement, as first-person games do. */
  readonly locked: boolean;
  /** How many different targets there are. A round shows each once. */
  readonly targets: number;
  /** Starts a round. `speed` is the one being tested, `dpi` what the mouse is set to for it. */
  begin(speed: number, dpi: number): void;
  /** Puts up target number `index` and returns how hard it is, in bits. */
  place(index: number, width: number, height: number): number;
  /** The mouse moved: by dx, dy counts for a locked test, to x, y for the other. */
  move(dx: number, dy: number, x: number, y: number): void;
  press(x: number, y: number): Outcome;
  release(x: number, y: number): Outcome;
  draw(g: CanvasRenderingContext2D, width: number, height: number, colors: Palette, seconds: number): void;
}

export type Outcome = "hit" | "miss" | null;

export interface Round {
  speed: number;
  dpi: number;
  title: string;
  text: string;
  /** Order of the targets that count. */
  order: number[];
  /** Targets before those, to get used to the speed. */
  warmup: number[];
}

/** The user stopped, or the mouse went away (then `message` says so). */
export class Stopped extends Error {}

export class Arena {
  private readonly root = document.createElement("div");
  private readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly panel: HTMLElement;
  private readonly count: HTMLElement;
  private readonly cleanup = new AbortController();
  /** Set while a round runs; ends it early. */
  private interrupt: (() => void) | null = null;
  /** Set while a panel waits for a click; gives up on it. */
  private dismiss: (() => void) | null = null;
  /** The app ended the test because the window was closed. */
  private stopped = false;
  private unlisten: (() => void) | null = null;
  /** Counts per unit of the browser's movement. 1 unless the browser scales it. */
  private scale = 1;
  private seen = { x: 0, y: 0 };
  private calibrated = false;

  constructor() {
    this.root.className = "arena";
    this.root.innerHTML = `<canvas></canvas><div class="arena-count"></div><div class="arena-panel" role="dialog"></div>`;
    this.canvas = $<HTMLCanvasElement>(this.root, "canvas");
    this.panel = $(this.root, ".arena-panel");
    this.count = $(this.root, ".arena-count");
    const g = this.canvas.getContext("2d");
    if (!g) throw new Error("This window cannot draw the tests.");
    this.g = g;
  }

  async open(): Promise<void> {
    document.body.append(this.root);
    const signal = this.cleanup.signal;
    window.addEventListener("blur", () => this.interrupt?.(), { signal });
    window.addEventListener("keydown", (e) => e.key === "Escape" && this.interrupt?.(), { signal });
    document.addEventListener("pointerlockchange", () => !document.pointerLockElement && this.interrupt?.(), { signal });
    this.unlisten = await api.onFinderStopped(() => {
      this.stopped = true;
      this.dismiss?.();
      this.interrupt?.();
    });
    await api.finderBegin();
  }

  async close(): Promise<void> {
    this.cleanup.abort();
    this.unlisten?.();
    if (document.pointerLockElement) document.exitPointerLock();
    this.root.remove();
    await api.finderEnd();
  }

  /** Runs one round. Interrupted rounds start over, so a pause never counts as a slow target. */
  async run(test: Test, round: Round): Promise<Trial[]> {
    let { title, text } = round;
    for (;;) {
      await this.menu(title, `<p>${escapeHtml(text)}</p>`, [["go", "Start"]]);
      if (test.locked && !(await this.lock())) {
        title = "The mouse could not be captured";
        text = "Wait a second, then try again.";
        continue;
      }
      try {
        await api.finderTryDpi(round.dpi);
      } catch (e) {
        throw new Stopped(this.stopped ? "" : String(e));
      }
      const trials = await this.play(test, round);
      if (trials) return trials;
      title = "Paused";
      text = "This round starts over when you continue.";
    }
  }

  /**
   * Shows text and buttons, the last one highlighted, and returns the id of the one clicked. The
   * HTML may have more buttons with a `data-id`.
   * Rejects with Stopped if the user stops testing.
   */
  menu<Id extends string>(title: string, html: string, buttons: ReadonlyArray<readonly [Id, string]>): Promise<Id> {
    if (this.stopped) return Promise.reject(new Stopped());
    if (document.pointerLockElement) document.exitPointerLock();
    this.count.textContent = "";
    this.g.clearRect(0, 0, innerWidth, innerHeight);
    this.panel.hidden = false;
    const last = buttons.length - 1;
    this.panel.innerHTML = `
      <h2>${escapeHtml(title)}</h2>${html}
      <div class="arena-buttons"><button class="btn btn-ghost" data-stop>Stop testing</button>
        ${buttons.map(([id, label], i) => `<button class="btn ${i === last ? "btn-primary" : "btn-outline"}" data-id="${id}">${label}</button>`).join("")}</div>`;
    const shown = performance.now();
    return new Promise((resolve, reject) => {
      this.dismiss = () => reject(new Stopped());
      this.panel.onclick = (e) => {
        const button = closest(e.target, "button");
        if (!button || performance.now() - shown < PANEL_DELAY_MS) return;
        this.panel.onclick = null;
        this.dismiss = null;
        this.panel.hidden = true;
        if (button.dataset.id) resolve(button.dataset.id as Id);
        else reject(new Stopped());
      };
    });
  }

  private async lock(): Promise<boolean> {
    try {
      // Raw movement: Windows' pointer speed and acceleration do not apply, like in most games.
      await this.canvas.requestPointerLock({ unadjustedMovement: true });
    } catch {
      try {
        await this.canvas.requestPointerLock();
      } catch {
        return false;
      }
    }
    return true;
  }

  /** Null if it was interrupted. */
  private play(test: Test, round: Round): Promise<Trial[] | null> {
    const sequence = [...round.warmup, ...round.order];
    if (this.stopped || (test.locked && !document.pointerLockElement)) return Promise.resolve(null);
    const colors = this.palette();
    const trials: Trial[] = [];
    const ended = new AbortController();
    const { signal } = ended;
    let index = 0;
    let trial: Trial = { bits: 0, ms: 0, misses: 0, hit: false };
    let started = 0;
    let flash = 0;
    let frame = 0;
    this.base = null;
    this.resize();
    test.begin(round.speed, round.dpi);

    return new Promise((resolve) => {
      const finish = (result: Trial[] | null) => {
        ended.abort();
        cancelAnimationFrame(frame);
        this.interrupt = null;
        resolve(result);
      };
      const next = () => {
        if (index === sequence.length) return finish(trials);
        trial = { bits: test.place(sequence[index], innerWidth, innerHeight), ms: 0, misses: 0, hit: false };
        started = performance.now();
        this.count.textContent =
          index < round.warmup.length ? "Warming up" : `${index - round.warmup.length + 1} of ${round.order.length}`;
      };
      const end = (now: number, hit: boolean) => {
        trial.ms = now - started;
        trial.hit = hit;
        if (index >= round.warmup.length) trials.push(trial);
        index++;
        next();
      };
      const judge = (outcome: Outcome) => {
        if (outcome === "hit") end(performance.now(), true);
        else if (outcome === "miss") {
          trial.misses++;
          flash = performance.now();
        }
      };
      this.interrupt = () => finish(null);

      this.canvas.addEventListener("mousemove", (e) => {
        // Only while warming up, so the speed never changes in the part that counts.
        if (test.locked && index < round.warmup.length) this.calibrate(e.movementX, e.movementY, signal);
        test.move(e.movementX * this.scale, e.movementY * this.scale, e.clientX, e.clientY);
      }, { signal });
      this.canvas.addEventListener("mousedown", (e) => e.button === 0 && judge(test.press(e.clientX, e.clientY)), { signal });
      window.addEventListener("mouseup", (e) => e.button === 0 && judge(test.release(e.clientX, e.clientY)), { signal });
      window.addEventListener("resize", () => this.resize(), { signal });

      const draw = (now: number) => {
        frame = requestAnimationFrame(draw);
        if (now - started > TIMEOUT_MS) end(now, false);
        if (signal.aborted) return;
        test.draw(this.g, innerWidth, innerHeight, colors, (now - started) / 1000);
        if (now - flash < 120) {
          this.g.strokeStyle = colors.text;
          this.g.lineWidth = 6;
          this.g.strokeRect(3, 3, innerWidth - 6, innerHeight - 6);
        }
      };
      next();
      frame = requestAnimationFrame(draw);
    });
  }

  private stillTimer = 0;

  /** What the app had counted when `seen` was last at zero. */
  private base: [number, number] | null = null;

  /**
   * Browsers may report movement in screen pixels instead of the mouse's counts. The app counts
   * the real ones, so compare the two once the mouse has moved enough and stands still.
   */
  private calibrate(dx: number, dy: number, signal: AbortSignal): void {
    if (this.calibrated) return;
    this.seen.x += dx;
    this.seen.y += dy;
    clearTimeout(this.stillTimer);
    this.stillTimer = window.setTimeout(async () => {
      const { x, y } = this.seen;
      const now = await api.finderCounts();
      if (!now) {
        this.calibrated = true;
        return;
      }
      if (this.calibrated || signal.aborted || this.seen.x !== x || this.seen.y !== y) return;
      if (!this.base) {
        this.base = now;
        this.seen = { x: 0, y: 0 };
        return;
      }
      const counted = [now[0] - this.base[0], now[1] - this.base[1]];
      const [real, reported] = Math.abs(x) > Math.abs(y) ? [counted[0], x] : [counted[1], y];
      if (Math.abs(real) < CALIBRATE_COUNTS) return;
      this.calibrated = true;
      const ratio = real / reported;
      if (Number.isFinite(ratio) && ratio > 0.2 && ratio < 5 && Math.abs(ratio - 1) > 0.03) this.scale = ratio;
    }, STILL_MS);
  }

  private resize(): void {
    const ratio = devicePixelRatio;
    this.canvas.width = Math.round(innerWidth * ratio);
    this.canvas.height = Math.round(innerHeight * ratio);
    this.g.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  private palette(): Palette {
    const style = getComputedStyle(document.documentElement);
    const value = (name: string) => style.getPropertyValue(name).trim();
    return {
      background: value("--bg"),
      line: value("--border-strong"),
      text: value("--text"),
      target: value("--accent"),
    };
  }
}
