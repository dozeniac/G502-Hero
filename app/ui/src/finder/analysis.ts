// The maths of the DPI finder: which speeds to test, how well each one went and what that means
// for a profile. No DOM in here, so `npm test` can run it.
//
// Speeds are compared as DPI values. In a first-person game the DPI alone says little, because
// the game multiplies it by its own sensitivity, so the shooting test uses "reference DPI": the
// DPI that gives the same turning speed in a game that turns REFERENCE_DEGREES per count.

/** One target: how hard it was and how it went. */
export interface Trial {
  /** Fitts' index of difficulty in bits: further away and smaller is harder. */
  bits: number;
  ms: number;
  /** Clicks that missed before the hit. */
  misses: number;
  /** False if time ran out. */
  hit: boolean;
}

export interface Tested {
  speed: number;
  trials: Trial[];
}

export interface Summary {
  speed: number;
  /** Bits per second; higher is better. */
  score: number;
  /** Share of targets hit with the first click, 0 to 1. */
  accuracy: number;
  /** Average time per target. */
  ms: number;
}

/** Degrees the view turns per count: a common in-game sensitivity (2 in Counter-Strike). */
export const REFERENCE_DEGREES = 0.044;

/** Time added for a missed click, so fast but careless speeds do not win. */
const MISS_PENALTY_MS = 250;

/**
 * The speeds each test tries, slowest first. The steps are about 1.4 to 1.5 times, wide enough to
 * feel different. For games they cover about 17 to 100 cm of mouse movement for a full turn.
 */
export const WORK_SPEEDS: readonly number[] = [600, 900, 1350, 2000, 3000, 4500];
export const GAME_SPEEDS: readonly number[] = [210, 300, 430, 615, 880, 1260];
/** Aiming down sights, as a share of the normal speed. */
export const SIGHTS_SHARES: readonly number[] = [0.35, 0.5, 0.7, 1];

/** The slower and faster stage around the best speed. */
const SLOWER = 0.75;
const FASTER = 1.25;
/** A DPI further than this from the wanted one feels different enough to mention. */
const NOTICEABLE = 0.1;

export function bits(distance: number, width: number): number {
  return Math.log2(distance / width + 1);
}

export function summarize({ speed, trials }: Tested): Summary {
  const sum = (value: (t: Trial) => number) => trials.reduce((total, t) => total + value(t), 0);
  const ms = sum((t) => t.ms);
  return {
    speed,
    score: (1000 * sum((t) => (t.hit ? t.bits : 0))) / (ms + MISS_PENALTY_MS * sum((t) => t.misses)),
    accuracy: sum((t) => (t.hit && !t.misses ? 1 : 0)) / trials.length,
    ms: ms / trials.length,
  };
}

/**
 * Least-squares parabola through the scores over log2(speed), as a function of speed. Single
 * scores are noisy; the curve uses all of them. Null if they do not form a hill.
 */
function hill(results: readonly Summary[]): ((speed: number) => number) | null {
  if (results.length < 4) return null;
  const middle = results.reduce((sum, r) => sum + Math.log2(r.speed), 0) / results.length;
  const s = [0, 0, 0, 0, 0];
  const t = [0, 0, 0];
  for (const r of results) {
    const x = Math.log2(r.speed) - middle;
    for (let p = 0; p < s.length; p++) s[p] += x ** p;
    for (let p = 0; p < t.length; p++) t[p] += r.score * x ** p;
  }
  // Cramer's rule for the normal equations.
  const det = (m: number[]) =>
    m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  const d = det([s[0], s[1], s[2], s[1], s[2], s[3], s[2], s[3], s[4]]);
  const c = det([t[0], s[1], s[2], t[1], s[2], s[3], t[2], s[3], s[4]]) / d;
  const b = det([s[0], t[0], s[2], s[1], t[1], s[3], s[2], t[2], s[4]]) / d;
  const a = det([s[0], s[1], t[0], s[1], s[2], t[1], s[2], s[3], t[2]]) / d;
  if (!(a < 0)) return null;
  return (speed) => {
    const x = Math.log2(speed) - middle;
    return a * x * x + b * x + c;
  };
}

/** The best speed and its better neighbour, slowest first. */
export function bestTwo(results: readonly Summary[]): [Summary, Summary] {
  const sorted = [...results].sort((a, b) => a.speed - b.speed);
  const curve = hill(sorted);
  const value = (i: number) => (i < 0 || i >= sorted.length ? -Infinity : curve ? curve(sorted[i].speed) : sorted[i].score);
  let best = 0;
  for (let i = 1; i < sorted.length; i++) if (value(i) > value(best)) best = i;
  const other = value(best - 1) > value(best + 1) ? best - 1 : best + 1;
  return [sorted[Math.min(best, other)], sorted[Math.max(best, other)]];
}

export function shuffled<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Every speed twice, the second time in reverse order, so getting better on the way favours none. */
export function rounds(speeds: readonly number[], random?: () => number): number[] {
  const order = shuffled(speeds, random);
  return [...order, ...[...order].reverse()];
}

export function nearest(valid: readonly number[], dpi: number): number {
  return valid.reduce((best, v) => (Math.abs(v - dpi) < Math.abs(best - dpi) ? v : best), valid[0]);
}

/** The DPI for a game that turns `degrees` per count, from a reference DPI. */
export function dpiForGame(reference: number, degrees: number): number {
  return (reference * REFERENCE_DEGREES) / degrees;
}

/** True if the DPI the mouse has feels different from the wanted one. */
export function isOff(dpi: number, wanted: number): boolean {
  return Math.abs(dpi / wanted - 1) > NOTICEABLE;
}

export interface Stages {
  /** Slower, best and faster; two if the best is the lowest or highest the mouse has. */
  dpis: number[];
  /** 1-based position of the best speed. */
  best: number;
  /** The mouse cannot get close to the best speed. */
  off: boolean;
}

export function stagesAround(dpi: number, valid: readonly number[]): Stages {
  const best = nearest(valid, dpi);
  const at = valid.indexOf(best);
  // At low DPI the steps of the sensor are coarse, so take at least one step.
  const slower = Math.min(nearest(valid, dpi * SLOWER), valid[at - 1] ?? best);
  const faster = Math.max(nearest(valid, dpi * FASTER), valid[at + 1] ?? best);
  const dpis = [...new Set([slower, best, faster])];
  return { dpis, best: dpis.indexOf(best) + 1, off: isOff(best, dpi) };
}
