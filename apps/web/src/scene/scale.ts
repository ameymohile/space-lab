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

// worker-v1.3 Body.derived (TASK-0027), read structurally so the plate works before and after
// model.ts gains the field. Only `host` is used here.
type Derived = { derived?: { host?: number | null } | null };

/**
 * The worker's host for body `index` (worker-v1.3 `derived.host`, the wasm-v1.5 Hill-sphere rule),
 * followed up the chain to a star or black hole, since reference circles are drawn about host
 * stars (a moon's derived host is its planet). Undefined when the field is absent, null, out of
 * range, or the chain does not reach a primary within a few steps: the caller then falls back
 * to the view heuristic.
 */
function derivedHost(bodies: readonly Body[], index: number): number | undefined {
  let at = index;
  for (let hop = 0; hop < 4; hop++) {
    const h = (bodies[at] as (Body & Derived) | undefined)?.derived?.host;
    if (typeof h !== "number" || !Number.isInteger(h) || h < 0 || h >= bodies.length || h === at)
      return undefined;
    if (h === index) return undefined;
    if (primary(kindOf(bodies, h))) return finite3((bodies[h] as Body).positionM) ? h : undefined;
    at = h;
  }
  return undefined;
}

/**
 * Host star of every body (index of a star or black hole), or -1 for the origin and for
 * bodies with no finite host. The worker's `derived.host` (worker-v1.3) wins when present
 * (see derivedHost). Otherwise a view heuristic, Hill-sphere style like fitSelected: each
 * non-origin star s owns the sphere r_H = d(s, origin) (m_s / 3 M_origin)^(1/3); a body's host
 * is the star with the smallest such sphere that contains it (a star only counts for bodies
 * no heavier than itself), otherwise the origin.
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
    const given = derivedHost(bodies, i);
    if (given !== undefined) {
      hosts[i] = given;
      continue;
    }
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

const G = 6.6743e-11; // CODATA 2018, m^3 kg^-1 s^-2
/** Smallest mass ratio (lighter / heavier) for a pair to count as a binary of comparable mass. */
export const BINARY_MASS_RATIO = 0.1;
/** A planet circles a binary's barycentre when its orbit exceeds this many separations. */
export const CIRCUMBINARY_SEPARATIONS = 3;

/**
 * Bound partner of primary `s`: the nearest other star or black hole with a mass ratio above
 * BINARY_MASS_RATIO whose two-body orbital energy with s is negative,
 * |v_s - v_t|^2 / 2 < G (m_s + m_t) / d. Returns -1 when there is none.
 */
function partnerOf(bodies: readonly Body[], primaries: readonly number[], s: number) {
  const a = bodies[s] as Body;
  if (!finite3(a.positionM) || !finite3(a.velocityMS) || !(a.massKg > 0)) return -1;
  let best = -1;
  let near = Infinity;
  for (const t of primaries) {
    if (t === s) continue;
    const b = bodies[t] as Body;
    if (!finite3(b.positionM) || !finite3(b.velocityMS) || !(b.massKg > 0)) continue;
    if (Math.min(a.massKg, b.massKg) / Math.max(a.massKg, b.massKg) <= BINARY_MASS_RATIO) continue;
    const d = distance(a.positionM, b.positionM);
    const v = distance(a.velocityMS, b.velocityMS);
    if (!(d > 0) || !(0.5 * v * v < (G * (a.massKg + b.massKg)) / d)) continue;
    if (d < near) {
      near = d;
      best = t;
    }
  }
  return best;
}

/**
 * Centre of each body's initial reference circle (absolute snapshot metres), or null when it
 * has none (the origin, no host). Normally the host star's current position. Circumbinary
 * rule (a view convention, documented in TASK-0028): when the host is in a bound pair of
 * comparable mass (partnerOf) and the body's orbit (orbitM, else its current distance from the
 * host) exceeds CIRCUMBINARY_SEPARATIONS times the pair's separation, the circle is centred on
 * the pair's barycentre instead, which is what an S-type versus P-type (circumbinary) orbit
 * goes around.
 */
export function guideCentresOf(bodies: readonly Body[], hosts: readonly number[]) {
  const primaries = primariesOf(bodies);
  const partners = new Map<number, number>();
  const out: (Body["positionM"] | null)[] = [];
  for (let i = 0; i < bodies.length; i++) {
    const host = hosts[i] ?? -1;
    const star = bodies[host];
    if (host < 0 || !star) {
      out.push(null);
      continue;
    }
    let t = partners.get(host);
    if (t === undefined) {
      t = partnerOf(bodies, primaries, host);
      partners.set(host, t);
    }
    const mate = bodies[t];
    const b = bodies[i] as Body;
    if (t >= 0 && mate && t !== i) {
      const sep = distance(star.positionM, mate.positionM);
      const r =
        Number.isFinite(b.orbitM) && b.orbitM > 0
          ? b.orbitM
          : distance(b.positionM, star.positionM);
      if (r > CIRCUMBINARY_SEPARATIONS * sep) {
        const m = star.massKg + mate.massKg;
        const p = star.positionM;
        const q = mate.positionM;
        out.push([
          (star.massKg * p[0] + mate.massKg * q[0]) / m,
          (star.massKg * p[1] + mate.massKg * q[1]) / m,
          (star.massKg * p[2] + mate.massKg * q[2]) / m,
        ]);
        continue;
      }
    }
    out.push(star.positionM);
  }
  return out;
}

// Widest extent from the origin over the bodies passing `keep`: the current distance, and the
// initial reference circle about its centre (centre distance + orbitM; see guideCentresOf).
function reach(bodies: readonly Body[], keep: (b: Body) => boolean) {
  const origin = originOf(bodies);
  const o = bodies[origin]?.positionM;
  const ok = o !== undefined && finite3(o);
  const centres = guideCentresOf(bodies, hostsOf(bodies));
  let r = 0;
  for (let i = 0; i < bodies.length; i++) {
    if (i === origin) continue;
    const b = bodies[i] as Body;
    if (!keep(b)) continue;
    const c = centres[i];
    const offset = ok && c ? distance(c, o) : 0;
    if (Number.isFinite(b.orbitM)) r = Math.max(r, offset + b.orbitM);
    if (ok && finite3(b.positionM)) r = Math.max(r, distance(b.positionM, o));
  }
  return r;
}

/** A rectangle in canvas CSS px (origin at the canvas's top-left corner). */
export type Rect = Readonly<{ left: number; top: number; right: number; bottom: number }>;

/**
 * TASK-0102 (WALKTHROUGH-0100 M1): what covers the plate when a Fit button is pressed. The canvas
 * size in CSS px, the camera tilt in degrees, and the rectangles of the controls drawn over it
 * (legend, control bars, placement panel, notices), in canvas CSS px.
 */
export type Insets = Readonly<{
  width: number;
  height: number;
  tilt: number;
  covered: readonly Rect[];
}>;

// Clearance (CSS px) kept between a body's centre and a covering rectangle: a marker and the
// start of its label.
const CLEAR_PX = 16;
// Fit widens in 5 % steps, at most 8 times wider than the uncovered fit, to clear the controls.
const WIDEN_STEP = 1.05;
const MAX_WIDEN = 8;

/**
 * The smallest view radius from `span` up whose origin-centred view puts no body that passes
 * `keep` (nor the origin) under a covering rectangle. Screen positions follow plate.ts: x right,
 * y down, y and z foreshortened by the tilt, `baseOf` px per metre of span. Returns `span` when
 * nothing is covered, or when no radius up to MAX_WIDEN clears every body (a body behind a
 * control at the view centre).
 */
function clearOf(bodies: readonly Body[], span: number, keep: (b: Body) => boolean, at?: Insets) {
  if (!at || at.covered.length === 0) return span;
  const base = baseOf(at.width, at.height, at.tilt);
  const o = bodies[originOf(bodies)]?.positionM;
  if (!(base > 0) || !o || !finite3(o)) return span;
  const t = (at.tilt * Math.PI) / 180;
  const points: [number, number][] = [];
  for (const b of bodies) {
    if (!finite3(b.positionM) || !(keep(b) || b.positionM === o)) continue;
    const dx = b.positionM[0] - o[0];
    const dy = b.positionM[1] - o[1];
    const dz = b.positionM[2] - o[2];
    points.push([dx, -(dy * Math.cos(t) + dz * Math.sin(t))]);
  }
  const covered = (view: number) => {
    const k = base / view;
    return points.some(([a, b]) => {
      const x = at.width / 2 + a * k;
      const y = at.height / 2 + b * k;
      return at.covered.some(
        (r) =>
          x > r.left - CLEAR_PX &&
          x < r.right + CLEAR_PX &&
          y > r.top - CLEAR_PX &&
          y < r.bottom + CLEAR_PX,
      );
    });
  };
  for (let view = span; view <= span * MAX_WIDEN && view <= MAX_SPAN; view *= WIDEN_STEP)
    if (!covered(view)) return view;
  return span;
}

/**
 * Origin-centred view radius that holds every body (every star included) and every circle,
 * widened so that no body sits under the controls in `insets` (TASK-0102).
 */
export function fitAll(bodies: readonly Body[], insets?: Insets) {
  const span = Math.max(
    extentOf(bodies),
    reach(bodies, () => true),
  );
  return clampSpan(clearOf(bodies, clampSpan(span), () => true, insets));
}

/**
 * Origin-centred view radius for the bodies that started within 2.5 au, widened so that none of
 * them sits under the controls in `insets`; falls back to fitAll.
 */
export function fitInner(bodies: readonly Body[], insets?: Insets) {
  const inner = (b: Body) => Number.isFinite(b.orbitM) && b.orbitM <= INNER_LIMIT;
  const r = reach(bodies, inner);
  return r > 0 ? clampSpan(clearOf(bodies, clampSpan(r), inner, insets)) : fitAll(bodies, insets);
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
