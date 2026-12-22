import type { Body } from "../model";

// View-only distance scale. Everything here reads snapshot copies and returns view radii in
// metres; nothing writes to the model. The view radius ("span") is the Sun-plane distance
// from the view centre to the nearer plate edge, before the plate margin.

export const AU = 1.495978707e11;

/** Zoom ladder: view radius in au on a 1-2-5 logarithmic sequence, 0.001 au to 100 au. */
export const LADDER_AU = [
  0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100,
] as const;
const MIN_SPAN = (LADDER_AU[0] as number) * AU;
const MAX_SPAN = (LADDER_AU[LADDER_AU.length - 1] as number) * AU;
// Bodies starting within this distance of the Sun count as the inner system.
const INNER_LIMIT = 2.5 * AU;

const finite3 = (v: Body["positionM"]) =>
  Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]);

function distance(a: Body["positionM"], b: Body["positionM"]) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

const clampSpan = (span: number) => Math.min(MAX_SPAN, Math.max(MIN_SPAN, span));

/** The default view radius: the widest initial orbit (constant during a run). */
export function extentOf(bodies: readonly Body[]) {
  let extent = 0;
  for (const b of bodies) if (Number.isFinite(b.orbitM) && b.orbitM > extent) extent = b.orbitM;
  return extent > 0 ? extent : AU;
}

/** Plate pixels per metre of view radius at span 1 m: depends on the plate size and tilt only. */
export function baseOf(width: number, height: number, tiltDeg: number) {
  return Math.min(0.44 * width, (0.4 * height) / Math.cos((tiltDeg * Math.PI) / 180));
}

// Widest of the initial orbit and the current Sun distance, over the bodies passing `keep`.
function reach(bodies: readonly Body[], keep: (b: Body) => boolean) {
  const sun = bodies[0]?.positionM;
  let r = 0;
  for (let i = 1; i < bodies.length; i++) {
    const b = bodies[i] as Body;
    if (!keep(b)) continue;
    if (Number.isFinite(b.orbitM)) r = Math.max(r, b.orbitM);
    if (sun && finite3(sun) && finite3(b.positionM)) r = Math.max(r, distance(b.positionM, sun));
  }
  return r;
}

/** Sun-centred view radius that holds every body now and every initial reference circle. */
export function fitAll(bodies: readonly Body[]) {
  return clampSpan(
    Math.max(
      extentOf(bodies),
      reach(bodies, () => true),
    ),
  );
}

/** Sun-centred view radius for the bodies that started within 2.5 au; falls back to fitAll. */
export function fitInner(bodies: readonly Body[]) {
  const r = reach(bodies, (b) => Number.isFinite(b.orbitM) && b.orbitM <= INNER_LIMIT);
  return r > 0 ? clampSpan(r) : fitAll(bodies);
}

/**
 * Hill-sphere radius of body `index` about the Sun (index 0), from current masses and Sun
 * distance: r_H = d (m / 3M)^(1/3). A view heuristic for "what orbits what", not dynamics.
 */
function hill(bodies: readonly Body[], index: number) {
  const sun = bodies[0];
  const b = bodies[index];
  if (!sun || !b || index === 0) return 0;
  if (!finite3(sun.positionM) || !finite3(b.positionM)) return 0;
  if (!(sun.massKg > 0) || !(b.massKg > 0)) return 0;
  return distance(b.positionM, sun.positionM) * Math.cbrt(b.massKg / (3 * sun.massKg));
}

/**
 * Bodies inside the Hill sphere of `index` (its satellites) plus, for a satellite, the body
 * whose Hill sphere holds it (its primary). Indices only; the Sun is never a neighbour.
 */
export function neighboursOf(bodies: readonly Body[], index: number) {
  const out: number[] = [];
  const b = bodies[index];
  if (!b || index === 0 || !finite3(b.positionM)) return out;
  for (let j = 1; j < bodies.length; j++) {
    const o = bodies[j] as Body;
    if (j === index || !finite3(o.positionM)) continue;
    const d = distance(o.positionM, b.positionM);
    if (d < hill(bodies, index) || d < hill(bodies, j)) out.push(j);
  }
  return out;
}

/**
 * View radius centred on the selected body: its satellites or its primary with a margin, or
 * half its Hill radius when it has neither. The Sun (or no selection) fits everything.
 */
export function fitSelected(bodies: readonly Body[], index: number) {
  const b = bodies[index];
  if (!b || index === 0 || !finite3(b.positionM)) return fitAll(bodies);
  let r = 0;
  for (const j of neighboursOf(bodies, index))
    r = Math.max(r, distance((bodies[j] as Body).positionM, b.positionM));
  const span = r > 0 ? 1.25 * r : 0.5 * hill(bodies, index);
  return span > 0 ? clampSpan(span) : fitAll(bodies);
}

/** Next ladder radius in the given direction (-1 zooms in), or undefined at the end. */
export function step(span: number, direction: -1 | 1) {
  const ladder = LADDER_AU.map((au) => au * AU);
  if (direction < 0) return ladder.filter((s) => s < span * 0.999).at(-1);
  return ladder.find((s) => s > span * 1.001);
}

const NICE = [1, 2, 5] as const;
function niceBelow(value: number) {
  const decade = 10 ** Math.floor(Math.log10(value));
  let best = decade;
  for (const n of NICE) if (n * decade <= value) best = n * decade;
  return best;
}

function figure(value: number) {
  if (value >= 1000) return Math.round(value).toLocaleString("en-US");
  return Number(value.toPrecision(3)).toString();
}

/**
 * A scale bar of at most `maxPx` CSS px for `metresPerPx`. Lengths are nice 1-2-5 values
 * in au for wide views and in km for close ones, each with the other unit alongside.
 */
export function scaleBar(metresPerPx: number, maxPx = 140) {
  const longest = metresPerPx * maxPx;
  if (longest >= 0.05 * AU) {
    const au = niceBelow(longest / AU);
    return {
      px: (au * AU) / metresPerPx,
      label: `${figure(au)} au`,
      detail: `${figure((au * AU) / 1e9)} million km`,
    };
  }
  const km = niceBelow(longest / 1000);
  return {
    px: (km * 1000) / metresPerPx,
    label: `${figure(km)} km`,
    detail: `${figure((km * 1000) / AU)} au`,
  };
}
