// Builder flow helpers (TASK-0030): option grouping, host defaults, the preview mu and the
// sequential "add, then set its placed state" edit. No physics: the engine decides what is
// valid, and every value here is a copy from the latest snapshot or from `ready`.
import type { Body, Vec3 } from "../model";
import type { BuilderOption } from "../sim/protocol";
import { AU_M, distanceBetween, significant } from "./format";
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
  if (kg >= 1e-4 * EARTH_KG) return `${significant(kg / EARTH_KG, 3)} Earth masses`;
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
  latestSnapshot: () => { bodies: readonly Body[] } | null;
  announce: (text: string) => void;
};

/**
 * Canvas placement of a template body: `addBody` on a circular orbit at the placed distance
 * (quiet), then, once its rebuilt snapshot is installed, `setState` with the placed position
 * and velocity. Each step waits for useSim's pending edit to settle, so indices are read from
 * the snapshot that contains the new body. Returns the outcome text when it could not finish.
 */
export async function placeBody(
  sim: FlowSim,
  req: { template: BuilderOption; host: number; massKg: number | null },
  positionM: Vec3,
  velocityMS: Vec3,
): Promise<{ ok: true } | { ok: false; message: string; added?: string }> {
  const before = sim.latestSnapshot()?.bodies ?? [];
  const hostName = before[req.host]?.name ?? "its host";
  const orbitM = orbitDistance(before, req.host, positionM);
  if (!(orbitM > 0)) {
    const message = `Not applied. ${req.template.name} cannot be placed on ${hostName}.`;
    sim.announce(message);
    return { ok: false, message };
  }
  const added = await sim.addBody(req.template, req.host, orbitM, req.massKg, { quiet: true });
  if (!added.ok) {
    const message = `Not applied. ${added.message}`;
    sim.announce(message);
    return { ok: false, message };
  }
  const after = sim.latestSnapshot()?.bodies ?? [];
  const index = after.length - 1;
  const body = after[index];
  if (!body || before.some((b) => b.name === body.name)) {
    const message = `${req.template.name} was added on a circular orbit, but the new body could not be found to apply the placed velocity.`;
    sim.announce(message);
    return { ok: false, message };
  }
  const placed = await sim.setState(
    index,
    body.name,
    positionM,
    velocityMS,
    {
      text: `${body.name} placed ${auText(orbitM)} au from ${hostName} with the velocity you set. Run restarted at day 0, paused.`,
    },
  );
  if (!placed.ok) {
    const message = `${body.name} was added on a circular orbit ${auText(orbitM)} au from ${hostName}, but the placed velocity was not applied. ${placed.message}`;
    sim.announce(message);
    return { ok: false, message, added: body.name };
  }
  return { ok: true };
}
