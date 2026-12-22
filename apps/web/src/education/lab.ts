import { bodies } from "./bodies";
import { experiments } from "./experiments";
import { model } from "./model";
import { orbits } from "./orbits";
import { planets } from "./planets";
import { simulation } from "./simulation";
import { stars } from "./stars";
import { thermal } from "./thermal";
import type { Entry } from "./types";

// The solar system lab's entries (TASK-0099): every topic its Learn panel, builder, graphs and
// experiments can open. The experience pages' entries are in their own modules (relativity.ts,
// stellar.ts, galaxy.ts, wormholes.ts, each with a *Entries.ts lookup), so #/ does not load them.
// index.ts is the whole catalog; education-unit checks every id the UI uses against the module
// it imports.
export { fieldHelp } from "./fieldHelp";
export type { Classification, Entry, Source } from "./types";

export const labEntries: readonly Entry[] = [
  ...bodies,
  ...orbits,
  ...model,
  ...stars,
  ...planets,
  ...thermal,
  ...simulation,
  ...experiments,
];

export function getEntry(id: string): Entry | undefined {
  return labEntries.find((entry) => entry.id === id);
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
