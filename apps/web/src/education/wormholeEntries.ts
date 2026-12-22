import type { Entry } from "./types";
import { wormholes } from "./wormholes";

/** The entries the wormhole page shows (TASK-0099: it does not load the rest of the catalog). */
export const getEntry = (id: string): Entry | undefined => wormholes.find((e) => e.id === id);
