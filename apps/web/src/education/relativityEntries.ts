import { relativity } from "./relativity";
import type { Entry } from "./types";

/** The entries the relativity page shows (TASK-0099: it does not load the rest of the catalog). */
export const getEntry = (id: string): Entry | undefined => relativity.find((e) => e.id === id);
