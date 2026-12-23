import assert from "node:assert/strict";
import { test } from "node:test";
import { bestTwo, dpiForGame, GAME_SPEEDS, rounds, stagesAround, summarize, type Summary, type Trial } from "./analysis.ts";

const DPIS = Array.from({ length: 511 }, (_, i) => 100 + 50 * i);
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

test("stages surround the best speed and flag what the mouse cannot do", () => {
  assert.deepEqual(stagesAround(810, DPIS), { dpis: [600, 800, 1000], best: 2, off: false });
  assert.deepEqual(stagesAround(100, DPIS), { dpis: [100, 150], best: 1, off: false });
  assert.equal(stagesAround(40, DPIS).off, true);
});
