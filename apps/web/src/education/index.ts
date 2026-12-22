import { bodies } from "./bodies";
import { experiments } from "./experiments";
import { galaxy } from "./galaxy";
import { model } from "./model";
import { nearby } from "./nearby";
import { orbits } from "./orbits";
import { planets } from "./planets";
import { relativity } from "./relativity";
import { simulation } from "./simulation";
import { stars } from "./stars";
import { stellar } from "./stellar";
import { thermal } from "./thermal";
import type { Entry } from "./types";
import { wormholes } from "./wormholes";

export { fieldHelp } from "./fieldHelp";
export type { Classification, Entry, Source } from "./types";

export const entries: readonly Entry[] = [
  ...bodies,
  ...orbits,
  ...model,
  ...stars,
  ...planets,
  ...thermal,
  ...simulation,
  ...relativity,
  ...experiments,
  ...nearby,
  ...stellar,
  ...galaxy,
  ...wormholes,
];

export function getEntry(id: string): Entry | undefined {
  return entries.find((entry) => entry.id === id);
}

export function getBodyEntry(name: string): Entry | undefined {
  return bodies.find((entry) => entry.title === name);
}

/**
 * Entry ids for `lab_add_body` templates, indexed by template id (wasm-v1 v1.3).
 * Catalog planets without their own entry map to the closest topic or to undefined.
 */
const TEMPLATE_TOPICS: readonly (string | undefined)[] = [
  "mercury",
  "venus",
  "earth",
  "mars",
  undefined, // Jupiter
  undefined, // Saturn
  "ice-giants", // Uranus
  "ice-giants", // Neptune
  undefined, // Moon
  undefined, // Pluto
  "super-earths",
  "mini-neptunes",
  "hot-jupiters",
  "ice-giants",
  "ocean-worlds",
  "mars", // rocky, Mars-like
  "asteroids",
  "comets",
];

/** Entry ids for `lab_add_star` kinds, indexed by kind id (wasm-v1 v1.3). */
const STAR_KIND_TOPICS: readonly string[] = [
  "red-dwarfs",
  "main-sequence",
  "f-stars",
  "b-stars",
  "present-day-sun",
  "black-holes",
];

export function getTemplateEntry(template: number): Entry | undefined {
  const id = TEMPLATE_TOPICS[template];
  return id === undefined ? undefined : getEntry(id);
}

export function getStarKindEntry(kind: number): Entry | undefined {
  const id = STAR_KIND_TOPICS[kind];
  return id === undefined ? undefined : getEntry(id);
}

/** Exposed for tests: every id the lookups above can return. */
export const builderTopicIds: readonly string[] = [
  ...TEMPLATE_TOPICS.filter((id): id is string => id !== undefined),
  ...STAR_KIND_TOPICS,
];
