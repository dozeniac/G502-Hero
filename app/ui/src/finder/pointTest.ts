// Desktop test: click dots and drag squares into place with the normal pointer, so Windows'
// pointer settings count, as they do in everyday use.
import { bits } from "./analysis";
import type { Outcome, Palette, Test } from "./arena";

/** `distance` is a share of the window width; `size` is in pixels. */
type Target = { kind: "click"; distance: number; size: number } | { kind: "drag"; distance: number };

const TARGETS: readonly Target[] = [
  { kind: "click", distance: 0.1, size: 16 },
  { kind: "click", distance: 0.1, size: 32 },
  { kind: "click", distance: 0.1, size: 64 },
  { kind: "click", distance: 0.3, size: 16 },
  { kind: "click", distance: 0.3, size: 32 },
  { kind: "click", distance: 0.3, size: 64 },
  { kind: "click", distance: 0.6, size: 16 },
  { kind: "click", distance: 0.6, size: 32 },
  { kind: "click", distance: 0.6, size: 64 },
  { kind: "drag", distance: 0.12 },
  { kind: "drag", distance: 0.25 },
  { kind: "drag", distance: 0.45 },
];
/** Side of the dragged square, and how far off its place it may be dropped. */
const ITEM = 44;
const DROP_TOLERANCE = 9;
const ITEM_DISTANCE = 0.1;
/** Targets keep this far from the edges. */
const MARGIN = 70;

interface Point {
  x: number;
  y: number;
}

const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** A point `distance` from `from` in a random direction, or the furthest one tried that fits. */
function pointAt(from: Point, distance: number, width: number, height: number): Point {
  let best: Point = { x: width / 2, y: height / 2 };
  let bestOff = Infinity;
  for (let i = 0; i < 60; i++) {
    const angle = Math.random() * 2 * Math.PI;
    const x = Math.max(MARGIN, Math.min(width - MARGIN, from.x + distance * Math.cos(angle)));
    const y = Math.max(MARGIN, Math.min(height - MARGIN, from.y + distance * Math.sin(angle)));
    const off = Math.abs(apart(from, { x, y }) - distance);
    if (off < 1) return { x, y };
    if (off < bestOff) [best, bestOff] = [{ x, y }, off];
  }
  return best;
}

export function createPointTest(): Test {
  let pointer: Point = { x: innerWidth / 2, y: innerHeight / 2 };
  /** The dot, or the square being dragged. */
  let item: Point = pointer;
  let size = 0;
  /** Where the square goes; null for a dot. */
  let slot: Point | null = null;
  /** Pointer position relative to the square while it is held. */
  let grip: Point | null = null;

  return {
    locked: false,
    targets: TARGETS.length,
    begin() {},

    place(index, width, height) {
      const target = TARGETS[index];
      grip = null;
      if (target.kind === "click") {
        size = target.size;
        slot = null;
        item = pointAt(pointer, target.distance * width, width, height);
        return bits(apart(pointer, item), size);
      }
      size = ITEM;
      item = pointAt(pointer, ITEM_DISTANCE * width, width, height);
      slot = pointAt(item, target.distance * width, width, height);
      return bits(apart(pointer, item), ITEM) + bits(apart(item, slot), 2 * DROP_TOLERANCE);
    },

    move(_dx, _dy, x, y) {
      pointer = { x, y };
      if (grip) item = { x: x - grip.x, y: y - grip.y };
    },

    press(x, y): Outcome {
      pointer = { x, y };
      if (!slot) return apart(pointer, item) <= size / 2 ? "hit" : "miss";
      if (Math.max(Math.abs(x - item.x), Math.abs(y - item.y)) > size / 2) return "miss";
      grip = { x: x - item.x, y: y - item.y };
      return null;
    },

    release(): Outcome {
      if (!grip || !slot) return null;
      grip = null;
      return Math.max(Math.abs(item.x - slot.x), Math.abs(item.y - slot.y)) <= DROP_TOLERANCE ? "hit" : "miss";
    },

    draw(g, width, height, colors: Palette) {
      g.fillStyle = colors.background;
      g.fillRect(0, 0, width, height);
      g.fillStyle = colors.target;
      if (!slot) {
        g.beginPath();
        g.arc(item.x, item.y, size / 2, 0, 2 * Math.PI);
        g.fill();
        return;
      }
      const outer = size + 2 * DROP_TOLERANCE;
      g.strokeStyle = colors.text;
      g.lineWidth = 2;
      g.setLineDash([6, 5]);
      g.strokeRect(slot.x - outer / 2, slot.y - outer / 2, outer, outer);
      g.setLineDash([]);
      g.fillRect(item.x - size / 2, item.y - size / 2, size, size);
    },
  };
}
