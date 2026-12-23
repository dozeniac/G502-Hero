import assert from "node:assert/strict";
import { test } from "node:test";
import { bestTwo, dpiForGame, GAME_SPEEDS, isOff, rounds, stagesAround, summarize, type Summary, type Trial } from "./analysis.ts";

const G502 = Array.from({ length: 511 }, (_, i) => 100 + 50 * i);
/** The DM220's: 200-2400 and 3000-4800, in steps of 100. */
const DM220 = Array.from({ length: 47 }, (_, i) => 200 + 100 * i).filter((dpi) => dpi <= 2400 || dpi >= 3000);
const hit = (over: Partial<Trial> = {}): Trial => ({ bits: 4, ms: 1000, misses: 0, hit: true, ...over });
const scored = (scores: Record<number, number>): Summary[] =>
  Object.entries(scores).map(([speed, score]) => ({ speed: Number(speed), score, accuracy: 1, ms: 1000 }));

test("misses and timeouts lower the score", () => {
  const clean = summarize({ speed: 800, trials: [hit(), hit()] });
  const missed = summarize({ speed: 800, trials: [hit({ misses: 2 }), hit()] });
  const late = summarize({ speed: 800, trials: [hit({ hit: false }), hit()] });
  assert.equal(clean.score, 4);
  assert.ok(missed.score < clean.score && late.score < missed.score);
  assert.deepEqual([clean.accuracy, missed.accuracy, late.accuracy], [1, 0.5, 0.5]);
});

test("the best two are neighbours, slowest first", () => {
  const speeds = (s: Record<number, number>) => bestTwo(scored(s)).map((r) => r.speed);
  assert.deepEqual(speeds({ 260: 3, 370: 3.6, 520: 4, 740: 3.8, 1040: 3.2 }), [520, 740]);
  // One lucky round does not outweigh the rest.
  assert.deepEqual(speeds({ 260: 3.95, 370: 3.6, 520: 4, 740: 3.9, 1040: 3 }).includes(520), true);
  // No hill at all: go by the scores.
  assert.deepEqual(speeds({ 260: 4, 370: 3.5, 520: 3, 740: 3.2, 1040: 3.6 }), [260, 370]);
});

test("every speed comes twice, mirrored", () => {
  const order = rounds(GAME_SPEEDS);
  assert.deepEqual([...order].reverse(), order);
  assert.equal(new Set(order).size, GAME_SPEEDS.length);
});

test("a game's sensitivity decides the DPI", () => {
  assert.equal(dpiForGame(800, 0.022), 1600);
  assert.equal(Math.round(dpiForGame(800, 0.07 * 0.4)), 1257);
});

test("stages surround the best speed", () => {
  assert.deepEqual(stagesAround(810, DM220), { dpis: [600, 800, 1000], best: 2, off: false });
  // Low: at least one step of the sensor apart, and nothing below the lowest.
  assert.deepEqual(stagesAround(300, DM220), { dpis: [200, 300, 400], best: 2, off: false });
  assert.deepEqual(stagesAround(200, DM220), { dpis: [200, 300], best: 1, off: false });
  // Around the gap in the sensor's values.
  assert.deepEqual(stagesAround(2300, DM220), { dpis: [1700, 2300, 3000], best: 2, off: false });
  assert.deepEqual(stagesAround(100, G502), { dpis: [100, 150], best: 1, off: false });
});

test("a speed the mouse cannot do is flagged", () => {
  assert.equal(stagesAround(150, DM220).off, true);
  assert.equal(stagesAround(2690, DM220).off, true);
  assert.equal(isOff(200, 195), false);
});
