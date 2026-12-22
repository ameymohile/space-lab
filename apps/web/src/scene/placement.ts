import type { Body, Placement, Vec3 } from "../model";
import { type Conic, circularVelocity, conicOf } from "./conic";

// View-side helpers for builder placement. The plate frame here is the one plate.ts draws:
// an orthographic camera tilted about the x axis, so a point's screen offset from the plate
// centre is (X, -(Y cos t + Z sin t)) times px, where X, Y, Z are metres from the view centre
// divided by the common extent. Everything is f64; nothing writes to the model.

/** Fractional velocity offset (of the circular speed) that snaps back to circular. */
export const SNAP = 0.05;

/** The last drawn plate frame, enough to map between screen CSS px and snapshot metres. */
export type Frame = Readonly<{
  width: number;
  height: number;
  /** CSS px per plate unit. */
  px: number;
  /** Metres per plate unit. */
  extent: number;
  /** Tilt angle in radians. */
  angle: number;
  /** Absolute snapshot position (m) of the view centre. */
  centre: Vec3;
}>;

/** Screen CSS px of an absolute snapshot position in metres. */
export function toScreen(f: Frame, x: number, y: number, z: number): [number, number] {
  const X = (x - f.centre[0]) / f.extent;
  const Y = (y - f.centre[1]) / f.extent;
  const Z = (z - f.centre[2]) / f.extent;
  return [
    f.width / 2 + X * f.px,
    f.height / 2 - (Y * Math.cos(f.angle) + Z * Math.sin(f.angle)) * f.px,
  ];
}

/**
 * The point of the snapshot's z = 0 plane under screen CSS px (sx, sy), in metres, inverting
 * the camera; null when it is not finite (tilt is limited to 70 degrees, so cos t > 0).
 */
export function toPlane(f: Frame, sx: number, sy: number): Vec3 | null {
  const cos = Math.cos(f.angle);
  const X = (sx - f.width / 2) / f.px;
  const Z0 = -f.centre[2] / f.extent;
  const Y = ((f.height / 2 - sy) / f.px - Z0 * Math.sin(f.angle)) / cos;
  const out: Vec3 = [f.centre[0] + X * f.extent, f.centre[1] + Y * f.extent, 0];
  return out.every(Number.isFinite) ? out : null;
}

/** Screen direction (CSS px, y down) of a unit-length in-plane vector (dx, dy) at tilt t. */
export function screenDirection(f: Frame, dx: number, dy: number): [number, number] {
  return [dx, -dy * Math.cos(f.angle)];
}

const NICE = [1, 2, 5] as const;
/**
 * Drag scale: a 1-2-5 value in m/s per 100 CSS px, about a third of the circular speed, so an
 * escape (+41 %) needs a drag of roughly 100 to 300 px. 10 km/s without a host.
 */
export function dragScale(circularMS: number) {
  if (!(circularMS > 0) || !Number.isFinite(circularMS)) return 1e4;
  const target = circularMS / 3;
  const decade = 10 ** Math.floor(Math.log10(target));
  let best = decade;
  for (const n of NICE) if (n * decade <= target) best = n * decade;
  return best;
}

/**
 * Sense of revolution about the host: the sign of the z component of the bodies' total
 * angular momentum relative to the host, +1 (counter-clockwise from +z) when it is zero.
 */
export function senseAbout(bodies: readonly Body[], host: number): 1 | -1 {
  const h = bodies[host];
  if (!h) return 1;
  let lz = 0;
  for (let i = 0; i < bodies.length; i++) {
    if (i === host) continue;
    const b = bodies[i] as Body;
    const rx = b.positionM[0] - h.positionM[0];
    const ry = b.positionM[1] - h.positionM[1];
    const vx = b.velocityMS[0] - h.velocityMS[0];
    const vy = b.velocityMS[1] - h.velocityMS[1];
    const l = b.massKg * (rx * vy - ry * vx);
    if (Number.isFinite(l)) lz += l;
  }
  return lz < 0 ? -1 : 1;
}

/** CODATA 2018 Newtonian constant, for a host mu fallback when the placement gives none. */
export const G = 6.6743e-11;

/** Placement cursor: a z = 0 point (absolute m) and a velocity offset from circular (m/s). */
export type Cursor = Readonly<{ at: Vec3; along: number; out: number }>;

/**
 * Everything the placement preview shows for a cursor. The velocity is the circular-orbit
 * velocity about the host (prograde, plus the host's velocity) plus the offset along the
 * prograde and outward in-plane directions; an offset within SNAP of the circular speed
 * snaps back to exactly circular. Without a host the base velocity is zero.
 */
export function solve(bodies: readonly Body[], placement: Placement, cursor: Cursor) {
  const index = placement.host;
  const host = index !== null ? bodies[index] : undefined;
  const hostOk = host?.positionM.every(Number.isFinite) === true;
  const hostPos: Vec3 | null = hostOk ? host.positionM : null;
  const hostVel: Vec3 =
    hostOk && host.velocityMS.every(Number.isFinite) ? host.velocityMS : [0, 0, 0];
  const given = placement.muM3S2;
  const mu =
    typeof given === "number" && given > 0 && Number.isFinite(given)
      ? given
      : hostOk
        ? G * host.massKg
        : Number.NaN;
  const { at } = cursor;
  const rel: Vec3 | null = hostPos
    ? [at[0] - hostPos[0], at[1] - hostPos[1], at[2] - hostPos[2]]
    : null;
  const distanceM = rel ? Math.hypot(rel[0], rel[1], rel[2]) : Number.NaN;
  const sense = hostOk && index !== null ? senseAbout(bodies, index) : 1;
  const circ = rel ? circularVelocity(rel, mu, sense) : null;
  const vc = circ?.speed ?? 0;
  let { along, out } = cursor;
  const snapped = circ !== null && Math.hypot(along, out) <= SNAP * vc;
  if (snapped) {
    along = 0;
    out = 0;
  }
  const a: Vec3 = circ?.along ?? [0, 1, 0];
  const o: Vec3 = circ?.out ?? [1, 0, 0];
  const base: Vec3 = circ?.velocity ?? [0, 0, 0];
  const velocityRel: Vec3 = [
    base[0] + along * a[0] + out * o[0],
    base[1] + along * a[1] + out * o[1],
    base[2] + along * a[2] + out * o[2],
  ];
  const velocityMS: Vec3 = [
    velocityRel[0] + hostVel[0],
    velocityRel[1] + hostVel[1],
    velocityRel[2] + hostVel[2],
  ];
  const conic: Conic | null = rel && circ ? conicOf(rel, velocityRel, mu) : null;
  const inside = hostOk && distanceM <= host.radiusM;
  return {
    hostName: hostOk ? host.name : null,
    hostPos,
    mu,
    circ,
    vc,
    scale: dragScale(vc),
    along,
    out,
    snapped,
    distanceM,
    velocityRel,
    velocityMS,
    conic,
    inside,
    hostRadiusM: hostOk ? host.radiusM : Number.NaN,
  };
}
export type Solution = ReturnType<typeof solve>;

/**
 * Velocity offset (prograde, outward) in m/s for a drag from plane point A to B that spans
 * `lengthPx` CSS px on screen: direction A to B in the plane, magnitude lengthPx x scale / 100.
 */
export function offsetFromDrag(s: Solution, A: Vec3, B: Vec3, lengthPx: number) {
  const dx = B[0] - A[0];
  const dy = B[1] - A[1];
  const n = Math.hypot(dx, dy);
  if (!(n > 0) || !(lengthPx > 0)) return { along: 0, out: 0 };
  const k = (lengthPx * s.scale) / 100 / n;
  const a = s.circ?.along ?? [0, 1, 0];
  const o = s.circ?.out ?? [1, 0, 0];
  return { along: k * (dx * a[0] + dy * a[1]), out: k * (dx * o[0] + dy * o[1]) };
}
