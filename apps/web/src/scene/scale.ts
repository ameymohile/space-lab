import type { Body, BodyKind } from "../model";

// View-only distance scale. Everything here reads snapshot copies and returns view radii in
// metres; nothing writes to the model. The view radius ("span") is the reference-plane
// distance from the view centre to the nearer plate edge, before the plate margin. The frame
// origin is the heaviest star (originOf), which is index 0 when bodies carry no kind.

export const AU = 1.495978707e11;

/** Zoom ladder: view radius in au on a 1-2-5 logarithmic sequence, 0.001 au to 100 au. */
export const LADDER_AU = [
  0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100,
] as const;
const MIN_SPAN = (LADDER_AU[0] as number) * AU;
const MAX_SPAN = (LADDER_AU[LADDER_AU.length - 1] as number) * AU;
// Bodies starting within this distance of their host count as the inner system.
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

/**
 * Body kind for drawing. The optional wasm-v1.3 `kind` wins; without it, index 0 is the star
 * and everything else a planet (the pre-v1.3 contract).
 */
export function kindOf(bodies: readonly Body[], index: number): BodyKind {
  const kind = bodies[index]?.kind;
  if (kind) return kind;
  return index === 0 ? "star" : "planet";
}

/** Stars and black holes: the bodies that host others and anchor reference circles. */
const primary = (kind: BodyKind) => kind === "star" || kind === "blackHole";

export function primariesOf(bodies: readonly Body[]) {
  const out: number[] = [];
  for (let i = 0; i < bodies.length; i++) if (primary(kindOf(bodies, i))) out.push(i);
  return out;
}

/**
 * The frame origin ("Sun"): the heaviest star or black hole with a finite position (lowest
 * index on a tie), or index 0 when there is none. Without kinds this is index 0, as before.
 */
export function originOf(bodies: readonly Body[]) {
  let best = 0;
  let mass = -1;
  for (const i of primariesOf(bodies)) {
    const b = bodies[i] as Body;
    if (!finite3(b.positionM)) continue;
    const m = Number.isFinite(b.massKg) ? b.massKg : 0;
    if (m > mass) {
      mass = m;
      best = i;
    }
  }
  return best;
}

/**
 * Host star of every body (index of a star or black hole), or -1 for the origin and for
 * bodies with no finite host. A view heuristic, Hill-sphere style like fitSelected: each
 * non-origin star s owns the sphere r_H = d(s, origin) (m_s / 3 M_origin)^(1/3); a body's host
 * is the star with the smallest such sphere that contains it (a star only counts for bodies
 * no heavier than itself), otherwise the origin. Not dynamics: wasm-v1.3 `lab_derived` field 0
 * is the authoritative host.
 */
export function hostsOf(bodies: readonly Body[]) {
  const origin = originOf(bodies);
  const hosts = new Array<number>(bodies.length).fill(-1);
  const o = bodies[origin];
  if (!o || !finite3(o.positionM)) return hosts;
  const stars = primariesOf(bodies).filter(
    (s) => s !== origin && finite3((bodies[s] as Body).positionM),
  );
  const sphere = new Map<number, number>();
  for (const s of stars) {
    const b = bodies[s] as Body;
    const r =
      o.massKg > 0 && b.massKg > 0
        ? distance(b.positionM, o.positionM) * Math.cbrt(b.massKg / (3 * o.massKg))
        : 0;
    sphere.set(s, r);
  }
  for (let i = 0; i < bodies.length; i++) {
    if (i === origin) continue;
    const b = bodies[i] as Body;
    if (!finite3(b.positionM)) continue;
    let host = origin;
    let best = Infinity;
    for (const s of stars) {
      if (s === i) continue;
      const star = bodies[s] as Body;
      const r = sphere.get(s) as number;
      if (primary(kindOf(bodies, i)) && !(star.massKg >= b.massKg)) continue;
      if (r < best && distance(b.positionM, star.positionM) < r) {
        best = r;
        host = s;
      }
    }
    hosts[i] = host;
  }
  return hosts;
}

// Widest extent from the origin over the bodies passing `keep`: the current distance, and the
// initial reference circle about the body's host star (host distance + orbitM).
function reach(bodies: readonly Body[], keep: (b: Body) => boolean) {
  const origin = originOf(bodies);
  const o = bodies[origin]?.positionM;
  const ok = o !== undefined && finite3(o);
  const hosts = hostsOf(bodies);
  let r = 0;
  for (let i = 0; i < bodies.length; i++) {
    if (i === origin) continue;
    const b = bodies[i] as Body;
    if (!keep(b)) continue;
    const host = hosts[i] as number;
    const offset =
      ok && host >= 0 && host !== origin ? distance((bodies[host] as Body).positionM, o) : 0;
    if (Number.isFinite(b.orbitM)) r = Math.max(r, offset + b.orbitM);
    if (ok && finite3(b.positionM)) r = Math.max(r, distance(b.positionM, o));
  }
  return r;
}

/** Origin-centred view radius that holds every body (every star included) and every circle. */
export function fitAll(bodies: readonly Body[]) {
  return clampSpan(
    Math.max(
      extentOf(bodies),
      reach(bodies, () => true),
    ),
  );
}

/** Origin-centred view radius for the bodies that started within 2.5 au; falls back to fitAll. */
export function fitInner(bodies: readonly Body[]) {
  const r = reach(bodies, (b) => Number.isFinite(b.orbitM) && b.orbitM <= INNER_LIMIT);
  return r > 0 ? clampSpan(r) : fitAll(bodies);
}

/**
 * Hill-sphere radius of body `index` about its host star, from current masses and distance:
 * r_H = d (m / 3M)^(1/3). A view heuristic for "what orbits what", not dynamics.
 */
function hill(bodies: readonly Body[], hosts: readonly number[], index: number) {
  const host = hosts[index] ?? -1;
  const star = bodies[host];
  const b = bodies[index];
  if (!star || !b || host < 0) return 0;
  if (!finite3(star.positionM) || !finite3(b.positionM)) return 0;
  if (!(star.massKg > 0) || !(b.massKg > 0)) return 0;
  return distance(b.positionM, star.positionM) * Math.cbrt(b.massKg / (3 * star.massKg));
}

/**
 * Bodies inside the Hill sphere of `index` (its satellites) plus, for a satellite, the body
 * whose Hill sphere holds it (its primary). For a star or black hole: the bodies it hosts.
 * Indices only; stars are never satellites.
 */
export function neighboursOf(bodies: readonly Body[], index: number) {
  const out: number[] = [];
  const b = bodies[index];
  if (!b || !finite3(b.positionM)) return out;
  const hosts = hostsOf(bodies);
  if (primary(kindOf(bodies, index))) {
    if (index === originOf(bodies)) return out;
    for (let j = 0; j < bodies.length; j++) if (hosts[j] === index) out.push(j);
    return out;
  }
  for (let j = 0; j < bodies.length; j++) {
    const o = bodies[j] as Body;
    if (j === index || primary(kindOf(bodies, j)) || !finite3(o.positionM)) continue;
    const d = distance(o.positionM, b.positionM);
    if (d < hill(bodies, hosts, index) || d < hill(bodies, hosts, j)) out.push(j);
  }
  return out;
}

/**
 * View radius centred on the selected body: its satellites, its primary or (for a star) the
 * bodies it hosts, with a margin, or half its Hill radius when it has none. The origin (or no
 * selection) fits everything.
 */
export function fitSelected(bodies: readonly Body[], index: number) {
  const b = bodies[index];
  if (!b || index === originOf(bodies) || !finite3(b.positionM)) return fitAll(bodies);
  let r = 0;
  for (const j of neighboursOf(bodies, index))
    r = Math.max(r, distance((bodies[j] as Body).positionM, b.positionM));
  const span = r > 0 ? 1.25 * r : 0.5 * hill(bodies, hostsOf(bodies), index);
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
