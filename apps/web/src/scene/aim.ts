import type { Vec3 } from "../model";
import { type Frame, screenDirection, toScreen } from "./placement";

/** What the placement overlay draws: all positions are absolute snapshot metres. */
export type Aim = Readonly<{
  cursor: Vec3;
  /** Host position, for a faint tether from the host to the cursor. */
  host: Vec3 | null;
  /** In-plane unit vector of the circular (prograde) velocity at the cursor. */
  prograde: readonly [number, number] | null;
  /** In-plane velocity offset from circular, in m/s, and its drawn length in CSS px per m/s. */
  offset: Readonly<{ x: number; y: number; pxPerMS: number }> | null;
  /** Two-body preview conic (x, y, z interleaved), or null when there is none. */
  path: Float64Array | null;
  snapped: boolean;
}>;

const CROSS = "#97deff";
const PATH = "#ffc36b";
const ARROW = "#f5f1e8";

function arrow(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  colour: string,
) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (len < 1) return;
  const ux = (x1 - x0) / len;
  const uy = (y1 - y0) / len;
  const head = Math.min(10, len / 2);
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1 - ux * head * 0.6, y1 - uy * head * 0.6);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - ux * head - uy * head * 0.5, y1 - uy * head + ux * head * 0.5);
  ctx.lineTo(x1 - ux * head + uy * head * 0.5, y1 - uy * head - ux * head * 0.5);
  ctx.closePath();
  ctx.fill();
}

/** Draws the placement crosshair, velocity arrows and dashed preview conic on the 2D overlay. */
export function drawAim(ctx: CanvasRenderingContext2D, f: Frame, aim: Aim) {
  const [cx, cy] = toScreen(f, aim.cursor[0], aim.cursor[1], aim.cursor[2]);
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (aim.host) {
    const [hx, hy] = toScreen(f, aim.host[0], aim.host[1], aim.host[2]);
    ctx.strokeStyle = "rgba(151, 222, 255, 0.35)";
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(cx, cy);
    ctx.stroke();
  }
  const path = aim.path;
  if (path && path.length >= 6) {
    ctx.strokeStyle = PATH;
    ctx.lineWidth = 1.75;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    for (let i = 0; i < path.length; i += 3) {
      const [x, y] = toScreen(f, path[i] as number, path[i + 1] as number, path[i + 2] as number);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // Crosshair with an open centre, plus a ring that fills when snapped to circular.
  ctx.strokeStyle = CROSS;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    ctx.moveTo(cx + dx * 5, cy + dy * 5);
    ctx.lineTo(cx + dx * 16, cy + dy * 16);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, 2 * Math.PI);
  if (aim.snapped) {
    ctx.fillStyle = CROSS;
    ctx.fill();
  } else ctx.stroke();
  ctx.lineWidth = 2;
  if (aim.prograde) {
    const [dx, dy] = screenDirection(f, aim.prograde[0], aim.prograde[1]);
    const n = Math.hypot(dx, dy);
    if (n > 0) arrow(ctx, cx, cy, cx + (dx / n) * 36, cy + (dy / n) * 36, CROSS);
  }
  const o = aim.offset;
  if (o) {
    const len = Math.hypot(o.x, o.y);
    if (len > 0) {
      const [dx, dy] = screenDirection(f, o.x / len, o.y / len);
      const n = Math.hypot(dx, dy);
      const l = len * o.pxPerMS;
      if (n > 0) arrow(ctx, cx, cy, cx + (dx / n) * l, cy + (dy / n) * l, ARROW);
    }
  }
  ctx.restore();
}
