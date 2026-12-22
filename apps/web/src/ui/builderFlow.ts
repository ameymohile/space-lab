// Builder flow helpers (TASK-0030): option grouping, host defaults, the preview mu and the
// sequential "add, then set its placed state" edit. The engine decides what is valid, and every
// input here is a copy from the latest snapshot or from `ready`. TASK-0103 adds display-only
// two-body estimates (theory, labelled where shown): binary rules of thumb, the circumbinary
// starting state sent through the existing addBody + setState edits, an unbound check, and the
// placement preview's impact time. None of them is fed back into the simulation except the
// placed starting state, exactly as canvas placement already does.
import type { Body, Vec3 } from "../model";
import { circularVelocity } from "../scene/conic";
import type { Solution } from "../scene/placement";
import type { BuilderOption } from "../sim/protocol";
import { AU_M, distanceBetween, earthMassesText, significant } from "./format";
import type { EditResult } from "./useSim";

/** CODATA 2018 Newtonian constant, for the placement preview only. */
export const G = 6.6743e-11;
export const SUN_KG = 1.988_409_870_7e30;
export const EARTH_KG = 5.972_168e24;

/** Template ids by group (wasm-v1 v1.3 `lab_template_*`: 0–9 catalog, 10–15 archetypes). */
const REAL_MAX = 9;
const SMALL_MIN = 16;
export const MOON_TEMPLATE = 8;

export type TemplateGroup = { label: string; options: readonly BuilderOption[] };

/** Real (catalog) bodies, archetypes and small bodies, in engine order. */
export function groupTemplates(templates: readonly BuilderOption[]): TemplateGroup[] {
  const groups: TemplateGroup[] = [
    { label: "Real bodies", options: templates.filter((t) => t.id <= REAL_MAX) },
    {
      label: "Archetypes",
      options: templates.filter((t) => t.id > REAL_MAX && t.id < SMALL_MIN),
    },
    { label: "Small bodies", options: templates.filter((t) => t.id >= SMALL_MIN) },
  ];
  return groups.filter((g) => g.options.length > 0);
}

export const isStar = (b: Body | undefined) => b?.kind === "star" || b?.kind === "blackHole";
/** Stars the engine accepts as a companion's host: builder-added (generated) stars. */
export const companionHosts = (bodies: readonly Body[]) =>
  bodies.flatMap((b, i) => (isStar(b) && b.generated ? [i] : []));

/** The star a body orbits, following derived hosts (bounded, so a cycle cannot hang). */
export function starOf(bodies: readonly Body[], index: number): number | null {
  let i: number | null = index;
  for (let n = 0; i !== null && n <= bodies.length; n++) {
    if (isStar(bodies[i])) return i;
    i = bodies[i]?.derived.host ?? null;
  }
  return null;
}

/**
 * Default host for a new body: the selected body if it is a star, or for a moon the selected
 * planet; otherwise the selected body's star, then the first star, then the selected body.
 */
export function defaultHost(
  bodies: readonly Body[],
  selected: number,
  template: number | null,
): number | null {
  if (bodies.length === 0) return null;
  const sel = bodies[selected] ? selected : 0;
  if (isStar(bodies[sel])) return sel;
  if (template === MOON_TEMPLATE) return sel;
  const star = starOf(bodies, sel) ?? bodies.findIndex((b) => isStar(b));
  return star >= 0 ? star : sel;
}

/** Preview gravitational parameter G(M_host + m) in m^3/s^2; null without a finite host mass. */
export function previewMu(bodies: readonly Body[], host: number | null, massKg: number) {
  const h = host === null ? undefined : bodies[host];
  const mu = h ? G * (h.massKg + massKg) : Number.NaN;
  return Number.isFinite(mu) && mu > 0 ? mu : null;
}

export const auText = (m: number) => significant(m / AU_M, 3);
export const solarText = (kg: number) => `${significant(kg / SUN_KG, 3)} M☉`;
export function massHint(kg: number): string {
  if (kg >= 0.01 * SUN_KG) return solarText(kg);
  if (kg >= 1e-4 * EARTH_KG) return earthMassesText(significant(kg / EARTH_KG, 3));
  return "a small body";
}

/** Distance (m) from the host's current position to a placed point. */
export function orbitDistance(bodies: readonly Body[], host: number, positionM: Vec3) {
  const h = bodies[host];
  return h ? distanceBetween(h.positionM, positionM) : Number.NaN;
}

/** The parts of useSim the placement flow needs. */
export type FlowSim = {
  addBody: (
    template: BuilderOption,
    host: number,
    orbitM: number,
    massKg: number | null,
    opts?: { quiet?: boolean; text?: string | undefined },
  ) => Promise<EditResult>;
  setState: (
    index: number,
    name: string,
    positionM: Vec3,
    velocityMS: Vec3,
    opts?: { quiet?: boolean; text?: string | undefined },
  ) => Promise<EditResult>;
  removeBody: (index: number, name: string, quiet?: boolean) => Promise<EditResult>;
  latestSnapshot: () => { bodies: readonly Body[] } | null;
  announce: (text: string) => void;
};

const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const insideText = (name: string) =>
  `Not placed: that point is inside ${name}. Pick a spot further away.`;

/**
 * Canvas placement of a template body (TASK-0103 M3: whole or not at all). Refuses, before any
 * edit, a point inside an existing body. Otherwise `addBody` on a circular orbit at the placed
 * distance (quiet), then, once its rebuilt snapshot is installed, `setState` with the placed
 * position and velocity. The engine re-centres a builder system on its barycentre at every
 * rebuild, so the add moves every existing body by the same offset; the placed state is moved
 * by the host's offset, so it lands where it was placed relative to the others. If the new body
 * (whose radius is known only now) would touch another, or the engine refuses the state, the
 * added body is removed again in the same undo step. Each step waits for useSim's pending edit
 * to settle, so indices are read from the snapshot that contains the new body. Returns the
 * outcome text when it could not finish.
 */
export async function placeBody(
  sim: FlowSim,
  req: {
    template: BuilderOption;
    host: number;
    massKg: number | null;
    /** The success announcement, given the new body's name. */
    text?: (name: string) => string;
  },
  positionM: Vec3,
  velocityMS: Vec3,
): Promise<{ ok: true } | { ok: false; message: string; added?: string }> {
  const fail = (message: string, added?: string) => {
    sim.announce(message);
    return added === undefined
      ? { ok: false as const, message }
      : { ok: false as const, message, added };
  };
  const before = sim.latestSnapshot()?.bodies ?? [];
  const hostBefore = before[req.host];
  const hostName = hostBefore?.name ?? "its host";
  const blocker = before.find((b) => distanceBetween(b.positionM, positionM) <= b.radiusM);
  if (blocker) return fail(insideText(blocker.name));
  const orbitM = orbitDistance(before, req.host, positionM);
  if (!(orbitM > 0))
    return fail(`Not applied. ${req.template.name} cannot be placed on ${hostName}.`);
  const added = await sim.addBody(req.template, req.host, orbitM, req.massKg, { quiet: true });
  if (!added.ok) return fail(`Not applied. ${added.message}`);
  const after = sim.latestSnapshot()?.bodies ?? [];
  const index = after.length - 1;
  const body = after[index];
  if (!body || before.some((b) => b.name === body.name)) {
    return fail(
      `${req.template.name} was added on a circular orbit, but the new body could not be found to apply the placed velocity.`,
    );
  }
  const hostAfter = after.find((b) => b.name === hostBefore?.name);
  const dp =
    hostBefore && hostAfter
      ? sub3(hostAfter.positionM, hostBefore.positionM)
      : ([0, 0, 0] as const);
  const dv =
    hostBefore && hostAfter
      ? sub3(hostAfter.velocityMS, hostBefore.velocityMS)
      : ([0, 0, 0] as const);
  const at = add3(positionM, dp);
  const touching = after.find(
    (b, i) => i !== index && distanceBetween(b.positionM, at) <= b.radiusM + body.radiusM,
  );
  const placed = touching
    ? null
    : await sim.setState(index, body.name, at, add3(velocityMS, dv), {
        text:
          req.text?.(body.name) ??
          `${body.name} placed ${auText(orbitM)} au from ${hostName} with the velocity you set. Run restarted at day 0, paused.`,
      });
  if (placed?.ok) return { ok: true };
  // Roll the add back, so the run holds what it held before (one undo step or nothing).
  const why = touching
    ? `Not placed: that point is too close to ${touching.name}. Pick a spot further away.`
    : `Not placed. ${placed?.ok === false ? placed.message.replace(/\s*The run is unchanged\.$/, "") : ""}`.trim();
  const removed = await sim.removeBody(index, body.name, true);
  if (!removed.ok) {
    return fail(
      `${body.name} was added on a circular orbit ${auText(orbitM)} au from ${hostName}, but the placed velocity was not applied and it could not be removed again. Use Undo to remove it. ${removed.message}`,
      body.name,
    );
  }
  return fail(`${why} The run restarted at day 0, paused.`);
}

// ---------------------------------------------------------------------------------------------
// TASK-0103 M2: binaries. Rules of thumb after Holman & Wiegert 1999 (AJ 117, 621), whose fits
// to numerical integrations give the widest stable orbit around one star of a binary as about
// 0.2-0.5 of the stars' separation, and the closest stable circumbinary orbit as about 2-4 times
// it, depending on the mass ratio and the binary's eccentricity. These are guides for the
// learner, labelled as such, not a stability calculation; the simulation decides.

export const HW99 = "Holman & Wiegert 1999";
/** S-type (one star) warning threshold, as a fraction of the separation (rule of thumb). */
export const S_TYPE_FRACTION = 1 / 3;
/** Circumbinary (P-type) warning threshold and suggestion, in separations (rule of thumb). */
export const P_TYPE_MIN = 3;
export const P_TYPE_SUGGESTED = 4;

/** The two star indices when the system has exactly two stars (black holes count), else null. */
export function binaryStars(bodies: readonly Body[]): readonly [number, number] | null {
  const stars = bodies.flatMap((b, i) => (isStar(b) ? [i] : []));
  return stars.length === 2 ? [stars[0] as number, stars[1] as number] : null;
}

/** The nearest other star to star `host` and their current separation (m), or null. */
export function companionOf(
  bodies: readonly Body[],
  host: number,
): { index: number; separationM: number } | null {
  const h = bodies[host];
  if (!h || !isStar(h)) return null;
  let best: { index: number; separationM: number } | null = null;
  for (const [i, b] of bodies.entries()) {
    if (i === host || !isStar(b)) continue;
    const d = distanceBetween(h.positionM, b.positionM);
    if (d > 0 && (best === null || d < best.separationM)) best = { index: i, separationM: d };
  }
  return best;
}

/** Warning for an orbit around one star of a binary wider than about a third of the separation. */
export function sTypeWarning(bodies: readonly Body[], host: number, orbitM: number): string | null {
  const c = companionOf(bodies, host);
  if (!c || !(orbitM > S_TYPE_FRACTION * c.separationM)) return null;
  const other = bodies[c.index]?.name ?? "the other star";
  return `Warning: ${other} is ${auText(c.separationM)} au from ${bodies[host]?.name}. An orbit around one star of a binary is usually stable only out to about a third of the stars' separation (${auText(S_TYPE_FRACTION * c.separationM)} au here), so this body may be thrown out. Rule of thumb after ${HW99}; run the simulation to see.`;
}

/** Suggested radius, explanation and (below 3 separations) a warning for a circumbinary orbit. */
export function circumbinaryAdvice(
  bodies: readonly Body[],
  stars: readonly [number, number],
  orbitM: number,
) {
  const [a, b] = stars.map((i) => bodies[i]);
  const separationM = a && b ? distanceBetween(a.positionM, b.positionM) : Number.NaN;
  const suggestedM = P_TYPE_SUGGESTED * separationM;
  const text = `The stars are ${auText(separationM)} au apart. Rule of thumb after ${HW99}: an orbit around both stars is usually stable beyond about ${P_TYPE_MIN}–${P_TYPE_SUGGESTED} times their separation, so at least ${auText(suggestedM)} au is suggested. It is a guide, not a guarantee; run the simulation to see.`;
  const warning =
    orbitM < P_TYPE_MIN * separationM
      ? `Warning: ${auText(orbitM)} au is less than ${P_TYPE_MIN} times the stars' separation, so this body may be thrown out or fall into a star.`
      : null;
  return { separationM, suggestedM, text, warning };
}

/**
 * Starting state of a circular orbit of radius `orbitM` about the barycentre of `stars`, in the
 * binary's plane and sense, 90 degrees ahead of the line from the first star to the second
 * (as far from both stars as that radius allows). The two stars act as one point mass of their
 * combined mass, which is good to order (separation / radius)^2 (theory; the run is exact
 * Newtonian N-body). The speed uses the same circular-velocity function as canvas placement.
 * `host` is the more massive star, used only for the intermediate `addBody`.
 */
export function circumbinaryState(
  bodies: readonly Body[],
  stars: readonly [number, number],
  orbitM: number,
  massKg: number,
) {
  const [a, b] = [bodies[stars[0]], bodies[stars[1]]];
  if (!a || !b || !(orbitM > 0)) return null;
  const M = a.massKg + b.massKg;
  const mix = (p: Vec3, q: Vec3): Vec3 => [
    (a.massKg * p[0] + b.massKg * q[0]) / M,
    (a.massKg * p[1] + b.massKg * q[1]) / M,
    (a.massKg * p[2] + b.massKg * q[2]) / M,
  ];
  const centre = mix(a.positionM, b.positionM);
  const drift = mix(a.velocityMS, b.velocityMS);
  const d = sub3(b.positionM, a.positionM);
  const dv = sub3(b.velocityMS, a.velocityMS);
  const sense: 1 | -1 = d[0] * dv[1] - d[1] * dv[0] < 0 ? -1 : 1;
  const dn = Math.hypot(d[0], d[1]);
  if (!(dn > 0)) return null;
  // 90 degrees ahead of the star-to-star line in the binary's sense.
  const rel: Vec3 = [((-sense * d[1]) / dn) * orbitM, ((sense * d[0]) / dn) * orbitM, 0];
  const circ = circularVelocity(rel, G * (M + massKg), sense);
  if (!circ) return null;
  return {
    host: a.massKg >= b.massKg ? stars[0] : stars[1],
    positionM: add3(centre, rel),
    velocityMS: add3(drift, circ.velocity),
  };
}

/** Form placement on a circular orbit around both stars of a binary (addBody, then setState). */
export async function placeCircumbinary(
  sim: FlowSim,
  req: { template: BuilderOption; stars: readonly [number, number]; massKg: number | null },
  orbitM: number,
): Promise<{ ok: true } | { ok: false; message: string; added?: string }> {
  const bodies = sim.latestSnapshot()?.bodies ?? [];
  const [a, b] = req.stars.map((i) => bodies[i]?.name ?? "a star");
  const s = circumbinaryState(bodies, req.stars, orbitM, req.massKg ?? req.template.defaultKg);
  if (!s) {
    const message = `Not applied. ${req.template.name} cannot be placed around ${a} and ${b}.`;
    sim.announce(message);
    return { ok: false, message };
  }
  return placeBody(
    sim,
    {
      template: req.template,
      host: s.host,
      massKg: req.massKg,
      text: (name) =>
        `${name} placed on a circular orbit ${auText(orbitM)} au from the centre of mass of ${a} and ${b}. Run restarted at day 0, paused.`,
    },
    s.positionM,
    s.velocityMS,
  );
}

/**
 * Whether non-star body `index` is unbound from every star: its two-body specific energy
 * v^2/2 - G(M + m)/r is non-negative relative to each star and, with two or more stars, relative
 * to their combined barycentre and mass (so a circumbinary planet counts as bound). A display
 * estimate from snapshot copies (theory: two-body energy); never fed back into the simulation.
 */
export function unboundFromEveryStar(bodies: readonly Body[], index: number): boolean {
  const p = bodies[index];
  if (!p || isStar(p)) return false;
  const stars = bodies.filter((b) => isStar(b));
  if (stars.length === 0) return false;
  const bound = (pos: Vec3, vel: Vec3, M: number) => {
    const r = distanceBetween(p.positionM, pos);
    const v = distanceBetween(p.velocityMS, vel);
    return r > 0 && (v * v) / 2 - (G * (M + p.massKg)) / r < 0;
  };
  if (stars.some((s) => bound(s.positionM, s.velocityMS, s.massKg))) return false;
  if (stars.length < 2) return true;
  const M = stars.reduce((sum, s) => sum + s.massKg, 0);
  const avg = (f: (s: Body) => Vec3): Vec3 => {
    let [x, y, z] = [0, 0, 0];
    for (const s of stars) {
      const [px, py, pz] = f(s);
      x += (s.massKg * px) / M;
      y += (s.massKg * py) / M;
      z += (s.massKg * pz) / M;
    }
    return [x, y, z];
  };
  return !bound(
    avg((s) => s.positionM),
    avg((s) => s.velocityMS),
    M,
  );
}

/**
 * The once-per-run "no longer bound" announcement. `known` holds the names already unbound or
 * announced this run (null before the first look). At day 0 (a fresh or restarted run) it only
 * takes a baseline, so a body placed on an escape path, which the preview already described, is
 * not announced. Later, each body that becomes unbound is announced once until the next restart.
 */
export function unboundAnnouncement(
  known: ReadonlySet<string> | null,
  bodies: readonly Body[],
  days: number | null,
): { known: Set<string>; text: string | null } {
  const now = bodies.flatMap((b, i) => (unboundFromEveryStar(bodies, i) ? [b.name] : []));
  if (known === null || !(typeof days === "number" && days > 0)) {
    return { known: new Set(now), text: null };
  }
  const fresh = now.filter((n) => !known.has(n));
  const next = new Set([...known, ...fresh]);
  if (fresh.length === 0) return { known: next, text: null };
  const names =
    fresh.length === 1 ? fresh[0] : `${fresh.slice(0, -1).join(", ")} and ${fresh.at(-1)}`;
  const text =
    fresh.length === 1
      ? `${names} is no longer bound to any star: it is moving faster than escape speed.`
      : `${names} are no longer bound to any star: they are moving faster than escape speed.`;
  return { known: next, text };
}

// ---------------------------------------------------------------------------------------------
// TASK-0103 L8: placement preview wording for a body that falls in. Two-body theory, like the
// preview conic itself (scene/conic.ts): the host is a point mass of radius hostRadiusM, other
// bodies are ignored, and the result is display text only.

/** Speeds below this fraction of the circular speed count as "at rest": it falls straight in. */
export const FALL_FRACTION = 0.01;

type Preview = Pick<
  Solution,
  "hostName" | "inside" | "conic" | "velocityRel" | "vc" | "distanceM" | "mu" | "hostRadiusM"
>;

const atRest = (s: Preview) =>
  s.vc > 0 && Math.hypot(...s.velocityRel) <= FALL_FRACTION * s.vc && s.distanceM > 0;

/**
 * Seconds until the two-body path first reaches the host's surface, or null if it never does
 * (outbound past periapsis, or periapsis outside the host). At rest it is the radial free-fall
 * time sqrt(r^3 / 2mu) (acos sqrt x + sqrt(x (1 - x))), x = R / r; otherwise Kepler's equation
 * (elliptic, hyperbolic, or Barker's for a parabola) from the current true anomaly to the
 * inbound anomaly where r = R.
 */
export function timeToHitS(s: Preview): number | null {
  const R = s.hostRadiusM;
  const mu = s.mu;
  if (!s.hostName || s.inside || !(R > 0) || !(mu > 0)) return null;
  if (atRest(s)) {
    const x = Math.min(1, R / s.distanceM);
    return (
      Math.sqrt(s.distanceM ** 3 / (2 * mu)) * (Math.acos(Math.sqrt(x)) + Math.sqrt(x * (1 - x)))
    );
  }
  const c = s.conic;
  if (!c || c.periapsisM > R || c.e <= 0) return null;
  const cosHit = (c.p / R - 1) / c.e;
  if (!(cosHit >= -1 && cosHit <= 1)) return null;
  const nuHit = -Math.acos(cosHit); // inbound side
  const { e, nu } = c;
  let t: number | null = null;
  if (c.kind === "ellipse") {
    const meanOf = (v: number) => {
      const E =
        2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(v / 2), Math.sqrt(1 + e) * Math.cos(v / 2));
      return E - e * Math.sin(E);
    };
    const n = Math.sqrt(mu / c.a ** 3);
    const dM = (((meanOf(nuHit) - meanOf(nu)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    t = dM / n;
  } else if (nu < nuHit) {
    if (c.kind === "hyperbola") {
      const meanOf = (v: number) => {
        const F = 2 * Math.atanh(Math.sqrt((e - 1) / (e + 1)) * Math.tan(v / 2));
        return e * Math.sinh(F) - F;
      };
      t = (meanOf(nuHit) - meanOf(nu)) / Math.sqrt(mu / (-c.a) ** 3);
    } else if (c.kind === "parabola") {
      const barker = (v: number) => {
        const D = Math.tan(v / 2);
        return 0.5 * Math.sqrt(c.p ** 3 / mu) * (D + D ** 3 / 3);
      };
      t = barker(nuHit) - barker(nu);
    }
  }
  return t !== null && Number.isFinite(t) && t >= 0 ? t : null;
}

const aboutDays = (seconds: number) => `about ${significant(seconds / 86_400, 2)} days`;
const au3 = (m: number) => (m / AU_M).toFixed(3);

/** The placement preview's orbit line (panel and announcements). */
export function previewOrbitText(s: Preview): string {
  const c = s.conic;
  if (!s.hostName) return "No host: free placement, no preview";
  if (s.inside) return `Inside ${s.hostName}: move the cursor out`;
  const hit = timeToHitS(s);
  if (atRest(s)) {
    const lead =
      hit === null
        ? `Falls straight in towards ${s.hostName}`
        : `Hits ${s.hostName} in ${aboutDays(hit)}: falls straight in`;
    return `${lead} (starts at rest relative to ${s.hostName})`;
  }
  if (!c) return "No preview (radial or invalid state)";
  const shape = c.bound
    ? `${c.kind === "circle" ? "circle" : "ellipse"}, e ${c.e.toFixed(3)}, periapsis ${au3(c.periapsisM)} au, apoapsis ${au3(c.apoapsisM)} au`
    : `escapes (${c.kind}, e ${c.e.toFixed(3)}, periapsis ${au3(c.periapsisM)} au)`;
  if (hit !== null) return `Hits ${s.hostName} in ${aboutDays(hit)}; ${shape}`;
  return c.periapsisM <= s.hostRadiusM ? `${shape}; periapsis inside ${s.hostName}` : shape;
}

/** The short orbit word after a burst of arrow presses (", circle", ", hits Sun in about …"). */
export function previewOrbitWord(s: Preview): string {
  if (!s.hostName) return "";
  if (s.inside) return `, inside ${s.hostName}`;
  const hit = timeToHitS(s);
  if (hit !== null) return `, hits ${s.hostName} in ${aboutDays(hit)}`;
  if (atRest(s)) return ", falls straight in";
  const c = s.conic;
  if (!c) return ", no preview";
  if (!c.bound) return ", escapes";
  return c.kind === "circle" ? ", circle" : `, ellipse e ${c.e.toFixed(2)}`;
}
