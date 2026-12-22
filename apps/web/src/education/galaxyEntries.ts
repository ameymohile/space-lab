import { galaxy } from "./galaxy";
import type { Entry } from "./types";

/** The entries the galaxy page shows (TASK-0099: it does not load the rest of the catalog). */
export const getEntry = (id: string): Entry | undefined => galaxy.find((e) => e.id === id);
