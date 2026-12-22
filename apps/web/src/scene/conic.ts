// Two-body Kepler conic for the builder's placement preview (THEORY: point masses, no other
// bodies). Pure f64 math on host-relative SI vectors; nothing here reads or writes the model.

export type V3 = readonly [number, number, number];
export type ConicKind = "circle" | "ellipse" | "parabola" | "hyperbola";
export type Conic = Readonly<{
  kind: ConicKind;
  /** Eccentricity. */
  e: number;
  /** Semi-latus rectum h^2 / mu in metres. */
  p: number;
  /** Semi-major axis in metres: Infinity for a parabola, negative for a hyperbola. */
  a: number;
  periapsisM: number;
  /** Infinity when the orbit is unbound (e >= 1). */
  apoapsisM: number;
  bound: boolean;
  /** Unit vector towards periapsis (the position direction for a circle). */
  P: V3;
  /** Unit vector in the orbit plane, 90 degrees ahead of P in the direction of motion. */
  Q: V3;
  /** True anomaly of the given position in radians. */
  nu: number;
}>;

/** Eccentricities within this of 0 (or of 1) count as a circle (or a parabola). */
export const E_TOL = 1e-6;

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const finite = (a: V3) => a.every(Number.isFinite);

/**
 * Orbital elements of the relative state (r, v) about a point mass with mu = G (M + m).
 * Returns null for invalid input and for a radial (zero angular momentum) trajectory.
 */
export function conicOf(r: V3, v: V3, mu: number): Conic | null {
  if (!finite(r) || !finite(v) || !(mu > 0) || !Number.isFinite(mu)) return null;
  const rn = norm(r);
  const vn = norm(v);
  if (!(rn > 0)) return null;
  const h = cross(r, v);
  const hn = norm(h);
  if (!(hn > 1e-12 * rn * Math.max(vn, Number.MIN_VALUE))) return null;
  // Eccentricity vector (v x h) / mu - r / |r|.
  const vh = cross(v, h);
  const eVec: V3 = [vh[0] / mu - r[0] / rn, vh[1] / mu - r[1] / rn, vh[2] / mu - r[2] / rn];
  const e = norm(eVec);
  const p = (hn * hn) / mu;
  const energy = (vn * vn) / 2 - mu / rn;
  const kind: ConicKind =
    e < E_TOL ? "circle" : Math.abs(e - 1) < E_TOL ? "parabola" : e < 1 ? "ellipse" : "hyperbola";
  const a = kind === "parabola" ? Infinity : -mu / (2 * energy);
  const bound = kind === "circle" || kind === "ellipse";
  const P = kind === "circle" ? scale(r, 1 / rn) : scale(eVec, 1 / e);
  const Q = scale(cross(h, P), 1 / hn);
  return {
    kind,
    e,
    p,
    a,
    periapsisM: p / (1 + e),
    apoapsisM: bound ? p / (1 - e) : Infinity,
    bound,
    P,
    Q,
    nu: Math.atan2(dot(r, Q), dot(r, P)),
  };
}

/**
 * Host-relative points of the conic in metres (x, y, z interleaved, n + 1 points), sampled
 * evenly in true anomaly over the part within `maxR` of the host (the whole ellipse when it
 * fits). Returns an empty array when no part of the conic is within maxR.
 */
export function conicPoints(c: Conic, maxR: number, n = 256): Float64Array {
  const { e, p, P, Q } = c;
  // r(nu) = p / (1 + e cos nu) <= maxR  <=>  cos nu >= (p / maxR - 1) / e.
  let limit = Math.PI;
  if (e > 0 && Number.isFinite(maxR)) {
    const c0 = (p / maxR - 1) / e;
    if (c0 > 1) return new Float64Array(0);
    limit = Math.acos(Math.max(-1, c0));
  } else if (p > maxR) return new Float64Array(0);
  const out = new Float64Array(3 * (n + 1));
  for (let i = 0; i <= n; i++) {
    const nu = -limit + (2 * limit * i) / n;
    const rr = p / (1 + e * Math.cos(nu));
    const cs = rr * Math.cos(nu);
    const sn = rr * Math.sin(nu);
    out[3 * i] = cs * P[0] + sn * Q[0];
    out[3 * i + 1] = cs * P[1] + sn * Q[1];
    out[3 * i + 2] = cs * P[2] + sn * Q[2];
  }
  return out;
}

/**
 * Circular-orbit velocity at host-relative position r: speed sqrt(mu / |r|) along the unit
 * vector sense * (z x r) / |z x r| (prograde for sense +1, counter-clockwise seen from +z).
 * Returns null when r is on the z axis or mu is invalid.
 */
export function circularVelocity(r: V3, mu: number, sense: 1 | -1 = 1) {
  const rn = norm(r);
  const t: V3 = [-r[1], r[0], 0];
  const tn = norm(t);
  if (!(rn > 0) || !(tn > 0) || !(mu > 0) || !finite(r) || !Number.isFinite(mu)) return null;
  const speed = Math.sqrt(mu / rn);
  const along = scale(t, sense / tn);
  // In-plane outward unit vector (the z = 0 projection of r).
  const out: V3 = [r[0] / tn, r[1] / tn, 0];
  return { speed, along, out, velocity: scale(along, speed) };
}
