// First-person test: turn to a target and shoot it. Drawn with a few projected lines on a 2D
// canvas, which is all it takes to feel like looking around, so no 3D library is needed.
import { bits, REFERENCE_DEGREES } from "./analysis";
import type { Outcome, Palette, Test } from "./arena";

interface Target {
  /** Degrees to turn from where the user looks when it appears. */
  distance: number;
  /** Degrees. */
  radius: number;
  /** Degrees per second it moves sideways. */
  drift?: number;
}

const FROM_THE_HIP: readonly Target[] = [
  { distance: 6, radius: 0.8 },
  { distance: 6, radius: 1.5 },
  { distance: 12, radius: 0.8 },
  { distance: 12, radius: 1.5, drift: 6 },
  { distance: 20, radius: 1 },
  { distance: 20, radius: 2 },
  { distance: 30, radius: 1 },
  { distance: 30, radius: 2, drift: 6 },
  { distance: 38, radius: 1.5 },
  { distance: 38, radius: 2.5 },
  { distance: 80, radius: 2.5 },
  { distance: 120, radius: 3 },
];
const DOWN_SIGHTS: readonly Target[] = [
  { distance: 2.5, radius: 0.35 },
  { distance: 2.5, radius: 0.6 },
  { distance: 5, radius: 0.35 },
  { distance: 5, radius: 0.6, drift: 2 },
  { distance: 9, radius: 0.35 },
  { distance: 9, radius: 0.6 },
  { distance: 14, radius: 0.5 },
  { distance: 14, radius: 0.8, drift: 2 },
];
/** Width of the view in degrees. */
const VIEW_WIDTH = 103;
const VIEW_WIDTH_SIGHTS = 45;
const MAX_PITCH = 85;
/** Targets stay about level, like enemies do. */
const TARGET_PITCH = 10;
const TARGET_SLOPE = 35;

/** The room, in metres: half its size, its height, the eye height and the gap between lines. */
const ROOM = { half: 15, height: 6, eye: 1.7, grid: 3 };
const NEAR = 0.05;

type Vec = [x: number, y: number, z: number];

const RAD = Math.PI / 180;
const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));

function direction(yaw: number, pitch: number): Vec {
  return [Math.cos(pitch * RAD) * Math.sin(yaw * RAD), Math.sin(pitch * RAD), Math.cos(pitch * RAD) * Math.cos(yaw * RAD)];
}

function angleBetween(a: Vec, b: Vec): number {
  return Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) / RAD;
}

const roomLines: ReadonlyArray<readonly [Vec, Vec]> = (() => {
  const { half, grid } = ROOM;
  const floor = -ROOM.eye;
  const top = floor + ROOM.height;
  const lines: Array<[Vec, Vec]> = [];
  for (let i = -half; i <= half; i += grid) {
    lines.push([[i, floor, -half], [i, floor, half]], [[-half, floor, i], [half, floor, i]]);
    for (const side of [-half, half]) lines.push([[i, floor, side], [i, top, side]], [[side, floor, i], [side, top, i]]);
  }
  for (const side of [-half, half]) lines.push([[-half, top, side], [half, top, side]], [[side, top, -half], [side, top, half]]);
  return lines;
})();

export function createShootTest(sights: boolean): Test {
  const targets = sights ? DOWN_SIGHTS : FROM_THE_HIP;
  const viewWidth = sights ? VIEW_WIDTH_SIGHTS : VIEW_WIDTH;
  let degrees = 0;
  let yaw = 0;
  let pitch = 0;
  let target = { yaw: 0, pitch: 0, radius: 1, drift: 0 };
  let seconds = 0;

  const targetYaw = () => target.yaw + target.drift * seconds;
  const offset = () => angleBetween(direction(yaw, pitch), direction(targetYaw(), target.pitch));

  /** Into the camera's view: x right, y up, z forward. */
  function toView([x, y, z]: Vec): Vec {
    const [sy, cy, sp, cp] = [Math.sin(yaw * RAD), Math.cos(yaw * RAD), Math.sin(pitch * RAD), Math.cos(pitch * RAD)];
    const forward = x * sy + z * cy;
    return [x * cy - z * sy, y * cp - forward * sp, y * sp + forward * cp];
  }

  return {
    locked: true,
    targets: targets.length,

    begin(speed, dpi) {
      // The mouse only has certain DPI values, so the rest of the speed comes from here.
      degrees = (REFERENCE_DEGREES * speed) / dpi;
      yaw = pitch = 0;
    },

    place(index) {
      const { distance, radius, drift = 0 } = targets[index];
      const side = Math.random() < 0.5 ? -1 : 1;
      const slope = (Math.random() * 2 - 1) * TARGET_SLOPE * RAD;
      target = {
        yaw: yaw + side * distance * Math.cos(slope),
        pitch: clamp(pitch + distance * Math.sin(slope), TARGET_PITCH),
        radius,
        drift: Math.random() < 0.5 ? drift : -drift,
      };
      seconds = 0;
      return bits(offset(), 2 * radius);
    },

    move(dx, dy) {
      yaw += dx * degrees;
      pitch = clamp(pitch - dy * degrees, MAX_PITCH);
    },

    press: (): Outcome => (offset() <= target.radius ? "hit" : "miss"),
    release: () => null,

    draw(g, width, height, colors: Palette, time) {
      seconds = time;
      const zoom = width / 2 / Math.tan((viewWidth / 2) * RAD);
      const toScreen = ([x, y, z]: Vec): [number, number] => [width / 2 + (zoom * x) / z, height / 2 - (zoom * y) / z];

      g.fillStyle = colors.background;
      g.fillRect(0, 0, width, height);
      g.strokeStyle = colors.line;
      g.lineWidth = 1;
      g.beginPath();
      for (const [from, to] of roomLines) {
        let a = toView(from);
        let b = toView(to);
        if (a[2] < NEAR && b[2] < NEAR) continue;
        if (a[2] < NEAR || b[2] < NEAR) {
          // Cut off the part behind the camera.
          const t = (NEAR - a[2]) / (b[2] - a[2]);
          const cut: Vec = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), NEAR];
          if (a[2] < NEAR) a = cut;
          else b = cut;
        }
        g.moveTo(...toScreen(a));
        g.lineTo(...toScreen(b));
      }
      g.stroke();

      const view = toView(direction(targetYaw(), target.pitch));
      const [x, y] = view[2] > NEAR ? toScreen(view) : [-1, 0];
      g.fillStyle = colors.target;
      g.beginPath();
      if (view[2] > NEAR && x > 0 && x < width) {
        g.arc(x, y, (zoom * Math.tan(target.radius * RAD)) / view[2], 0, 2 * Math.PI);
      } else {
        // Out of view: an arrow at the edge to turn towards.
        const side = view[0] < 0 ? -1 : 1;
        const tip = width / 2 + side * (width / 2 - 40);
        g.moveTo(tip, height / 2);
        g.lineTo(tip - side * 36, height / 2 - 28);
        g.lineTo(tip - side * 36, height / 2 + 28);
      }
      g.fill();

      g.strokeStyle = colors.text;
      g.lineWidth = 2;
      g.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        g.moveTo(width / 2 + dx * 4, height / 2 + dy * 4);
        g.lineTo(width / 2 + dx * 11, height / 2 + dy * 11);
      }
      g.stroke();
    },
  };
}
