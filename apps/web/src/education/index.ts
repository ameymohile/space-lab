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

// The whole catalog, for tests and tools. The app imports narrower modules (TASK-0099): the solar
// system lab lab.ts, each experience page its *Entries.ts lookup, FieldHelp fieldHelp.ts.
export { fieldHelp } from "./fieldHelp";
export {
  builderTopicIds,
  getBodyEntry,
  getStarKindEntry,
  getTemplateEntry,
} from "./lab";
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
