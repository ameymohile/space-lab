import { bodies } from "./bodies";
import { model } from "./model";
import { orbits } from "./orbits";
import type { Entry } from "./types";

export { fieldHelp } from "./fieldHelp";
export type { Classification, Entry, Source } from "./types";

export const entries: readonly Entry[] = [...bodies, ...orbits, ...model];

export function getEntry(id: string): Entry | undefined {
  return entries.find((entry) => entry.id === id);
}

export function getBodyEntry(name: string): Entry | undefined {
  return bodies.find((entry) => entry.title === name);
}
